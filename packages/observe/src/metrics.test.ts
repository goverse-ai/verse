import type { SpanRecord, TraceRecord } from "@verse/shared";
import { describe, expect, it } from "vitest";
import { snapshotMetrics } from "./metrics.js";

describe("snapshotMetrics", () => {
  it("counts turns, tokens, and denials", () => {
    const traces: TraceRecord[] = [
      {
        turnId: "ses_turn1",
        kind: "model",
        startedAt: "2026-01-01T00:00:00.000Z",
        durationMs: 20,
        status: "ok",
        usage: { promptTokens: 3, completionTokens: 5, totalTokens: 8 },
      },
      {
        turnId: "ses_turn1",
        kind: "tool",
        toolName: "git_read",
        startedAt: "2026-01-01T00:00:01.000Z",
        durationMs: 10,
        status: "ok",
      },
    ];
    const spans: SpanRecord[] = [
      {
        spanId: "spn_turn",
        turnId: "ses_turn1",
        kind: "turn",
        name: "turn",
        startedAt: "2026-01-01T00:00:00.000Z",
        durationMs: 40,
        status: "ok",
      },
      {
        spanId: "spn_approval",
        parentSpanId: "spn_turn",
        turnId: "ses_turn1",
        kind: "approval",
        name: "approval",
        startedAt: "2026-01-01T00:00:02.000Z",
        durationMs: 5,
        status: "ok",
        debug: { output: "deny" },
      },
    ];
    const metrics = snapshotMetrics({ traces, spans, busy: true, sockets: 2, store: "sqlite" });
    expect(metrics.turns).toBe(1);
    expect(metrics.modelCalls).toBe(1);
    expect(metrics.toolCalls).toBe(1);
    expect(metrics.totalTokens).toBe(8);
    expect(metrics.denials).toBe(1);
    expect(metrics.busy).toBe(true);
    expect(metrics.sockets).toBe(2);
    expect(metrics.modelLatencyMs.max).toBe(20);
  });
});
