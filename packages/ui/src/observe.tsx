import type { HealthInfo, LogRecord, MetricSnapshot, SpanRecord, TraceRecord } from "@verse/shared";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import {
  buildSpanTree,
  flattenTree,
  formatClock,
  formatDuration,
  layoutWaterfall,
  logTargetSpanId,
  type ReadableStep,
  summarizeTurns,
  type TurnSummary,
  viewSpan,
} from "./observe-model";
import { chipBad, chipLive, chipMuted, fieldClass, panelClass } from "./styles";

export function Observe() {
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [metrics, setMetrics] = useState<MetricSnapshot | null>(null);
  const [traces, setTraces] = useState<TraceRecord[]>([]);
  const [spans, setSpans] = useState<SpanRecord[]>([]);
  const [turnSpans, setTurnSpans] = useState<SpanRecord[]>([]);
  const [logs, setLogs] = useState<LogRecord[]>([]);
  const [turnId, setTurnId] = useState<string | null>(null);
  const [spanId, setSpanId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [error, setError] = useState("");

  const turns = useMemo(() => summarizeTurns(spans, traces), [spans, traces]);
  const selectedTurn = turnId ?? turns[0]?.turnId ?? null;

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [nextHealth, nextMetrics, nextTraces, nextSpans] = await Promise.all([
          window.agent.health(),
          window.agent.metrics(),
          window.agent.traces(),
          window.agent.spans(),
        ]);
        if (cancelled) return;
        const nextTurns = summarizeTurns(nextSpans, nextTraces);
        const activeTurn = turnId ?? nextTurns[0]?.turnId ?? null;
        const [scopedSpans, scopedLogs] = activeTurn
          ? await Promise.all([window.agent.spans(activeTurn), window.agent.logs(activeTurn)])
          : [[], []];
        if (cancelled) return;
        setHealth(nextHealth);
        setMetrics(nextMetrics);
        setTraces(nextTraces);
        setSpans(nextSpans);
        setTurnSpans(scopedSpans);
        setLogs(scopedLogs);
        setError("");
      } catch {
        if (!cancelled) setError("Could not read observe data.");
      }
    }
    void load();
    const timer = window.setInterval(() => {
      void load();
    }, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [turnId]);

  const visibleTurns = turns.filter((turn) => {
    if (errorsOnly && turn.status !== "error" && turn.status !== "deny") return false;
    const needle = query.trim().toLowerCase();
    return needle.length === 0 || turn.searchText.includes(needle);
  });
  const tree = selectedTurn ? buildSpanTree(turnSpans, selectedTurn) : [];
  const rows = flattenTree(tree);
  const waterfall = layoutWaterfall(rows.map((row) => row.span));
  const selectedSpan = rows.find((row) => row.span.spanId === spanId) ?? rows[0] ?? null;
  const view = selectedSpan ? viewSpan(selectedSpan.span, selectedSpan.synthetic) : null;

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
      {error ? <p className="m-0 text-bad">{error}</p> : null}
      <HostStrip health={health} metrics={metrics} />
      <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[16rem_minmax(16rem,1fr)_minmax(18rem,1.1fr)]">
        <Panel title="Turns" className="min-h-0 overflow-hidden">
          <div className="flex flex-col gap-2">
            <input
              className={fieldClass}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search prompt, tool, or model"
              aria-label="Search turns"
            />
            <label className="flex min-h-11 items-center gap-2 text-sm text-muted">
              <input
                type="checkbox"
                checked={errorsOnly}
                onChange={(event) => setErrorsOnly(event.target.checked)}
              />
              Errors only
            </label>
          </div>
          {visibleTurns.length === 0 ? (
            <p className="mt-3 mb-0 text-muted">
              {turns.length === 0 ? "No turns yet." : "No turns match."}
            </p>
          ) : null}
          <div className="mt-3 grid max-h-full gap-1 overflow-auto">
            {visibleTurns.map((turn) => (
              <TurnButton
                key={turn.turnId}
                turn={turn}
                active={turn.turnId === selectedTurn}
                onSelect={() => {
                  setTurnId(turn.turnId);
                  setSpanId(null);
                }}
              />
            ))}
          </div>
        </Panel>
        <Panel title="Trace" className="min-h-0 overflow-hidden">
          {rows.length === 0 ? <p className="m-0 text-muted">No spans for this turn.</p> : null}
          <div className="grid max-h-full gap-1 overflow-auto">
            {rows.map((row) => {
              const bar = waterfall.bars[row.span.spanId];
              const active = row.span.spanId === selectedSpan?.span.spanId;
              const tone = viewSpan(row.span, row.synthetic).tone;
              return (
                <button
                  key={row.span.spanId}
                  type="button"
                  onClick={() => setSpanId(row.span.spanId)}
                  className={`grid min-h-11 grid-cols-[minmax(0,1fr)_5.5rem] items-center gap-2 px-2 text-left ${
                    active ? "bg-row text-signal" : "text-paper hover:bg-row"
                  }`}
                  style={{ paddingLeft: `${0.5 + row.depth * 0.85}rem` }}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm">
                      <span className="text-muted">
                        {viewSpan(row.span, row.synthetic).kindLabel}
                      </span>{" "}
                      {viewSpan(row.span, row.synthetic).title}
                    </span>
                    <span className={`text-xs ${toneClass(tone)}`}>
                      {formatDuration(row.span.durationMs)}
                      {tone === "error" ? " · error" : ""}
                      {tone === "deny" ? " · denied" : ""}
                      {tone === "running" ? " · running" : ""}
                    </span>
                  </span>
                  <span className="relative h-2 bg-window">
                    <span
                      className={`absolute top-0 h-2 ${barClass(tone)}`}
                      style={{
                        left: `${bar?.offsetPct ?? 0}%`,
                        width: `${bar?.widthPct ?? 2}%`,
                      }}
                    />
                  </span>
                </button>
              );
            })}
          </div>
        </Panel>
        <Panel title="Span" className="min-h-0 overflow-auto">
          {selectedSpan && view ? (
            <div className="grid gap-3">
              <div>
                <p className="m-0 text-xs font-medium tracking-wide text-muted uppercase">
                  {view.kindLabel}
                </p>
                <p className="mt-1 mb-0 text-base text-paper">{view.title}</p>
                <p className={`mt-1 mb-0 text-sm ${toneClass(view.tone)}`}>
                  {formatDuration(selectedSpan.span.durationMs)}
                  {selectedSpan.span.model ? ` · ${selectedSpan.span.model}` : ""}
                  {selectedSpan.span.toolName ? ` · ${selectedSpan.span.toolName}` : ""}
                  {selectedSpan.span.usage?.totalTokens
                    ? ` · ${selectedSpan.span.usage.totalTokens} tokens`
                    : ""}
                </p>
              </div>
              <StepBlock title="Input" steps={view.input} empty="No input recorded." />
              <StepBlock title="Output" steps={view.output} empty="No output recorded." />
              {view.rawInput || view.rawOutput ? (
                <details className="border border-rule bg-window p-3">
                  <summary className="cursor-pointer text-xs text-muted">Raw JSON</summary>
                  {view.rawInput ? (
                    <pre className="mt-2 mb-0 overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-muted">
                      {view.rawInput}
                    </pre>
                  ) : null}
                  {view.rawOutput ? (
                    <pre className="mt-2 mb-0 overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-muted">
                      {view.rawOutput}
                    </pre>
                  ) : null}
                </details>
              ) : null}
            </div>
          ) : (
            <p className="m-0 text-muted">Select a span.</p>
          )}
        </Panel>
      </div>
      <Panel title="Logs" className="max-h-48 overflow-auto">
        {logs.length === 0 ? <p className="m-0 text-muted">No logs for this turn.</p> : null}
        <div className="grid gap-1">
          {logs.map((row) => {
            const target = logTargetSpanId(row);
            const known = Boolean(target && rows.some((item) => item.span.spanId === target));
            return (
              <button
                key={`${row.ts}-${row.msg}-${row.spanId ?? ""}`}
                type="button"
                disabled={!known}
                onClick={() => {
                  if (target) setSpanId(target);
                }}
                className="min-h-11 px-2 text-left font-mono text-xs text-muted hover:bg-row disabled:hover:bg-transparent"
              >
                <span className={levelChip(row.level)}>{row.level}</span>{" "}
                <span className="text-muted">{formatClock(row.ts)}</span> {row.component} {row.msg}
                {row.fields ? (
                  <span className="mt-1 block truncate text-muted">
                    {JSON.stringify(row.fields)}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </Panel>
    </section>
  );
}

function HostStrip({
  health,
  metrics,
}: {
  health: HealthInfo | null;
  metrics: MetricSnapshot | null;
}) {
  const ready = health?.ok === true;
  return (
    <details className={panelClass}>
      <summary className="cursor-pointer text-xs font-medium tracking-wide text-muted uppercase">
        Host
        <span className={`ml-2 ${ready ? "text-signal" : "text-muted"}`}>
          {health ? (ready ? "ready" : "not ready") : "reading"}
        </span>
        {metrics ? (
          <span className="ml-2 font-normal normal-case tracking-normal text-muted">
            {metrics.turns} turns · {metrics.errors} errors · {metrics.totalTokens} tokens
          </span>
        ) : null}
      </summary>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <div>
          <p className="m-0 text-xs font-medium tracking-wide text-muted uppercase">Health</p>
          {health ? (
            <dl className="mt-3 grid gap-3 text-sm">
              <Fact label="Ready" value={health.ok ? "yes" : "no"} live={health.ok} />
              <Fact label="Store" value={health.store.kind ?? "unset"} />
              <Fact label="Writable" value={health.store.writable ? "yes" : "no"} />
              <Fact
                label="Key"
                value={health.keyPresent ? "present" : "missing"}
                live={health.keyPresent}
              />
              <Fact
                label="Agent"
                value={health.agentLoaded ? "loaded" : "missing"}
                live={health.agentLoaded}
              />
              <Fact label="Packs" value={health.packs.join(", ") || "none"} />
              <Fact label="Busy" value={health.busy ? "yes" : "no"} />
            </dl>
          ) : (
            <p className="mt-3 mb-0 text-muted">Reading health…</p>
          )}
        </div>
        <div>
          <p className="m-0 text-xs font-medium tracking-wide text-muted uppercase">Metrics</p>
          {metrics ? (
            <dl className="mt-3 grid gap-3 text-sm">
              <Fact label="Turns" value={String(metrics.turns)} />
              <Fact label="Model calls" value={String(metrics.modelCalls)} />
              <Fact label="Tool calls" value={String(metrics.toolCalls)} />
              <Fact label="Errors" value={String(metrics.errors)} />
              <Fact label="Tokens" value={String(metrics.totalTokens)} />
              <Fact label="Denials" value={String(metrics.denials)} />
              <Fact label="Model p95" value={`${metrics.modelLatencyMs.p95} ms`} />
            </dl>
          ) : (
            <p className="mt-3 mb-0 text-muted">Reading metrics…</p>
          )}
        </div>
      </div>
    </details>
  );
}

function TurnButton({
  turn,
  active,
  onSelect,
}: {
  turn: TurnSummary;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`min-h-11 px-2 py-1 text-left ${
        active ? "bg-row text-signal" : "text-paper hover:bg-row"
      }`}
    >
      <span className="block truncate text-sm">{turn.label}</span>
      <span className={`block text-xs ${toneClass(turn.status)}`}>
        {formatClock(turn.startedAt)} · {formatDuration(turn.durationMs)}
        {turn.status === "error" ? " · error" : ""}
        {turn.status === "deny" ? " · denied" : ""}
        {turn.status === "running" ? " · running" : ""}
      </span>
    </button>
  );
}

function StepBlock({
  title,
  steps,
  empty,
}: {
  title: string;
  steps: ReadableStep[];
  empty: string;
}) {
  return (
    <div>
      <p className="m-0 text-xs font-medium tracking-wide text-muted uppercase">{title}</p>
      {steps.length === 0 ? <p className="mt-2 mb-0 text-sm text-muted">{empty}</p> : null}
      <div className="mt-2 grid gap-2">
        {steps.map((step, index) => (
          <article key={`${step.role}-${index}`} className="border border-rule bg-window p-3">
            <p className="m-0 text-xs font-medium tracking-wide text-muted uppercase">
              {step.role}
              {step.title ? ` · ${step.title}` : ""}
            </p>
            {step.body ? (
              <p className="mt-2 mb-0 whitespace-pre-wrap break-words text-sm leading-6 text-paper">
                {step.body}
              </p>
            ) : null}
            {step.fields && step.fields.length > 0 ? (
              <dl className="mt-2 grid gap-1 text-sm">
                {step.fields.map((field) => (
                  <div key={field.key} className="grid gap-1 sm:grid-cols-[7rem_1fr]">
                    <dt className="text-muted">{field.key}</dt>
                    <dd className="m-0 break-words font-mono text-xs text-paper">{field.value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </article>
        ))}
      </div>
    </div>
  );
}

function Panel({
  title,
  children,
  className = "",
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`${panelClass} flex min-h-0 flex-col ${className}`}>
      <p className="m-0 text-xs font-medium tracking-wide text-muted uppercase">{title}</p>
      <div className="mt-3 min-h-0 flex-1">{children}</div>
    </section>
  );
}

function Fact({ label, value, live }: { label: string; value: string; live?: boolean }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[7rem_1fr] sm:gap-3">
      <dt className="text-muted">{label}</dt>
      <dd className={`m-0 break-words ${live ? "text-signal" : "text-paper"}`}>{value}</dd>
    </div>
  );
}

function toneClass(tone: TurnSummary["status"]): string {
  if (tone === "error" || tone === "deny") return "text-bad";
  if (tone === "running") return "text-brass";
  return "text-muted";
}

function barClass(tone: TurnSummary["status"]): string {
  if (tone === "error" || tone === "deny") return "bg-bad";
  if (tone === "running") return "bg-brass";
  return "bg-signal";
}

function levelChip(level: LogRecord["level"]): string {
  if (level === "error") return chipBad;
  if (level === "warn") return chipMuted;
  return chipLive;
}
