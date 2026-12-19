import type { SpanRecord, TraceRecord } from "@verse/shared";
import { describe, expect, it } from "vitest";
import {
  buildSpanTree,
  flattenTree,
  isDenied,
  layoutWaterfall,
  logTargetSpanId,
  summarizeTurn,
  turnLabel,
  viewSpan,
} from "./observe-model";

const turn: SpanRecord = {
  spanId: "spn_turn",
  turnId: "ses_turn1",
  kind: "turn",
  name: "turn",
  startedAt: "2026-01-01T00:00:00.000Z",
  durationMs: 1200,
  status: "ok",
  debug: { input: "status please", output: "repo main clean" },
};

const model: SpanRecord = {
  spanId: "spn_model",
  parentSpanId: "spn_turn",
  turnId: "ses_turn1",
  kind: "model",
  name: "test-model",
  model: "test-model",
  startedAt: "2026-01-01T00:00:00.100Z",
  durationMs: 400,
  status: "ok",
  usage: { promptTokens: 10, completionTokens: 4, totalTokens: 14 },
  debug: {
    input: JSON.stringify({
      system: "You are git.",
      messages: [{ role: "user", content: "status please" }],
      tools: ["git_read"],
    }),
    output: JSON.stringify({
      content: "",
      tool_calls: [
        {
          id: "call_1",
          type: "function",
          function: { name: "git_read", arguments: '{"operation":"status"}' },
        },
      ],
    }),
  },
};

const tool: SpanRecord = {
  spanId: "spn_tool",
  parentSpanId: "spn_turn",
  turnId: "ses_turn1",
  kind: "tool",
  name: "git_read",
  toolName: "git_read",
  startedAt: "2026-01-01T00:00:00.500Z",
  durationMs: 80,
  status: "ok",
  debug: {
    input: JSON.stringify({ operation: "status" }),
    output: JSON.stringify({ ok: true, summary: "clean", stdout: "main" }),
  },
};

const approval: SpanRecord = {
  spanId: "spn_approval",
  parentSpanId: "spn_turn",
  turnId: "ses_turn1",
  kind: "approval",
  name: "git_write",
  toolName: "git_write",
  startedAt: "2026-01-01T00:00:00.700Z",
  durationMs: 200,
  status: "ok",
  debug: { input: JSON.stringify({ operation: "push" }), output: "deny" },
};

describe("observe model", () => {
  it("orders the tree as turn then children by start time", () => {
    const rows = flattenTree(buildSpanTree([tool, turn, approval, model], "ses_turn1"));
    expect(rows.map((row) => row.span.kind)).toEqual(["turn", "model", "tool", "approval"]);
    expect(rows.map((row) => row.depth)).toEqual([0, 1, 1, 1]);
  });

  it("synthesizes a turn root when the parent span is not written yet", () => {
    const rows = flattenTree(buildSpanTree([model, tool], "ses_turn1"));
    expect(rows[0]?.synthetic).toBe(true);
    expect(rows[0]?.span.kind).toBe("turn");
    expect(rows.slice(1).map((row) => row.span.spanId)).toEqual(["spn_model", "spn_tool"]);
  });

  it("labels a finished turn with the user prompt", () => {
    expect(turnLabel("ses_turn1", [turn, model])).toBe("status please");
    expect(summarizeTurn("ses_turn1", [turn, model, tool], []).label).toBe("status please");
  });

  it("labels an in-progress turn from the first model user message", () => {
    expect(turnLabel("ses_turn1", [model])).toBe("status please");
  });

  it("lays waterfall bars against the turn window", () => {
    const layout = layoutWaterfall([turn, model, tool]);
    expect(layout.bars.spn_turn?.offsetPct).toBe(0);
    expect(layout.bars.spn_model?.offsetPct).toBeGreaterThan(0);
    expect(layout.bars.spn_tool?.offsetPct).toBeGreaterThan(layout.bars.spn_model?.offsetPct ?? 0);
    expect(layout.bars.spn_turn?.widthPct).toBeGreaterThan(layout.bars.spn_model?.widthPct ?? 0);
  });

  it("reads model input as system, roles, and tool names", () => {
    const view = viewSpan(model);
    expect(view.input.map((step) => step.role)).toEqual(["SYSTEM", "USER", "TOOLS"]);
    expect(view.input[0]?.body).toBe("You are git.");
    expect(view.input[1]?.body).toBe("status please");
    expect(view.input[2]?.body).toBe("git_read");
    expect(view.output.some((step) => step.role === "TOOL CALL" && step.title === "git_read")).toBe(
      true,
    );
    expect(view.rawInput).toContain('"system"');
  });

  it("summarizes tool output and keeps labeled args", () => {
    const view = viewSpan(tool);
    expect(view.input[0]?.fields).toEqual([{ key: "operation", value: "status" }]);
    expect(view.output[0]).toEqual({ role: "RESULT", body: "clean" });
    expect(view.output[1]).toEqual({ role: "DETAIL", body: "main" });
    expect(view.rawOutput).toContain('"summary"');
  });

  it("labels a denied approval without relying on status text", () => {
    expect(isDenied(approval)).toBe(true);
    const view = viewSpan(approval);
    expect(view.tone).toBe("deny");
    expect(view.title).toBe("Denied · git_write");
    expect(view.output).toEqual([{ role: "DECISION", body: "Deny" }]);
    expect(summarizeTurn("ses_turn1", [turn, approval], []).status).toBe("deny");
  });

  it("falls back to raw text when debug JSON is clipped", () => {
    const clipped: SpanRecord = {
      ...model,
      debug: { input: '{"system":"You are git.","messages":[{"role":"user"', output: "not-json" },
    };
    const view = viewSpan(clipped);
    expect(view.input).toEqual([{ role: "INPUT", body: clipped.debug?.input }]);
    expect(view.output).toEqual([{ role: "ASSISTANT", body: "not-json" }]);
  });

  it("prefers a log field span id when jumping to a span", () => {
    expect(
      logTargetSpanId({
        ts: "2026-01-01T00:00:00.000Z",
        level: "info",
        component: "turn",
        msg: "model finished",
        spanId: "spn_turn",
        fields: { spanId: "spn_model" },
      }),
    ).toBe("spn_model");
  });

  it("marks a failed model trace on the turn summary", () => {
    const traces: TraceRecord[] = [
      {
        turnId: "ses_turn1",
        kind: "model",
        startedAt: "2026-01-01T00:00:00.100Z",
        durationMs: 400,
        status: "error",
      },
    ];
    expect(summarizeTurn("ses_turn1", [turn], traces).status).toBe("error");
  });
});
