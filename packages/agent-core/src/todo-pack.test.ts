import { describe, expect, it } from "vitest";
import { type TodoItem, todoPack } from "./todo-pack.js";

function memoryHost(start: Record<string, TodoItem[]> = {}) {
  const store = { ...start };
  return {
    store,
    host: {
      agentId: () => "verse",
      list: async (agentId: string) => store[agentId] ?? [],
      save: async (agentId: string, items: TodoItem[]) => {
        store[agentId] = items;
      },
    },
  };
}

async function run(
  pack: ReturnType<typeof todoPack>,
  input: unknown,
): Promise<{ ok: boolean; summary: string; items?: TodoItem[]; detail?: string }> {
  const parsed = pack.parseCall("todo", input);
  expect(parsed.ok).toBe(true);
  if (!parsed.ok) throw new Error(parsed.error);
  return (await pack.runCall(parsed.call, {
    stateRoot: process.cwd(),
    personApproved: false,
  })) as { ok: boolean; summary: string; items?: TodoItem[]; detail?: string };
}

describe("todoPack", () => {
  it("writes and lists only the active agent's items", async () => {
    const memory = memoryHost({
      git: [{ id: "g1", text: "commit", status: "pending" }],
    });
    const pack = todoPack(memory.host);
    const written = await run(pack, {
      operation: "write",
      items: [{ text: "Read the ask", status: "in_progress" }],
    });
    expect(written.summary).toBe("written");
    expect(written.items).toEqual([{ id: "t1", text: "Read the ask", status: "in_progress" }]);
    const listed = await run(pack, { operation: "list" });
    expect(listed.items).toEqual([{ id: "t1", text: "Read the ask", status: "in_progress" }]);
    expect(memory.store.git).toEqual([{ id: "g1", text: "commit", status: "pending" }]);
  });

  it("refuses a second in_progress item", async () => {
    const pack = todoPack(memoryHost().host);
    const body = await run(pack, {
      operation: "write",
      items: [
        { id: "a", text: "one", status: "in_progress" },
        { id: "b", text: "two", status: "in_progress" },
      ],
    });
    expect(body.summary).toBe("rejected");
    expect(body.detail).toMatch(/in_progress/);
  });

  it("updates one item and refuses a second in_progress", async () => {
    const pack = todoPack(memoryHost().host);
    await run(pack, {
      operation: "write",
      items: [
        { id: "a", text: "one", status: "in_progress" },
        { id: "b", text: "two", status: "pending" },
      ],
    });
    const refused = await run(pack, { operation: "update", id: "b", status: "in_progress" });
    expect(refused.summary).toBe("rejected");
    const done = await run(pack, { operation: "update", id: "a", status: "done" });
    expect(done.summary).toBe("updated");
    const next = await run(pack, { operation: "update", id: "b", status: "in_progress" });
    expect(next.items).toEqual([
      { id: "a", text: "one", status: "done" },
      { id: "b", text: "two", status: "in_progress" },
    ]);
  });
});
