import { type A2aCard, fetchAgentCard, parseAgentCard } from "./a2a-card.js";
import { type RemoteAgentRecord, remoteHeaders } from "./remote-agents.js";

const TIMEOUT_MS = 60_000;

export type A2aTask = {
  id: string;
  contextId: string;
  state: string;
  text: string;
  raw: unknown;
};

type JsonRpc = {
  jsonrpc?: string;
  id?: number | string;
  result?: unknown;
  error?: { message?: string };
};

export async function sendRemoteMessage(
  agent: RemoteAgentRecord,
  text: string,
  ids: { taskId?: string; contextId?: string } = {},
): Promise<A2aTask> {
  const card = await cardFor(agent);
  const result = await rpc(card.url, agent, "SendMessage", {
    message: userMessage(text, ids),
  });
  return readSendResult(result);
}

export async function getRemoteTask(agent: RemoteAgentRecord, taskId: string): Promise<A2aTask> {
  const card = await cardFor(agent);
  const result = await rpc(card.url, agent, "GetTask", { id: taskId });
  return readTask(result);
}

export async function cancelRemoteTask(agent: RemoteAgentRecord, taskId: string): Promise<A2aTask> {
  const card = await cardFor(agent);
  const result = await rpc(card.url, agent, "CancelTask", { id: taskId });
  return readTask(result);
}

export async function cardFor(agent: RemoteAgentRecord): Promise<A2aCard> {
  if (agent.card?.url) return agent.card;
  return fetchAgentCard(agent.cardUrl, remoteHeaders(agent));
}

export function textFromParts(value: unknown): string {
  if (!value || typeof value !== "object") return "";
  const record = value as { parts?: unknown; text?: unknown };
  if (typeof record.text === "string") return record.text;
  if (!Array.isArray(record.parts)) return "";
  return record.parts
    .map((part) => {
      if (!part || typeof part !== "object") return "";
      const row = part as { text?: unknown };
      return typeof row.text === "string" ? row.text : "";
    })
    .filter(Boolean)
    .join("\n");
}

async function rpc(
  url: string,
  agent: RemoteAgentRecord,
  method: string,
  params: unknown,
): Promise<unknown> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      ...remoteHeaders(agent),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const payload = (await response.json()) as JsonRpc;
  if (payload.error) throw new Error(payload.error.message ?? "A2A request failed");
  return payload.result;
}

function userMessage(text: string, ids: { taskId?: string; contextId?: string }) {
  return {
    messageId: crypto.randomUUID(),
    role: "ROLE_USER",
    parts: [{ text }],
    ...(ids.contextId ? { contextId: ids.contextId } : {}),
    ...(ids.taskId ? { taskId: ids.taskId } : {}),
  };
}

function readSendResult(value: unknown): A2aTask {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("A2A send returned no result");
  }
  const record = value as { task?: unknown; message?: unknown };
  if (record.task) return readTask(record.task);
  if (record.message) {
    return {
      id: "",
      contextId: contextOf(record.message),
      state: "TASK_STATE_COMPLETED",
      text: textFromParts(record.message),
      raw: value,
    };
  }
  return readTask(value);
}

function readTask(value: unknown): A2aTask {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("A2A task is missing");
  }
  const record = value as {
    id?: unknown;
    contextId?: unknown;
    status?: { state?: unknown; message?: unknown };
    artifacts?: unknown;
    history?: unknown;
  };
  const artifactText = Array.isArray(record.artifacts)
    ? record.artifacts
        .map((item) => textFromParts(item))
        .filter(Boolean)
        .join("\n")
    : "";
  const historyText = Array.isArray(record.history)
    ? record.history
        .filter(
          (item) =>
            item && typeof item === "object" && (item as { role?: unknown }).role === "ROLE_AGENT",
        )
        .map((item) => textFromParts(item))
        .filter(Boolean)
        .join("\n")
    : "";
  const statusText = textFromParts(record.status?.message);
  return {
    id: typeof record.id === "string" ? record.id : "",
    contextId: typeof record.contextId === "string" ? record.contextId : "",
    state: typeof record.status?.state === "string" ? record.status.state : "",
    text: artifactText || statusText || historyText,
    raw: value,
  };
}

function contextOf(value: unknown): string {
  if (!value || typeof value !== "object") return "";
  const contextId = (value as { contextId?: unknown }).contextId;
  return typeof contextId === "string" ? contextId : "";
}

export { parseAgentCard };
