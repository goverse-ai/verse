import type { MetricSnapshot, SpanRecord, TraceRecord } from "@verse/shared";

export function snapshotMetrics(input: {
  traces: readonly TraceRecord[];
  spans: readonly SpanRecord[];
  busy?: boolean;
  sockets?: number;
  store?: string | null;
}): MetricSnapshot {
  const turns = input.spans.filter((span) => span.kind === "turn");
  const model = input.traces.filter((trace) => trace.kind === "model");
  const tools = input.traces.filter((trace) => trace.kind === "tool");
  const approvals = input.spans.filter((span) => span.kind === "approval");
  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;
  for (const trace of model) {
    promptTokens += trace.usage?.promptTokens ?? 0;
    completionTokens += trace.usage?.completionTokens ?? 0;
    totalTokens += trace.usage?.totalTokens ?? 0;
  }
  return {
    turns: new Set([
      ...turns.map((span) => span.turnId),
      ...input.traces.map((trace) => trace.turnId),
    ]).size,
    modelCalls: model.length,
    toolCalls: tools.length,
    errors:
      input.traces.filter((trace) => trace.status === "error").length +
      turns.filter((span) => span.status === "error").length,
    approvals: approvals.length,
    denials: approvals.filter((span) => span.debug?.output === "deny").length,
    promptTokens,
    completionTokens,
    totalTokens,
    modelLatencyMs: latency(model.map((trace) => trace.durationMs)),
    toolLatencyMs: latency(tools.map((trace) => trace.durationMs)),
    busy: input.busy === true,
    sockets: input.sockets ?? 0,
    store: input.store ?? null,
  };
}

function latency(values: number[]): { p50: number; p95: number; max: number } {
  if (values.length === 0) return { p50: 0, p95: 0, max: 0 };
  const sorted = [...values].sort((left, right) => left - right);
  return {
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    max: sorted[sorted.length - 1] ?? 0,
  };
}

function percentile(sorted: number[], point: number): number {
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * point) - 1));
  return sorted[index] ?? 0;
}

export function emptyMetrics(store: string | null = null): MetricSnapshot {
  return snapshotMetrics({ traces: [], spans: [], store });
}
