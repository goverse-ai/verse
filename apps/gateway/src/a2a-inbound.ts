import { randomUUID } from "node:crypto";
import { textFromParts, verseAgentCard } from "@verse/tools";

export type A2aInboundTask = {
  id: string;
  contextId: string;
  state: string;
  text: string;
};

export type A2aInboundHost = {
  baseUrl: (hostHeader: string | undefined) => string;
  runJob: (text: string) => Promise<{ ok: boolean; text: string }>;
};

const tasks = new Map<string, A2aInboundTask>();

export function inboundCard(hostHeader: string | undefined, host: A2aInboundHost): unknown {
  return verseAgentCard(host.baseUrl(hostHeader));
}

export async function handleA2aRpc(
  body: unknown,
  host: A2aInboundHost,
): Promise<{ status: number; payload: unknown }> {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return rpcError(null, -32600, "Invalid Request");
  }
  const record = body as { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown };
  const id = record.id ?? null;
  if (record.jsonrpc !== "2.0" || typeof record.method !== "string") {
    return rpcError(id, -32600, "Invalid Request");
  }
  try {
    if (record.method === "SendMessage") {
      const text = messageText(record.params);
      if (!text) return rpcError(id, -32602, "message text is required");
      const task = await startTask(text, host);
      return { status: 200, payload: { jsonrpc: "2.0", id, result: { task: taskBody(task) } } };
    }
    if (record.method === "GetTask") {
      const taskId = taskIdOf(record.params);
      const task = taskId ? tasks.get(taskId) : undefined;
      if (!task) return rpcError(id, -32001, "Task not found");
      return { status: 200, payload: { jsonrpc: "2.0", id, result: taskBody(task) } };
    }
    if (record.method === "CancelTask") {
      const taskId = taskIdOf(record.params);
      const task = taskId ? tasks.get(taskId) : undefined;
      if (!task) return rpcError(id, -32001, "Task not found");
      task.state = "TASK_STATE_CANCELED";
      return { status: 200, payload: { jsonrpc: "2.0", id, result: taskBody(task) } };
    }
    return rpcError(id, -32601, "Method not found");
  } catch (error) {
    return rpcError(id, -32603, error instanceof Error ? error.message : "Internal error");
  }
}

async function startTask(text: string, host: A2aInboundHost): Promise<A2aInboundTask> {
  const task: A2aInboundTask = {
    id: randomUUID(),
    contextId: randomUUID(),
    state: "TASK_STATE_WORKING",
    text: "",
  };
  tasks.set(task.id, task);
  const result = await host.runJob(text);
  task.state = result.ok ? "TASK_STATE_COMPLETED" : "TASK_STATE_FAILED";
  task.text = result.text;
  return task;
}

function taskBody(task: A2aInboundTask) {
  return {
    id: task.id,
    contextId: task.contextId,
    status: {
      state: task.state,
      message: {
        messageId: randomUUID(),
        role: "ROLE_AGENT",
        parts: [{ text: task.text }],
      },
    },
    artifacts: task.text
      ? [{ artifactId: randomUUID(), name: "reply", parts: [{ text: task.text }] }]
      : [],
  };
}

function messageText(params: unknown): string {
  if (!params || typeof params !== "object" || Array.isArray(params)) return "";
  const message = (params as { message?: unknown }).message;
  return textFromParts(message).trim();
}

function taskIdOf(params: unknown): string {
  if (!params || typeof params !== "object" || Array.isArray(params)) return "";
  const record = params as { id?: unknown; taskId?: unknown };
  if (typeof record.id === "string") return record.id;
  if (typeof record.taskId === "string") return record.taskId;
  return "";
}

function rpcError(id: unknown, code: number, message: string) {
  return {
    status: 200,
    payload: { jsonrpc: "2.0", id, error: { code, message } },
  };
}
