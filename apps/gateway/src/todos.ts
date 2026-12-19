import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseTodoList, type TodoItem } from "@verse/agent-core";

export type TodoState = Record<string, TodoItem[]>;

export async function readTodos(stateRoot: string): Promise<TodoState> {
  try {
    const text = await readFile(path.join(stateRoot, "todos.json"), "utf8");
    return parseTodoState(JSON.parse(text) as unknown);
  } catch {
    return {};
  }
}

export function parseTodoState(value: unknown): TodoState {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: TodoState = {};
  for (const [agentId, items] of Object.entries(value as Record<string, unknown>)) {
    if (!agentId.trim()) continue;
    out[agentId] = parseTodoList(items);
  }
  return out;
}

export async function writeTodos(stateRoot: string, state: TodoState): Promise<void> {
  await mkdir(stateRoot, { recursive: true });
  await writeFile(
    path.join(stateRoot, "todos.json"),
    `${JSON.stringify(state, null, 2)}\n`,
    "utf8",
  );
}
