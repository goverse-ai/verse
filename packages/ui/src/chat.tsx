import { type FormEvent, useEffect, useRef, useState } from "react";
import { btnDanger, btnLive, btnPrimary, btnQuiet, panelClass } from "./styles";

type Line = {
  id: string;
  kind: "user" | "reply" | "tool" | "error";
  text: string;
};

type Approval = {
  id: string;
  callId: string;
  toolName: string;
  args: unknown;
};

export function Chat({
  prompt = "verse@local:~$",
  placeholder = "organize a folder, open a page, or ask git",
  look = "terminal",
}: {
  prompt?: string;
  placeholder?: string;
  look?: "terminal" | "app";
}) {
  const [lines, setLines] = useState<Line[]>([]);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const terminal = look === "terminal";

  useEffect(() => {
    logRef.current?.scrollTo(0, logRef.current.scrollHeight);
  }, [lines, approvals, busy]);

  useEffect(() => {
    let cancelled = false;
    void window.agent
      .history()
      .then((session) => {
        if (cancelled) return;
        setLines(linesFromHistory(session.messages));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return window.agent.onEvent((event) => {
      if ((event.type === "delta" || event.type === "reply") && event.text) {
        setReply(event.turnId, event.text);
        return;
      }
      if (event.type === "tool" && event.name) {
        push("tool", event.name);
        return;
      }
      if (event.type === "tool_result") {
        push(event.isError ? "error" : "tool", (event.text || "").slice(0, 4000));
        return;
      }
      if (event.type === "approval" && event.callId && event.toolName) {
        setApprovals((current) => [
          ...current,
          {
            id: event.callId,
            callId: event.callId,
            toolName: event.toolName,
            args: event.args,
          },
        ]);
        return;
      }
      if (event.type === "error") {
        push("error", event.message || "turn failed");
        setApprovals([]);
        setBusy(false);
        return;
      }
      if (event.type === "done") setBusy(false);
    });
  }, []);

  function push(kind: Line["kind"], text: string, id = crypto.randomUUID()) {
    setLines((current) => [...current, { id, kind, text }]);
    return id;
  }

  function setReply(turnId: string, text: string) {
    setLines((current) => {
      const id = `reply:${turnId}`;
      const next = current.filter((line) => line.id !== id);
      return [...next, { id, kind: "reply", text }];
    });
  }

  async function decide(callId: string, decision: "approve" | "deny") {
    const response = await window.agent.decide(callId, decision);
    if (!response.ok) {
      push("error", "approval failed");
      return;
    }
    setApprovals((current) => current.filter((item) => item.callId !== callId));
  }

  async function stop() {
    await window.agent.stop();
    setApprovals([]);
    setBusy(false);
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const message = draft.trim();
    if (!message || busy) return;
    setDraft("");
    setBusy(true);
    push("user", message);
    const response = await window.agent.send(message);
    if (!response.ok) {
      push("error", response.message || "request failed");
      setBusy(false);
    }
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <div
        ref={logRef}
        className={
          terminal
            ? "min-h-0 flex-1 overflow-auto bg-background px-1 py-2 font-mono"
            : `min-h-0 flex-1 overflow-auto ${panelClass}`
        }
      >
        {lines.length === 0 && approvals.length === 0 ? (
          terminal ? (
            <p className="m-0 text-sm leading-6 text-muted">
              Type a line and press Enter. Dangerous calls pause for approve.
            </p>
          ) : (
            <div className="flex h-full min-h-40 flex-col justify-center">
              <p className="m-0 text-base font-medium text-paper">Start a conversation</p>
              <p className="mt-2 mb-0 text-sm leading-6 text-muted">
                Ask Verse to organize a folder, open a page, or work with git. Dangerous calls pause
                for Approve.
              </p>
            </div>
          )
        ) : null}
        {lines.map((line) => (
          <ChatLine key={line.id} line={line} look={look} prompt={prompt} />
        ))}
        {approvals.map((item) =>
          terminal ? (
            <div key={item.id} className="mt-2 mb-2 last:mb-0">
              <p className="m-0 text-sm leading-6 text-brass">[approve] {item.toolName}</p>
              <p className="mt-1 mb-0 text-xs break-words text-muted">{formatArgs(item.args)}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void decide(item.callId, "approve")}
                  className={btnLive}
                >
                  Approve
                </button>
                <button
                  type="button"
                  onClick={() => void decide(item.callId, "deny")}
                  className={btnDanger}
                >
                  Deny
                </button>
              </div>
            </div>
          ) : (
            <div key={item.id} className="mb-3 border border-brass bg-row px-3 py-3 last:mb-0">
              <p className="m-0 text-xs font-medium tracking-wide text-brass uppercase">
                Needs your approval
              </p>
              <p className="mt-2 mb-0 text-sm text-paper">{item.toolName}</p>
              <p className="mt-1 mb-0 font-mono text-xs break-words text-muted">
                {formatArgs(item.args)}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void decide(item.callId, "approve")}
                  className={btnLive}
                >
                  Approve
                </button>
                <button
                  type="button"
                  onClick={() => void decide(item.callId, "deny")}
                  className={btnDanger}
                >
                  Deny
                </button>
              </div>
            </div>
          ),
        )}
        {terminal && busy && approvals.length === 0 ? (
          <p className="mt-2 mb-0 text-sm leading-6 text-muted">running…</p>
        ) : null}
      </div>
      <form
        onSubmit={(event) => void onSubmit(event)}
        className={
          terminal
            ? "mt-2 border-t border-rule pt-2"
            : "mt-3 border border-rule bg-panel focus-within:border-brass"
        }
      >
        <label className={`flex flex-wrap items-center gap-2 ${terminal ? "px-1" : "px-3 py-2"}`}>
          {terminal ? (
            <span className="shrink-0 font-mono text-sm text-brass">{prompt}</span>
          ) : null}
          <input
            ref={inputRef}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            disabled={busy}
            spellCheck={!terminal}
            autoCapitalize="off"
            autoCorrect="off"
            placeholder={terminal ? placeholder : "Message Verse"}
            className={`min-h-11 min-w-40 flex-1 bg-transparent text-paper caret-signal outline-none placeholder:text-muted focus:outline-none focus-visible:outline-none disabled:opacity-60 ${
              terminal ? "font-mono" : ""
            }`}
          />
          {busy ? (
            <button type="button" onClick={() => void stop()} className={btnQuiet}>
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!draft.trim()}
              className={terminal ? btnQuiet : btnPrimary}
            >
              {terminal ? "Enter" : "Send"}
            </button>
          )}
        </label>
      </form>
    </section>
  );
}

function ChatLine({
  line,
  look,
  prompt,
}: {
  line: Line;
  look: "terminal" | "app";
  prompt: string;
}) {
  if (look === "terminal") {
    return <TerminalLine line={line} prompt={prompt} />;
  }
  if (line.kind === "user") {
    return (
      <article className="mb-3 ml-10 rounded-sm bg-row px-3 py-2 last:mb-0">
        <p className="m-0 text-xs font-medium tracking-wide text-brass uppercase">You</p>
        <p className="mt-1 mb-0 whitespace-pre-wrap break-words text-sm leading-6 text-brass">
          {line.text}
        </p>
      </article>
    );
  }
  if (line.kind === "reply") {
    return (
      <article className="mb-3 mr-10 rounded-sm bg-panel px-3 py-2 last:mb-0">
        <p className="m-0 text-xs font-medium tracking-wide text-muted uppercase">Verse</p>
        <p className="mt-1 mb-0 whitespace-pre-wrap break-words text-sm leading-6 text-paper">
          {line.text}
        </p>
      </article>
    );
  }
  if (line.kind === "error") {
    const parsed = readToolText(line.text);
    return (
      <article className="mb-3 border-l-2 border-bad px-3 py-2 last:mb-0">
        <p className="m-0 text-xs font-medium tracking-wide text-bad uppercase">Error</p>
        <p className="mt-1 mb-0 whitespace-pre-wrap break-words font-mono text-xs leading-5 text-bad">
          {parsed.summary}
        </p>
        {parsed.detail ? (
          <pre className="mt-2 mb-0 overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-muted">
            {parsed.detail}
          </pre>
        ) : null}
        {parsed.raw !== parsed.summary ? <RawBlock raw={parsed.raw} /> : null}
      </article>
    );
  }
  const parsed = readToolText(line.text);
  return (
    <article className="mb-3 border-l-2 border-rule px-3 py-2 last:mb-0">
      <p className="m-0 text-xs font-medium tracking-wide text-muted uppercase">Tool</p>
      <p className="mt-1 mb-0 whitespace-pre-wrap break-words font-mono text-xs leading-5 text-muted">
        {parsed.summary}
      </p>
      {parsed.detail ? (
        <pre className="mt-2 mb-0 overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-paper">
          {parsed.detail}
        </pre>
      ) : null}
      {parsed.raw !== parsed.summary ? <RawBlock raw={parsed.raw} /> : null}
    </article>
  );
}

function TerminalLine({ line, prompt }: { line: Line; prompt: string }) {
  if (line.kind === "user") {
    return (
      <p className="mt-2 mb-0 whitespace-pre-wrap break-words text-sm leading-6 first:mt-0">
        <span className="text-brass">{prompt}</span>
        <span className="ml-2 text-brass">{line.text}</span>
      </p>
    );
  }
  if (line.kind === "reply") {
    return (
      <p className="mt-1 mb-0 whitespace-pre-wrap break-words text-sm leading-6 text-paper">
        {line.text}
      </p>
    );
  }
  const parsed = readToolText(line.text);
  const error = line.kind === "error";
  return (
    <div className="mt-1 mb-0">
      <p
        className={`m-0 whitespace-pre-wrap break-words text-xs leading-5 ${
          error ? "text-bad" : "text-muted"
        }`}
      >
        {error ? "[error] " : "[tool] "}
        {parsed.summary}
      </p>
      {parsed.detail ? (
        <pre
          className={`mt-1 mb-0 overflow-auto whitespace-pre-wrap break-words text-xs ${
            error ? "text-bad" : "text-paper"
          }`}
        >
          {parsed.detail}
        </pre>
      ) : null}
      {parsed.raw !== parsed.summary ? <RawBlock raw={parsed.raw} /> : null}
    </div>
  );
}

function RawBlock({ raw }: { raw: string }) {
  return (
    <details className="mt-2">
      <summary className="cursor-pointer text-xs text-muted">Raw result</summary>
      <pre className="mt-2 mb-0 overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-muted">
        {raw}
      </pre>
    </details>
  );
}

function readToolText(text: string): { summary: string; detail: string; raw: string } {
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const summary = typeof parsed.summary === "string" ? parsed.summary : "";
      const stdout = typeof parsed.stdout === "string" ? parsed.stdout.trim() : "";
      const stderr = typeof parsed.stderr === "string" ? parsed.stderr.trim() : "";
      const detail = [stdout, stderr].filter(Boolean).join("\n");
      if (summary || detail) {
        return { summary: summary || "Tool finished.", detail, raw: text };
      }
    }
  } catch {
    // Keep the original text when it is not JSON.
  }
  return { summary: text, detail: "", raw: text };
}

function formatArgs(args: unknown): string {
  if (args == null) return "No arguments.";
  if (typeof args !== "object") return String(args);
  const entries = Object.entries(args as Record<string, unknown>);
  if (entries.length === 0) return "No arguments.";
  return entries
    .map(([key, value]) => `${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`)
    .join(" · ");
}

function linesFromHistory(messages: { role: string; content: string | null }[]): Line[] {
  const lines: Line[] = [];
  for (const message of messages) {
    if (message.role === "user" && message.content) {
      lines.push({ id: crypto.randomUUID(), kind: "user", text: message.content });
      continue;
    }
    if (message.role === "assistant" && message.content) {
      lines.push({ id: crypto.randomUUID(), kind: "reply", text: message.content });
      continue;
    }
    if (message.role === "tool" && message.content) {
      lines.push({
        id: crypto.randomUUID(),
        kind: "tool",
        text: message.content.slice(0, 4000),
      });
    }
  }
  return lines;
}
