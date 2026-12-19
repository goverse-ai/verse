import { rejected } from "@verse/security";
import type { HostContext, LooseCall, ToolPack } from "@verse/shared";

export const TODO_STATUSES = ["pending", "in_progress", "done", "cancelled"] as const;
export type TodoStatus = (typeof TODO_STATUSES)[number];

export type TodoItem = {
  id: string;
  text: string;
  status: TodoStatus;
};

export type TodoHost = {
  agentId: () => string;
  list: (agentId: string) => Promise<TodoItem[]>;
  save: (agentId: string, items: TodoItem[]) => Promise<void>;
};

const OPERATIONS = ["list", "write", "update"] as const;
const MAX_ITEMS = 20;
const MAX_TEXT = 200;

export function todoPack(host: TodoHost): ToolPack {
  return {
    slug: "todo",
    contractVersion: 1,
    tools: [
      {
        type: "function",
        function: {
          name: "todo",
          description:
            "Read or write this agent's todo list. operation is list, write, or update. Keep exactly one item in_progress. Todos are this agent's own notes.",
          parameters: {
            type: "object",
            properties: {
              operation: { type: "string", enum: [...OPERATIONS] },
              items: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    id: { type: "string" },
                    text: { type: "string" },
                    status: { type: "string", enum: [...TODO_STATUSES] },
                  },
                },
              },
              id: { type: "string" },
              text: { type: "string" },
              status: { type: "string", enum: [...TODO_STATUSES] },
            },
            required: ["operation"],
          },
        },
      },
    ],
    read: () => ({ specialist: "todo", contractVersion: 1 }),
    needsStrongModel: () => false,
    parseCall: (_name, raw) => {
      const parsed = parseTodo(raw);
      if (!parsed.ok) return parsed;
      return { ok: true, call: { name: "todo", input: parsed.call }, repos: [] };
    },
    runCall: (call, ctx) => runTodo(call, ctx, host),
  };
}

type TodoCall =
  | { operation: "list" }
  | { operation: "write"; items: TodoItem[] }
  | { operation: "update"; id: string; text?: string; status?: TodoStatus };

function parseTodo(raw: unknown): { ok: true; call: TodoCall } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Tool arguments must be an object." };
  }
  const input = raw as Record<string, unknown>;
  if (input.operation === "list") return { ok: true, call: { operation: "list" } };
  if (input.operation === "write") {
    const items = parseItems(input.items, true);
    if (!items.ok) return items;
    return { ok: true, call: { operation: "write", items: items.items } };
  }
  if (input.operation === "update") {
    if (typeof input.id !== "string" || input.id.trim() === "") {
      return { ok: false, error: "todo update needs an id." };
    }
    const text = optionalText(input.text);
    if (text === null) return { ok: false, error: "todo text is not valid." };
    const status = optionalStatus(input.status);
    if (status === null) return { ok: false, error: "todo status is not valid." };
    if (text === undefined && status === undefined) {
      return { ok: false, error: "todo update needs text or status." };
    }
    return { ok: true, call: { operation: "update", id: input.id.trim(), text, status } };
  }
  return { ok: false, error: "todo operation is not valid." };
}

function parseItems(
  value: unknown,
  assignIds: boolean,
): { ok: true; items: TodoItem[] } | { ok: false; error: string } {
  if (!Array.isArray(value)) return { ok: false, error: "todo write needs items." };
  if (value.length > MAX_ITEMS) return { ok: false, error: "todo list is too long." };
  const items: TodoItem[] = [];
  const seen = new Set<string>();
  for (const [index, entry] of value.entries()) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return { ok: false, error: "todo item is not valid." };
    }
    const record = entry as Record<string, unknown>;
    const text = optionalText(record.text);
    if (!text) return { ok: false, error: "todo text is not valid." };
    const status = optionalStatus(record.status) ?? "pending";
    if (status === null) return { ok: false, error: "todo status is not valid." };
    const id =
      typeof record.id === "string" && record.id.trim() !== ""
        ? record.id.trim()
        : assignIds
          ? `t${index + 1}`
          : "";
    if (!id) return { ok: false, error: "todo id is not valid." };
    if (seen.has(id)) return { ok: false, error: "todo id is repeated." };
    seen.add(id);
    items.push({ id, text, status });
  }
  return { ok: true, items };
}

function secondInProgress(items: TodoItem[]): boolean {
  return items.filter((item) => item.status === "in_progress").length > 1;
}

function optionalText(value: unknown): string | undefined | null {
  if (value === undefined) return undefined;
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text || text.length > MAX_TEXT) return null;
  return text;
}

function optionalStatus(value: unknown): TodoStatus | undefined | null {
  if (value === undefined) return undefined;
  if (typeof value !== "string") return null;
  return TODO_STATUSES.includes(value as TodoStatus) ? (value as TodoStatus) : null;
}

async function runTodo(call: LooseCall, _ctx: HostContext, host: TodoHost): Promise<unknown> {
  const parsed = parseTodo(call.input);
  if (!parsed.ok) return rejected(parsed.error);
  const agentId = host.agentId().trim();
  if (!agentId) return rejected("todo needs an active agent.");
  const current = await host.list(agentId);
  if (parsed.call.operation === "list") {
    return { ok: true, summary: "listed", items: current };
  }
  if (parsed.call.operation === "write") {
    if (secondInProgress(parsed.call.items)) {
      return rejected("only one todo may be in_progress.");
    }
    await host.save(agentId, parsed.call.items);
    return { ok: true, summary: "written", items: parsed.call.items };
  }
  const update = parsed.call;
  const next = current.map((item) =>
    item.id === update.id
      ? {
          ...item,
          text: update.text ?? item.text,
          status: update.status ?? item.status,
        }
      : item,
  );
  if (!next.some((item) => item.id === update.id)) {
    return rejected("todo id was not found.");
  }
  const checked = parseItems(next, false);
  if (!checked.ok) return rejected(checked.error);
  if (secondInProgress(checked.items)) {
    return rejected("only one todo may be in_progress.");
  }
  await host.save(agentId, checked.items);
  return { ok: true, summary: "updated", items: checked.items };
}

export function parseTodoList(value: unknown): TodoItem[] {
  const parsed = parseItems(value, false);
  return parsed.ok ? parsed.items : [];
}
