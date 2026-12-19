import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openStore } from "./store.js";

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("SessionStore observe records", () => {
  it("keeps traces, spans, and logs in the memory store", async () => {
    const store = await openStore("memory", "unused");
    await store.appendTrace({
      turnId: "ses_turn1",
      kind: "model",
      startedAt: "2026-01-01T00:00:00.000Z",
      durationMs: 12,
      status: "ok",
    });
    await store.appendSpan({
      spanId: "spn_1",
      turnId: "ses_turn1",
      kind: "turn",
      name: "turn",
      startedAt: "2026-01-01T00:00:00.000Z",
      durationMs: 12,
      status: "ok",
    });
    await store.appendLog({
      ts: "2026-01-01T00:00:00.000Z",
      level: "info",
      component: "turn",
      msg: "done",
      turnId: "ses_turn1",
    });
    expect(await store.listTraces("ses_turn1")).toHaveLength(1);
    expect(await store.listSpans()).toHaveLength(1);
    expect(await store.listLogs("ses_turn1")).toHaveLength(1);
    const metrics = await store.metrics({ busy: false, sockets: 1 });
    expect(metrics.turns).toBe(1);
    expect(metrics.sockets).toBe(1);
    await store.close();
  });

  it("reads sqlite traces and spans after write", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "verse-store-"));
    roots.push(root);
    const store = await openStore("sqlite", root);
    await store.appendTrace({
      turnId: "ses_turn2",
      kind: "tool",
      toolName: "git_read",
      startedAt: "2026-01-01T00:00:00.000Z",
      durationMs: 4,
      status: "ok",
    });
    await store.appendSpan({
      spanId: "spn_2",
      turnId: "ses_turn2",
      kind: "tool",
      name: "git_read",
      startedAt: "2026-01-01T00:00:00.000Z",
      durationMs: 4,
      status: "ok",
      debug: { input: "{}", output: '{"ok":true}' },
    });
    expect(await store.writable()).toBe(true);
    expect((await store.listTraces("ses_turn2"))[0]?.toolName).toBe("git_read");
    expect((await store.listSpans("ses_turn2"))[0]?.debug?.output).toContain("ok");
    await store.close();
  });

  it("keeps a log agent id in sqlite", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "verse-store-"));
    roots.push(root);
    const store = await openStore("sqlite", root);
    await store.appendLog({
      ts: "2026-01-01T00:00:00.000Z",
      level: "info",
      component: "gateway",
      msg: "request",
      agentId: "notes",
    });
    expect((await store.listLogs())[0]?.agentId).toBe("notes");
    await store.close();
  });
});
