import type { SpanRecord, ToolPack, TraceRecord } from "@verse/shared";
import { describe, expect, it } from "vitest";
import { runTurn } from "./turn.js";

function gitPack(runCall: ToolPack["runCall"]): ToolPack {
  return {
    slug: "git",
    contractVersion: 2,
    tools: [
      {
        type: "function",
        function: { name: "git_read", description: "read", parameters: { type: "object" } },
      },
    ],
    read: () => ({ specialist: "git", contractVersion: 2 }),
    needsStrongModel: () => false,
    parseCall: (name) =>
      name === "git_read"
        ? { ok: true, call: { name, input: {} }, repos: [] }
        : { ok: false, error: `Unknown tool ${name}.` },
    runCall,
  };
}

describe("runTurn", () => {
  it("stops before the model when no pack is mounted", async () => {
    let called = 0;
    const events: string[] = [];
    await runTurn({
      system: "test",
      messages: [],
      userText: "status",
      stateRoot: process.cwd(),
      choice: { mode: "pinned", id: "test-model" },
      apiKey: "test",
      emit: (event) => events.push(event.type),
      decide: async () => "deny",
      packs: [],
      completeFn: async () => {
        called += 1;
        return { content: "should not run", provider: "openrouter", model: "test-model" };
      },
      writeJournal: async () => undefined,
      writeTrace: async () => undefined,
    });
    expect(called).toBe(0);
    expect(events).toContain("error");
  });

  it("finishes on a fake model reply", async () => {
    const events: string[] = [];
    await runTurn({
      system: "test",
      messages: [],
      userText: "hello",
      stateRoot: process.cwd(),
      choice: { mode: "pinned", id: "test-model" },
      apiKey: "test",
      emit: (event) => events.push(event.type),
      decide: async () => "deny",
      packs: [gitPack(async () => ({ ok: true, summary: "clean" }))],
      completeFn: async () => ({
        content: "repo main clean",
        provider: "openrouter",
        model: "test-model",
      }),
      writeJournal: async () => undefined,
      writeTrace: async () => undefined,
    });
    expect(events).toContain("done");
  });

  it("forwards evalSession to the pack", async () => {
    const seen: Array<boolean | undefined> = [];
    let rounds = 0;
    await runTurn({
      system: "test",
      messages: [],
      userText: "status",
      stateRoot: process.cwd(),
      choice: { mode: "pinned", id: "test-model" },
      apiKey: "test",
      emit: () => undefined,
      decide: async () => "deny",
      packs: [
        gitPack(async (_call, ctx) => {
          seen.push(ctx.evalSession);
          return { ok: true, summary: "clean" };
        }),
      ],
      evalSession: true,
      completeFn: async () => {
        rounds += 1;
        if (rounds === 1) {
          return {
            content: "",
            tool_calls: [
              {
                id: "call_1",
                type: "function",
                function: { name: "git_read", arguments: "{}" },
              },
            ],
            provider: "openrouter",
            model: "test-model",
          };
        }
        return { content: "repo main clean", provider: "openrouter", model: "test-model" };
      },
      writeJournal: async () => undefined,
      writeTrace: async () => undefined,
    });
    expect(seen).toEqual([true]);
  });

  it("writes a metadata-only production trace and a debug span tree", async () => {
    const traces: TraceRecord[] = [];
    const spans: SpanRecord[] = [];
    let rounds = 0;
    await runTurn({
      system: "test-system",
      messages: [],
      userText: "status please",
      stateRoot: process.cwd(),
      choice: { mode: "pinned", id: "test-model" },
      apiKey: "test",
      emit: () => undefined,
      decide: async () => "deny",
      packs: [gitPack(async () => ({ ok: true, summary: "clean" }))],
      completeFn: async () => {
        rounds += 1;
        if (rounds === 1) {
          return {
            content: "",
            tool_calls: [
              {
                id: "call_1",
                type: "function",
                function: { name: "git_read", arguments: "{}" },
              },
            ],
            provider: "openrouter",
            model: "test-model",
          };
        }
        return { content: "repo main clean", provider: "openrouter", model: "test-model" };
      },
      writeJournal: async () => undefined,
      writeTrace: async (record) => {
        traces.push(record);
      },
      writeSpan: async (record) => {
        spans.push(record);
      },
    });
    expect(traces.some((trace) => "debug" in trace)).toBe(false);
    expect(JSON.stringify(traces)).not.toContain("status please");
    expect(spans.some((span) => span.kind === "turn")).toBe(true);
    expect(spans.some((span) => span.kind === "model")).toBe(true);
    expect(spans.some((span) => span.kind === "tool")).toBe(true);
    const turn = spans.find((span) => span.kind === "turn");
    expect(turn?.debug?.input).toContain("status please");
    const tool = spans.find((span) => span.kind === "tool");
    expect(tool?.parentSpanId).toBe(turn?.spanId);
  });
});
