import type {
  HubAddAgent,
  HubAddConnector,
  HubAddRemote,
  HubAddSkill,
  HubInfo,
  HubTemplate,
  HubTool,
} from "@verse/shared";
import { type FormEvent, type ReactNode, useEffect, useId, useState } from "react";
import {
  btnLive,
  btnPrimary,
  btnQuiet,
  chipBad,
  chipLive,
  chipMuted,
  fieldClass,
  panelClass,
} from "./styles";

const tabs = ["agents", "skills", "packs", "connectors", "remotes"] as const;
type Tab = (typeof tabs)[number];
type Dialog = "agent" | "skill" | "connector" | "remote" | null;

export function Hub() {
  const [tab, setTab] = useState<Tab>("agents");
  const [hub, setHub] = useState<HubInfo | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);

  async function load() {
    if (!window.agent?.hub) {
      setError("This window has no hub.");
      return;
    }
    try {
      setHub(await window.agent.hub());
    } catch {
      setError("Could not read the hub.");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function run(action: () => Promise<{ ok: boolean; message?: string }>) {
    setBusy(true);
    try {
      const result = await action();
      if (!result.ok) setError(result.message ?? "Hub change failed.");
      else setError("");
      await load();
      return result.ok;
    } catch {
      setError("Hub change failed.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  function openDialog(next: Dialog) {
    setError("");
    setDialog(next);
  }

  function closeDialog() {
    if (busy) return;
    setDialog(null);
  }

  return (
    <section
      className={`relative flex h-full min-h-0 flex-1 flex-col overflow-hidden ${panelClass}`}
    >
      <div className="min-h-0 flex-1 overflow-auto">
        <p className="m-0 text-xs font-medium tracking-wide text-muted uppercase">Hub</p>
        <p className="mt-2 text-sm leading-6 text-muted">
          Pick an agent, then choose its tools. Each tab lists what is already here. Add opens a
          dialog.
        </p>
        {hub?.card ? (
          <dl className="mt-3 grid gap-x-4 gap-y-1 border border-rule bg-window p-3 text-sm sm:grid-cols-2">
            <Fact label="Agent" value={hub.card.name} />
            <Fact label="Model" value={hub.card.model} />
            <Fact label="About" value={hub.card.description || "none"} />
            <Fact label="Session" value={hub.card.sessionId || "none"} />
            <Fact label="Packs" value={hub.card.packs.join(", ")} />
            <Fact label="Skills" value={hub.card.skills.join(", ") || "none"} />
            <Fact label="Connectors" value={hub.card.connectors.join(", ") || "none"} />
            <Fact label="Memory" value={hub.card.memory ? "this agent" : "off"} />
            <Fact label="Observe" value={hub.card.observe ? "this agent" : "off"} />
          </dl>
        ) : null}
        {hub ? (
          <div className="mt-3 border border-rule bg-window p-3 text-sm">
            <p className="m-0 text-xs font-medium tracking-wide text-muted uppercase">Todos</p>
            {(hub.todos ?? []).length === 0 ? (
              <p className="mt-2 mb-0 text-muted">No todos yet.</p>
            ) : (
              <ul className="mt-2 mb-0 grid gap-1">
                {(hub.todos ?? []).map((item) => (
                  <li key={item.id} className="text-paper">
                    <span className="text-muted">{item.status}</span> {item.text}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}
        <nav className="mt-3 flex flex-wrap gap-1">
          {tabs.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setTab(item)}
              className={`inline-flex min-h-11 items-center px-3 text-sm ${
                tab === item ? "bg-row text-signal" : "text-muted hover:bg-row hover:text-paper"
              }`}
            >
              {item === "remotes" ? "Remote agents" : titleCase(item)}
            </button>
          ))}
        </nav>
        {error && !dialog ? <p className="mt-3 text-bad">{error}</p> : null}
        {!hub && !error ? <p className="mt-3 text-muted">Reading the hub…</p> : null}
        {hub?.refused.length ? <p className="mt-3 text-bad">{hub.refused.join(" ")}</p> : null}
        {hub && tab === "agents" ? (
          <>
            <ListBar
              title="Agents"
              action="Add agent"
              busy={busy}
              onAdd={() => openDialog("agent")}
            />
            <ul className="mt-3 grid gap-2 text-sm">
              {hub.agents.map((agent) => (
                <li
                  key={agent.slug}
                  className="flex flex-wrap items-center gap-3 border border-rule bg-window p-3"
                >
                  <span className="font-medium text-paper">{agent.name}</span>
                  <span className="min-w-0 flex-1 text-muted">
                    {agent.description || agent.model}
                  </span>
                  <span className="text-muted">{agent.packs.join(", ")}</span>
                  {hub.agent === agent.slug ? (
                    <span className={`ml-auto ${chipLive}`}>active</span>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void run(() => window.agent.chooseAgent(agent.slug))}
                      className={`ml-auto ${btnLive}`}
                    >
                      Use
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {hub && tab === "skills" ? (
          <>
            <ListBar
              title="Skills"
              action="Add skill"
              busy={busy}
              onAdd={() => openDialog("skill")}
            />
            <ul className="mt-3 grid gap-2 text-sm">
              {hub.skills.length === 0 ? <li className="text-muted">No skills yet.</li> : null}
              {hub.skills.map((skill) => (
                <li key={skill.name} className="border border-rule bg-window p-3">
                  <p className="m-0 flex flex-wrap items-center gap-2 text-paper">
                    <span className="font-medium">{skill.name}</span>
                    <span className={chipMuted}>{skill.source}</span>
                    {skill.enabled || skill.source === "agent" ? (
                      <span className={chipLive}>enabled</span>
                    ) : (
                      <span className={chipMuted}>off</span>
                    )}
                  </p>
                  <p className="mt-2 mb-0 text-muted">{skill.description}</p>
                  {skill.source === "agent" ? null : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void run(() => window.agent.setSkill(skill.name, !skill.enabled))
                      }
                      className={`mt-3 ${btnLive}`}
                    >
                      {skill.enabled ? "Disable" : "Enable"}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {hub && tab === "packs" ? (
          <>
            <ListBar title="Packs" />
            <p className="mt-3 text-sm text-muted">
              Packs stay versioned workspace contracts. Choose which packs this agent may use.
            </p>
            <ul className="mt-3 grid gap-2 text-sm">
              {hub.packs.map((pack) => (
                <li
                  key={pack.slug}
                  className="flex flex-wrap items-center gap-3 border border-rule bg-window p-3"
                >
                  <span className="font-medium text-paper">{pack.slug}</span>
                  <span className={chipMuted}>v{pack.version}</span>
                  <span className={pack.allowed && pack.enabled ? chipLive : chipMuted}>
                    {pack.allowed ? (pack.enabled ? "on" : "off") : "not on this agent"}
                  </span>
                  {pack.allowed ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void run(() => window.agent.setPack(pack.slug, !pack.enabled))}
                      className={btnLive}
                    >
                      {pack.enabled ? "Turn off" : "Turn on"}
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {hub && tab === "connectors" ? (
          <>
            <ListBar
              title="Connectors"
              action="Add connector"
              busy={busy}
              onAdd={() => openDialog("connector")}
            />
            <ul className="mt-3 grid gap-2 text-sm">
              {hub.connectors.length === 0 ? (
                <li className="text-muted">No connectors yet.</li>
              ) : null}
              {hub.connectors.map((connector) => (
                <li key={connector.slug} className="border border-rule bg-window p-3">
                  <p className="m-0 flex flex-wrap items-center gap-2 text-paper">
                    <span className="font-medium">{connector.name}</span>
                    <span className={chipMuted}>{connector.transport}</span>
                    <span className={connector.enabled ? chipLive : chipMuted}>
                      {connector.enabled ? "connected" : "off"}
                    </span>
                  </p>
                  {connector.env.length > 0 ? (
                    <p className="mt-2 mb-0 text-muted">env {connector.env.join(", ")}</p>
                  ) : null}
                  {connector.missing.length > 0 ? (
                    <p className="mt-2 mb-0">
                      <span className={chipBad}>missing {connector.missing.join(", ")}</span>
                    </p>
                  ) : null}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void run(() => window.agent.setConnector(connector.slug, !connector.enabled))
                    }
                    className={`mt-3 ${btnLive}`}
                  >
                    {connector.enabled ? "Disconnect" : "Connect"}
                  </button>
                  {connector.enabled ? (
                    <ConnectorTools slug={connector.slug} busy={busy} onChange={run} />
                  ) : null}
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {hub && tab === "remotes" ? (
          <>
            <ListBar
              title="Remote agents"
              action="Add remote agent"
              busy={busy}
              onAdd={() => openDialog("remote")}
            />
            <ul className="mt-3 grid gap-2 text-sm">
              {(hub.remoteAgents ?? []).length === 0 ? (
                <li className="text-muted">No remote agents yet.</li>
              ) : null}
              {(hub.remoteAgents ?? []).map((agent) => (
                <li key={agent.slug} className="border border-rule bg-window p-3">
                  <p className="m-0 flex flex-wrap items-center gap-2 text-paper">
                    <span className="font-medium">{agent.name}</span>
                    <span className={agent.enabled ? chipLive : chipMuted}>
                      {agent.enabled ? "connected" : "off"}
                    </span>
                  </p>
                  <p className="mt-2 mb-0 text-muted">{agent.description || agent.cardUrl}</p>
                  {agent.skills.length > 0 ? (
                    <p className="mt-2 mb-0 text-muted">skills {agent.skills.join(", ")}</p>
                  ) : null}
                  {agent.env.length > 0 ? (
                    <p className="mt-2 mb-0 text-muted">env {agent.env.join(", ")}</p>
                  ) : null}
                  {agent.missing.length > 0 ? (
                    <p className="mt-2 mb-0">
                      <span className={chipBad}>missing {agent.missing.join(", ")}</span>
                    </p>
                  ) : null}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void run(() => window.agent.setRemoteAgent(agent.slug, !agent.enabled))
                    }
                    className={`mt-3 ${btnLive}`}
                  >
                    {agent.enabled ? "Disconnect" : "Connect"}
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
      {dialog === "agent" && hub ? (
        <HubDialog title="Add agent" busy={busy} error={error} onClose={closeDialog}>
          <AgentForm
            busy={busy}
            packs={hub.packs.map((pack) => pack.slug)}
            templates={hub.templates ?? []}
            onAdd={run}
            onDone={() => setDialog(null)}
            onCancel={closeDialog}
          />
        </HubDialog>
      ) : null}
      {dialog === "skill" ? (
        <HubDialog title="Add skill" busy={busy} error={error} onClose={closeDialog}>
          <SkillForm
            busy={busy}
            onAdd={run}
            onDone={() => setDialog(null)}
            onCancel={closeDialog}
          />
        </HubDialog>
      ) : null}
      {dialog === "connector" ? (
        <HubDialog title="Add connector" busy={busy} error={error} onClose={closeDialog}>
          <ConnectorForm
            busy={busy}
            onAdd={run}
            onDone={() => setDialog(null)}
            onCancel={closeDialog}
          />
        </HubDialog>
      ) : null}
      {dialog === "remote" ? (
        <HubDialog title="Add remote agent" busy={busy} error={error} onClose={closeDialog}>
          <RemoteForm
            busy={busy}
            onAdd={run}
            onDone={() => setDialog(null)}
            onCancel={closeDialog}
          />
        </HubDialog>
      ) : null}
    </section>
  );
}

function ListBar({
  title,
  action,
  busy,
  onAdd,
}: {
  title: string;
  action?: string;
  busy?: boolean;
  onAdd?: () => void;
}) {
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
      <p className="m-0 text-xs font-medium tracking-wide text-muted uppercase">{title}</p>
      {action && onAdd ? (
        <button type="button" disabled={busy} onClick={onAdd} className={btnPrimary}>
          {action}
        </button>
      ) : null}
    </div>
  );
}

function HubDialog({
  title,
  busy,
  error,
  onClose,
  children,
}: {
  title: string;
  busy: boolean;
  error: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const titleId = useId();

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-ink/70 p-3">
      <button
        type="button"
        aria-label="Close dialog"
        disabled={busy}
        onClick={onClose}
        className="absolute inset-0 cursor-default"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative z-10 flex max-h-full w-full max-w-xl flex-col overflow-hidden border border-rule bg-panel shadow-lg"
      >
        <header className="flex h-10 shrink-0 items-center justify-between border-b border-rule px-3">
          <p id={titleId} className="m-0 text-sm text-paper">
            {title}
          </p>
          <button
            type="button"
            aria-label="Close"
            disabled={busy}
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center text-muted hover:text-paper"
          >
            ×
          </button>
        </header>
        {error ? <p className="m-0 shrink-0 px-3 pt-3 text-bad">{error}</p> : null}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{children}</div>
      </div>
    </div>
  );
}

function ConnectorTools({
  slug,
  busy,
  onChange,
}: {
  slug: string;
  busy: boolean;
  onChange: (action: () => Promise<{ ok: boolean; message?: string }>) => Promise<boolean>;
}) {
  const [tools, setTools] = useState<HubTool[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void window.agent
      .listTools(slug)
      .then((result) => {
        if (cancelled) return;
        if (!result.ok) {
          setError(result.message ?? "Could not list tools.");
          setTools([]);
          return;
        }
        setError("");
        setTools(result.tools ?? []);
      })
      .catch(() => {
        if (!cancelled) setError("Could not list tools.");
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  if (error) return <p className="mt-3 text-bad">{error}</p>;
  if (!tools) return <p className="mt-3 text-muted">Reading tools…</p>;
  if (tools.length === 0) return <p className="mt-3 text-muted">No tools.</p>;
  return (
    <ul className="mt-3 grid gap-2">
      {tools.map((tool) => (
        <li key={tool.name} className="flex flex-wrap items-center gap-3">
          <span className="text-paper">{tool.name}</span>
          <span className={chipMuted}>{tool.readOnly ? "read" : "write"}</span>
          <span className={tool.enabled ? chipLive : chipMuted}>{tool.enabled ? "on" : "off"}</span>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void onChange(() => window.agent.setTool(slug, tool.name, !tool.enabled)).then(
                async (ok) => {
                  if (!ok) return;
                  const result = await window.agent.listTools(slug);
                  if (result.ok) setTools(result.tools ?? []);
                },
              )
            }
            className={btnLive}
          >
            {tool.enabled ? "Turn off" : "Turn on"}
          </button>
        </li>
      ))}
    </ul>
  );
}

function SkillForm({
  busy,
  onAdd,
  onDone,
  onCancel,
}: {
  busy: boolean;
  onAdd: (action: () => Promise<{ ok: boolean; message?: string }>) => Promise<boolean>;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [body, setBody] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    const input: HubAddSkill = { name, description, body };
    const ok = await onAdd(() => window.agent.addSkill(input));
    if (!ok) return;
    onDone();
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex min-h-0 flex-1 flex-col">
      <div className="grid min-h-0 flex-1 gap-3 overflow-auto p-3">
        <label className="text-sm text-muted">
          Name
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            disabled={busy}
            spellCheck={false}
            className={fieldClass}
          />
        </label>
        <label className="text-sm text-muted">
          Description
          <input
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            disabled={busy}
            className={fieldClass}
          />
        </label>
        <label className="text-sm text-muted">
          Body
          <textarea
            value={body}
            onChange={(event) => setBody(event.target.value)}
            disabled={busy}
            rows={4}
            className={`${fieldClass} min-h-24 py-2`}
          />
        </label>
      </div>
      <FormActions busy={busy} submit="Add skill" onCancel={onCancel} />
    </form>
  );
}

function ConnectorForm({
  busy,
  onAdd,
  onDone,
  onCancel,
}: {
  busy: boolean;
  onAdd: (action: () => Promise<{ ok: boolean; message?: string }>) => Promise<boolean>;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [transport, setTransport] = useState<"stdio" | "http">("stdio");
  const [command, setCommand] = useState("");
  const [args, setArgs] = useState("");
  const [url, setUrl] = useState("");
  const [env, setEnv] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    const input: HubAddConnector = {
      slug,
      name: name.trim() || undefined,
      transport,
      command: transport === "stdio" ? command : undefined,
      args:
        transport === "stdio"
          ? args
              .split(/\s+/)
              .map((item) => item.trim())
              .filter(Boolean)
          : undefined,
      url: transport === "http" ? url : undefined,
      env: env
        .split(/[,\s]+/)
        .map((item) => item.trim())
        .filter(Boolean),
    };
    const ok = await onAdd(() => window.agent.addConnector(input));
    if (!ok) return;
    onDone();
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex min-h-0 flex-1 flex-col">
      <div className="grid min-h-0 flex-1 gap-3 overflow-auto p-3">
        <label className="text-sm text-muted">
          Slug
          <input
            value={slug}
            onChange={(event) => setSlug(event.target.value)}
            disabled={busy}
            spellCheck={false}
            className={fieldClass}
          />
        </label>
        <label className="text-sm text-muted">
          Name
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            disabled={busy}
            className={fieldClass}
          />
        </label>
        <label className="text-sm text-muted">
          Transport
          <select
            value={transport}
            onChange={(event) => setTransport(event.target.value === "http" ? "http" : "stdio")}
            disabled={busy}
            className={fieldClass}
          >
            <option value="stdio">stdio</option>
            <option value="http">http</option>
          </select>
        </label>
        {transport === "stdio" ? (
          <>
            <label className="text-sm text-muted">
              Command
              <input
                value={command}
                onChange={(event) => setCommand(event.target.value)}
                disabled={busy}
                spellCheck={false}
                className={fieldClass}
              />
            </label>
            <label className="text-sm text-muted">
              Args
              <input
                value={args}
                onChange={(event) => setArgs(event.target.value)}
                disabled={busy}
                spellCheck={false}
                className={fieldClass}
              />
            </label>
          </>
        ) : (
          <label className="text-sm text-muted">
            URL
            <input
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              disabled={busy}
              spellCheck={false}
              className={fieldClass}
            />
          </label>
        )}
        <label className="text-sm text-muted">
          Env names
          <input
            value={env}
            onChange={(event) => setEnv(event.target.value)}
            disabled={busy}
            spellCheck={false}
            placeholder="TOKEN_NAME"
            className={fieldClass}
          />
        </label>
      </div>
      <FormActions busy={busy} submit="Add connector" onCancel={onCancel} />
    </form>
  );
}

function RemoteForm({
  busy,
  onAdd,
  onDone,
  onCancel,
}: {
  busy: boolean;
  onAdd: (action: () => Promise<{ ok: boolean; message?: string }>) => Promise<boolean>;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [cardUrl, setCardUrl] = useState("");
  const [env, setEnv] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    const input: HubAddRemote = {
      slug,
      name: name.trim() || undefined,
      cardUrl,
      env: env
        .split(/[,\s]+/)
        .map((item) => item.trim())
        .filter(Boolean),
    };
    const ok = await onAdd(() => window.agent.addRemote(input));
    if (!ok) return;
    onDone();
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex min-h-0 flex-1 flex-col">
      <div className="grid min-h-0 flex-1 gap-3 overflow-auto p-3">
        <label className="text-sm text-muted">
          Slug
          <input
            value={slug}
            onChange={(event) => setSlug(event.target.value)}
            disabled={busy}
            spellCheck={false}
            className={fieldClass}
          />
        </label>
        <label className="text-sm text-muted">
          Name
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            disabled={busy}
            className={fieldClass}
          />
        </label>
        <label className="text-sm text-muted">
          Agent Card URL
          <input
            value={cardUrl}
            onChange={(event) => setCardUrl(event.target.value)}
            disabled={busy}
            spellCheck={false}
            placeholder="http://127.0.0.1:4778/.well-known/agent-card.json"
            className={fieldClass}
          />
        </label>
        <label className="text-sm text-muted">
          Env names
          <input
            value={env}
            onChange={(event) => setEnv(event.target.value)}
            disabled={busy}
            spellCheck={false}
            placeholder="TOKEN_NAME"
            className={fieldClass}
          />
        </label>
      </div>
      <FormActions busy={busy} submit="Add remote agent" onCancel={onCancel} />
    </form>
  );
}

function AgentForm({
  busy,
  packs,
  templates,
  onAdd,
  onDone,
  onCancel,
}: {
  busy: boolean;
  packs: string[];
  templates: HubTemplate[];
  onAdd: (action: () => Promise<{ ok: boolean; message?: string }>) => Promise<boolean>;
  onDone: () => void;
  onCancel: () => void;
}) {
  const starter = templates.find((item) => item.id === "specialist") ?? templates[0];
  const [template, setTemplate] = useState(starter?.id ?? "specialist");
  const [slug, setSlug] = useState("");
  const [name, setName] = useState(starter?.name ?? "");
  const [description, setDescription] = useState(starter?.description ?? "");
  const [model, setModel] = useState(starter?.model ?? "auto");
  const [instructions, setInstructions] = useState(starter?.instructions ?? "");
  const [context, setContext] = useState(starter?.context ?? "");
  const [skillName, setSkillName] = useState(starter?.skill.name ?? "");
  const [skillDescription, setSkillDescription] = useState(starter?.skill.description ?? "");
  const [skillBody, setSkillBody] = useState(starter?.skill.body ?? "");
  const [picked, setPicked] = useState<string[]>(starter?.packs ?? ["skill", "memory"]);

  function applyTemplate(id: string) {
    const next = templates.find((item) => item.id === id);
    setTemplate(id);
    if (!next) return;
    setName(next.name);
    setDescription(next.description);
    setModel(next.model);
    setInstructions(next.instructions);
    setContext(next.context);
    setSkillName(next.skill.name);
    setSkillDescription(next.skill.description);
    setSkillBody(next.skill.body);
    setPicked(next.packs);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const input: HubAddAgent = {
      slug,
      name: name.trim() || undefined,
      description: description.trim() || undefined,
      model: model.trim() || undefined,
      instructions,
      context: context.trim() || undefined,
      packs: picked,
      template,
      skillName: skillName.trim() || undefined,
      skillDescription: skillDescription.trim() || undefined,
      skillBody: skillBody.trim() || undefined,
    };
    const ok = await onAdd(() => window.agent.addAgent(input));
    if (!ok) return;
    onDone();
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex min-h-0 flex-1 flex-col">
      <div className="grid min-h-0 flex-1 gap-3 overflow-auto p-3">
        <label className="text-sm text-muted">
          Template
          <select
            value={template}
            onChange={(event) => applyTemplate(event.target.value)}
            disabled={busy}
            className={fieldClass}
          >
            {templates.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm text-muted">
          Slug
          <input
            value={slug}
            onChange={(event) => setSlug(event.target.value)}
            disabled={busy}
            spellCheck={false}
            className={fieldClass}
          />
        </label>
        <label className="text-sm text-muted">
          Name
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            disabled={busy}
            className={fieldClass}
          />
        </label>
        <label className="text-sm text-muted">
          Description
          <input
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            disabled={busy}
            className={fieldClass}
          />
        </label>
        <label className="text-sm text-muted">
          Model
          <input
            value={model}
            onChange={(event) => setModel(event.target.value)}
            disabled={busy}
            spellCheck={false}
            className={fieldClass}
          />
        </label>
        <label className="text-sm text-muted">
          Instructions
          <textarea
            value={instructions}
            onChange={(event) => setInstructions(event.target.value)}
            disabled={busy}
            rows={4}
            className={`${fieldClass} min-h-24 py-2`}
          />
        </label>
        <label className="text-sm text-muted">
          Context
          <textarea
            value={context}
            onChange={(event) => setContext(event.target.value)}
            disabled={busy}
            rows={3}
            className={`${fieldClass} min-h-20 py-2`}
          />
        </label>
        <label className="text-sm text-muted">
          Skill name
          <input
            value={skillName}
            onChange={(event) => setSkillName(event.target.value)}
            disabled={busy}
            spellCheck={false}
            className={fieldClass}
          />
        </label>
        <label className="text-sm text-muted">
          Skill description
          <input
            value={skillDescription}
            onChange={(event) => setSkillDescription(event.target.value)}
            disabled={busy}
            className={fieldClass}
          />
        </label>
        <label className="text-sm text-muted">
          Skill body
          <textarea
            value={skillBody}
            onChange={(event) => setSkillBody(event.target.value)}
            disabled={busy}
            rows={3}
            className={`${fieldClass} min-h-20 py-2`}
          />
        </label>
        <fieldset className="m-0 border-0 p-0">
          <legend className="text-sm text-muted">Packs</legend>
          <div className="mt-2 flex flex-wrap gap-3">
            {packs.map((pack) => (
              <label
                key={pack}
                className="inline-flex min-h-11 items-center gap-2 text-sm text-paper"
              >
                <input
                  type="checkbox"
                  checked={picked.includes(pack)}
                  disabled={busy}
                  onChange={() =>
                    setPicked((current) =>
                      current.includes(pack)
                        ? current.filter((item) => item !== pack)
                        : [...current, pack],
                    )
                  }
                />
                {pack}
              </label>
            ))}
          </div>
        </fieldset>
      </div>
      <FormActions busy={busy} submit="Add agent" onCancel={onCancel} />
    </form>
  );
}

function FormActions({
  busy,
  submit,
  onCancel,
}: {
  busy: boolean;
  submit: string;
  onCancel: () => void;
}) {
  return (
    <div className="flex shrink-0 flex-wrap gap-2 border-t border-rule bg-panel px-3 py-3">
      <button type="submit" disabled={busy} className={btnPrimary}>
        {submit}
      </button>
      <button type="button" disabled={busy} onClick={onCancel} className={btnQuiet}>
        Cancel
      </button>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[5.5rem_1fr] sm:gap-2">
      <dt className="text-muted">{label}</dt>
      <dd className="m-0 break-words text-paper">{value}</dd>
    </div>
  );
}

function titleCase(value: string): string {
  if (!value) return value;
  return value.charAt(0).toUpperCase() + value.slice(1);
}
