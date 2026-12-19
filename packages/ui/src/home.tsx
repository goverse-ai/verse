import type { AgentInfo } from "@verse/shared";
import { useEffect, useState } from "react";
import { btnPrimary, panelClass } from "./styles";

export function Home({
  intro,
  onOpenChat,
  openLabel = "Open chat",
}: {
  intro: string;
  onOpenChat: () => void;
  openLabel?: string;
}) {
  const [facts, setFacts] = useState<AgentInfo | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    if (!window.agent) {
      setError("This window is missing the desktop bridge.");
      return;
    }
    const timer = window.setTimeout(() => {
      if (!cancelled) setError("The local agent did not answer.");
    }, 8000);
    window.agent
      .info()
      .then((payload) => {
        if (cancelled) return;
        window.clearTimeout(timer);
        setFacts(payload);
        setError("");
      })
      .catch(() => {
        if (cancelled) return;
        window.clearTimeout(timer);
        setError("Could not read the local agent.");
      });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  return (
    <section className={panelClass}>
      <p className="m-0 text-xs font-medium tracking-wide text-muted uppercase">Agent</p>
      <p className="mt-3 text-sm leading-6 text-paper">{intro}</p>
      {error ? <p className="mt-3 text-bad">{error}</p> : null}
      {facts ? (
        <dl className="mt-4 grid gap-3 text-sm">
          <Fact label="Name" value={facts.name} />
          <Fact label="Model" value={facts.model} />
          <Fact label="Packs" value={facts.packs.join(", ") || "none"} />
          <Fact label="Tools" value={String(facts.tools)} />
          <Fact label="Store" value={facts.store ?? "unset"} />
          {facts.refused ? <p className="m-0 text-bad">{facts.refused}</p> : null}
          {facts.skipped.length > 0 ? (
            <p className="m-0 text-bad">{facts.skipped.join(" ")}</p>
          ) : null}
        </dl>
      ) : error ? null : (
        <p className="mt-3 text-muted">Reading the local agent…</p>
      )}
      <button type="button" onClick={onOpenChat} className={`mt-5 ${btnPrimary}`}>
        {openLabel}
      </button>
    </section>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[7rem_1fr] sm:gap-3">
      <dt className="text-muted">{label}</dt>
      <dd className="m-0 break-words text-paper">{value}</dd>
    </div>
  );
}
