import type { LogRecord, SpanRecord, TraceRecord } from "@verse/shared";

export type SpanTone = "ok" | "error" | "deny" | "running";

export type SpanNode = {
  span: SpanRecord;
  depth: number;
  synthetic: boolean;
  children: SpanNode[];
};

export type TurnSummary = {
  turnId: string;
  label: string;
  startedAt: string;
  durationMs: number;
  status: SpanTone;
  searchText: string;
};

export type WaterfallBar = {
  offsetPct: number;
  widthPct: number;
};

export type WaterfallLayout = {
  windowMs: number;
  bars: Record<string, WaterfallBar>;
};

export type ReadableStep = {
  role: string;
  title?: string;
  body: string;
  fields?: { key: string; value: string }[];
};

export type SpanView = {
  kindLabel: string;
  title: string;
  tone: SpanTone;
  input: ReadableStep[];
  output: ReadableStep[];
  rawInput?: string;
  rawOutput?: string;
};

const LABEL_CLIP = 88;

export function kindLabel(kind: SpanRecord["kind"]): string {
  if (kind === "turn") return "Turn";
  if (kind === "model") return "Model";
  if (kind === "tool") return "Tool";
  return "Approval";
}

export function isDenied(span: SpanRecord): boolean {
  return span.kind === "approval" && (span.debug?.output ?? "").trim().toLowerCase() === "deny";
}

export function spanTone(span: SpanRecord, synthetic = false): SpanTone {
  if (isDenied(span) || span.status === "error") return isDenied(span) ? "deny" : "error";
  if (synthetic) return "running";
  return "ok";
}

export function clipLabel(text: string, max = LABEL_CLIP): string {
  const compact = text.replace(/\s+/g, " ").trim();
  if (compact.length <= max) return compact;
  return `${compact.slice(0, max - 1)}…`;
}

export function parseDebug(text: string | undefined): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export function prettyRaw(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const parsed = parseDebug(text);
  if (parsed === null) return text;
  try {
    return JSON.stringify(parsed, null, 2);
  } catch {
    return text;
  }
}

export function formatArgs(args: unknown): { key: string; value: string }[] {
  if (args == null) return [];
  if (typeof args !== "object" || Array.isArray(args)) {
    return [{ key: "value", value: stringifyValue(args) }];
  }
  return Object.entries(args as Record<string, unknown>).map(([key, value]) => ({
    key,
    value: stringifyValue(value),
  }));
}

export function readToolText(text: string): { summary: string; detail: string; raw: string } {
  const parsed = parseDebug(text);
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    const record = parsed as Record<string, unknown>;
    const summary = typeof record.summary === "string" ? record.summary : "";
    const stdout = typeof record.stdout === "string" ? record.stdout.trim() : "";
    const stderr = typeof record.stderr === "string" ? record.stderr.trim() : "";
    const detail = [stdout, stderr].filter(Boolean).join("\n");
    if (summary || detail) {
      return { summary: summary || "Tool finished.", detail, raw: text };
    }
  }
  return { summary: text, detail: "", raw: text };
}

export function turnIds(spans: SpanRecord[], traces: TraceRecord[]): string[] {
  const ids = new Set<string>();
  for (const span of spans) ids.add(span.turnId);
  for (const trace of traces) ids.add(trace.turnId);
  return [...ids].sort(
    (left, right) => turnStartedMs(right, spans, traces) - turnStartedMs(left, spans, traces),
  );
}

export function summarizeTurns(spans: SpanRecord[], traces: TraceRecord[]): TurnSummary[] {
  return turnIds(spans, traces).map((turnId) => summarizeTurn(turnId, spans, traces));
}

export function summarizeTurn(
  turnId: string,
  spans: SpanRecord[],
  traces: TraceRecord[],
): TurnSummary {
  const turnSpans = spans.filter((span) => span.turnId === turnId);
  const turnTraces = traces.filter((trace) => trace.turnId === turnId);
  const tree = buildSpanTree(turnSpans, turnId);
  const root = tree[0]?.span;
  const label = turnLabel(turnId, turnSpans);
  const startedAt = root?.startedAt ?? earliestStart(turnSpans, turnTraces);
  const durationMs = root?.durationMs ?? spanWindowMs(turnSpans, turnTraces);
  const status = turnStatus(turnSpans, turnTraces, tree[0]?.synthetic === true);
  const names = [
    label,
    turnId,
    ...turnSpans.map((span) => span.name),
    ...turnSpans.map((span) => span.toolName ?? ""),
    ...turnSpans.map((span) => span.model ?? ""),
    ...turnTraces.map((trace) => trace.toolName ?? ""),
    ...turnTraces.map((trace) => trace.model ?? ""),
  ];
  return {
    turnId,
    label,
    startedAt,
    durationMs,
    status,
    searchText: names.join(" ").toLowerCase(),
  };
}

export function turnLabel(turnId: string, spans: SpanRecord[]): string {
  const turn = spans.find((span) => span.kind === "turn" && span.debug?.input);
  if (turn?.debug?.input) return clipLabel(turn.debug.input);
  for (const span of spans) {
    if (span.kind !== "model" || !span.debug?.input) continue;
    const parsed = parseDebug(span.debug.input);
    const user = firstUserMessage(parsed);
    if (user) return clipLabel(user);
  }
  return turnId;
}

export function buildSpanTree(spans: SpanRecord[], turnId: string): SpanNode[] {
  const turnSpans = spans.filter((span) => span.turnId === turnId);
  if (turnSpans.length === 0) return [];
  const byId = new Map(turnSpans.map((span) => [span.spanId, span]));
  const children = new Map<string, SpanRecord[]>();
  const roots: SpanRecord[] = [];
  const orphans: SpanRecord[] = [];

  for (const span of sortSpans(turnSpans)) {
    if (span.parentSpanId && byId.has(span.parentSpanId)) {
      const list = children.get(span.parentSpanId) ?? [];
      list.push(span);
      children.set(span.parentSpanId, list);
      continue;
    }
    if (span.kind === "turn" || !span.parentSpanId) {
      roots.push(span);
      continue;
    }
    orphans.push(span);
  }

  const turnRoot = roots.find((span) => span.kind === "turn");
  if (!turnRoot && orphans.length > 0) {
    const synthetic = synthesizeTurn(turnId, orphans);
    return [
      {
        span: synthetic,
        depth: 0,
        synthetic: true,
        children: sortSpans(orphans).map((span) => nest(span, 1, children)),
      },
    ];
  }

  const attached = turnRoot
    ? roots.filter((span) => span.spanId !== turnRoot.spanId).concat(orphans)
    : [];
  if (turnRoot && attached.length > 0) {
    const list = children.get(turnRoot.spanId) ?? [];
    children.set(turnRoot.spanId, sortSpans([...list, ...attached]));
  }

  const orderedRoots = turnRoot ? [turnRoot] : sortSpans(roots);
  return orderedRoots.map((span) => nest(span, 0, children));
}

export function flattenTree(nodes: SpanNode[]): SpanNode[] {
  const rows: SpanNode[] = [];
  const walk = (node: SpanNode) => {
    rows.push(node);
    for (const child of node.children) walk(child);
  };
  for (const node of nodes) walk(node);
  return rows;
}

export function layoutWaterfall(spans: SpanRecord[]): WaterfallLayout {
  if (spans.length === 0) return { windowMs: 1, bars: {} };
  const starts = spans.map((span) => Date.parse(span.startedAt) || 0);
  const ends = spans.map((span, index) => starts[index] + Math.max(span.durationMs, 0));
  const startMs = Math.min(...starts);
  const endMs = Math.max(...ends, startMs + 1);
  const windowMs = Math.max(endMs - startMs, 1);
  const bars: Record<string, WaterfallBar> = {};
  for (const [index, span] of spans.entries()) {
    const start = starts[index] ?? startMs;
    const offsetPct = clampPct(((start - startMs) / windowMs) * 100);
    const rawWidth = (Math.max(span.durationMs, 0) / windowMs) * 100;
    const widthPct = clampPct(Math.max(rawWidth, 1.5), 100 - offsetPct);
    bars[span.spanId] = { offsetPct, widthPct };
  }
  return { windowMs, bars };
}

export function viewSpan(span: SpanRecord, synthetic = false): SpanView {
  const tone = spanTone(span, synthetic);
  return {
    kindLabel: kindLabel(span.kind),
    title: spanTitle(span, synthetic),
    tone,
    input: readInput(span),
    output: readOutput(span, synthetic),
    rawInput: prettyRaw(span.debug?.input),
    rawOutput: prettyRaw(span.debug?.output),
  };
}

export function logTargetSpanId(log: LogRecord): string | undefined {
  const field = log.fields?.spanId;
  if (typeof field === "string" && field.length > 0) return field;
  return log.spanId;
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))} ms`;
  return `${(ms / 1000).toFixed(ms >= 10000 ? 1 : 2)} s`;
}

export function formatClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function nest(span: SpanRecord, depth: number, children: Map<string, SpanRecord[]>): SpanNode {
  return {
    span,
    depth,
    synthetic: false,
    children: sortSpans(children.get(span.spanId) ?? []).map((child) =>
      nest(child, depth + 1, children),
    ),
  };
}

function synthesizeTurn(turnId: string, children: SpanRecord[]): SpanRecord {
  const startedAt = earliestStart(children, []);
  const startMs = Date.parse(startedAt) || Date.now();
  const endMs = Math.max(
    ...children.map(
      (span) => (Date.parse(span.startedAt) || startMs) + Math.max(span.durationMs, 0),
    ),
    startMs,
  );
  const failed = children.some((span) => span.status === "error" || isDenied(span));
  return {
    spanId: children[0]?.parentSpanId ?? `pending:${turnId}`,
    turnId,
    conversationId: children[0]?.conversationId,
    agentId: children[0]?.agentId,
    kind: "turn",
    name: "turn",
    startedAt,
    durationMs: Math.max(endMs - startMs, 0),
    status: failed ? "error" : "ok",
    debug: {
      input: turnLabel(turnId, children),
    },
  };
}

function spanTitle(span: SpanRecord, synthetic: boolean): string {
  if (span.kind === "turn") {
    if (synthetic) return clipLabel(span.debug?.input || "Turn in progress");
    return clipLabel(span.debug?.input || "Turn");
  }
  if (span.kind === "approval") {
    const decision = isDenied(span) ? "Denied" : "Approval";
    return `${decision} · ${span.toolName ?? span.name}`;
  }
  return span.toolName ?? span.model ?? span.name;
}

function readInput(span: SpanRecord): ReadableStep[] {
  const text = span.debug?.input;
  if (!text) return [];
  if (span.kind === "turn") return [{ role: "USER", body: text }];
  if (span.kind === "model") return readModelInput(text);
  return readArgs(text, "INPUT");
}

function readOutput(span: SpanRecord, synthetic: boolean): ReadableStep[] {
  const text = span.debug?.output;
  if (synthetic && !text) return [{ role: "STATUS", body: "Turn in progress." }];
  if (!text) return [];
  if (span.kind === "turn") return [{ role: "ASSISTANT", body: text }];
  if (span.kind === "model") return readModelOutput(text);
  if (span.kind === "approval") {
    const decision = text.trim().toLowerCase() === "deny" ? "Deny" : "Approve";
    return [{ role: "DECISION", body: decision }];
  }
  return readToolOutput(text);
}

function readModelInput(text: string): ReadableStep[] {
  const parsed = parseDebug(text);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return [{ role: "INPUT", body: text }];
  }
  const record = parsed as Record<string, unknown>;
  const steps: ReadableStep[] = [];
  if (typeof record.system === "string" && record.system.trim()) {
    steps.push({ role: "SYSTEM", body: record.system });
  }
  if (Array.isArray(record.messages)) {
    for (const message of record.messages) steps.push(...readMessage(message));
  }
  if (Array.isArray(record.tools) && record.tools.length > 0) {
    const names = record.tools.filter((item): item is string => typeof item === "string");
    if (names.length > 0) {
      steps.push({ role: "TOOLS", body: names.join(", ") });
    }
  }
  return steps.length > 0 ? steps : [{ role: "INPUT", body: text }];
}

function readModelOutput(text: string): ReadableStep[] {
  const parsed = parseDebug(text);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return [{ role: "ASSISTANT", body: text }];
  }
  const record = parsed as Record<string, unknown>;
  const steps: ReadableStep[] = [];
  const content = contentText(record.content);
  if (content) steps.push({ role: "ASSISTANT", body: content });
  if (Array.isArray(record.tool_calls)) {
    for (const call of record.tool_calls) steps.push(readToolCall(call));
  }
  return steps.length > 0 ? steps : [{ role: "ASSISTANT", body: text }];
}

function readMessage(value: unknown): ReadableStep[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return [{ role: "MESSAGE", body: stringifyValue(value) }];
  }
  const record = value as Record<string, unknown>;
  const role = typeof record.role === "string" ? record.role.toUpperCase() : "MESSAGE";
  const steps: ReadableStep[] = [];
  const content = contentText(record.content);
  if (content) steps.push({ role, body: content });
  if (Array.isArray(record.tool_calls)) {
    for (const call of record.tool_calls) steps.push(readToolCall(call));
  }
  if (steps.length === 0) steps.push({ role, body: contentText(record.content) || "(empty)" });
  return steps;
}

function readToolCall(value: unknown): ReadableStep {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { role: "TOOL CALL", body: stringifyValue(value) };
  }
  const record = value as Record<string, unknown>;
  const fn =
    record.function && typeof record.function === "object" && !Array.isArray(record.function)
      ? (record.function as Record<string, unknown>)
      : record;
  const name = typeof fn.name === "string" ? fn.name : "tool";
  const rawArgs = fn.arguments ?? fn.input;
  const parsedArgs = typeof rawArgs === "string" ? (parseDebug(rawArgs) ?? rawArgs) : rawArgs;
  return {
    role: "TOOL CALL",
    title: name,
    body: "",
    fields: formatArgs(parsedArgs),
  };
}

function readArgs(text: string, role: string): ReadableStep[] {
  const parsed = parseDebug(text);
  if (parsed === null) return [{ role, body: text }];
  const fields = formatArgs(parsed);
  if (fields.length === 0) return [{ role, body: "No arguments." }];
  return [{ role, body: "", fields }];
}

function readToolOutput(text: string): ReadableStep[] {
  const parsed = readToolText(text);
  const steps: ReadableStep[] = [{ role: "RESULT", body: parsed.summary }];
  if (parsed.detail) steps.push({ role: "DETAIL", body: parsed.detail });
  return steps;
}

function firstUserMessage(parsed: unknown): string | null {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const messages = (parsed as Record<string, unknown>).messages;
  if (!Array.isArray(messages)) return null;
  for (const message of messages) {
    if (!message || typeof message !== "object" || Array.isArray(message)) continue;
    const record = message as Record<string, unknown>;
    if (record.role === "user") {
      const text = contentText(record.content);
      if (text) return text;
    }
  }
  return null;
}

function turnStatus(spans: SpanRecord[], traces: TraceRecord[], running: boolean): SpanTone {
  if (spans.some((span) => isDenied(span))) return "deny";
  if (
    spans.some((span) => span.status === "error") ||
    traces.some((trace) => trace.status === "error")
  ) {
    return "error";
  }
  if (running) return "running";
  return "ok";
}

function turnStartedMs(turnId: string, spans: SpanRecord[], traces: TraceRecord[]): number {
  const turn = spans.find((span) => span.turnId === turnId && span.kind === "turn");
  if (turn) return Date.parse(turn.startedAt) || 0;
  return (
    Date.parse(
      earliestStart(
        spans.filter((span) => span.turnId === turnId),
        traces.filter((trace) => trace.turnId === turnId),
      ),
    ) || 0
  );
}

function earliestStart(spans: SpanRecord[], traces: TraceRecord[]): string {
  const stamps = [...spans.map((span) => span.startedAt), ...traces.map((trace) => trace.startedAt)]
    .filter(Boolean)
    .sort();
  return stamps[0] ?? "";
}

function spanWindowMs(spans: SpanRecord[], traces: TraceRecord[]): number {
  const starts = [
    ...spans.map((span) => Date.parse(span.startedAt) || 0),
    ...traces.map((trace) => Date.parse(trace.startedAt) || 0),
  ].filter((value) => value > 0);
  if (starts.length === 0) return 0;
  const start = Math.min(...starts);
  const ends = [
    ...spans.map((span) => (Date.parse(span.startedAt) || start) + Math.max(span.durationMs, 0)),
    ...traces.map(
      (trace) => (Date.parse(trace.startedAt) || start) + Math.max(trace.durationMs, 0),
    ),
  ];
  return Math.max(...ends) - start;
}

function sortSpans(spans: SpanRecord[]): SpanRecord[] {
  return [...spans].sort((left, right) => {
    const delta = (Date.parse(left.startedAt) || 0) - (Date.parse(right.startedAt) || 0);
    if (delta !== 0) return delta;
    return left.spanId.localeCompare(right.spanId);
  });
}

function contentText(value: unknown): string {
  if (typeof value === "string") return value;
  if (value == null) return "";
  return stringifyValue(value);
}

function stringifyValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value == null) return "";
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function clampPct(value: number, max = 100): number {
  return Math.min(max, Math.max(0, value));
}
