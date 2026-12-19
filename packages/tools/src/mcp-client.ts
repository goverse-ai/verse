import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import type { ConnectorRecord } from "./connectors.js";

export type McpTool = {
  name: string;
  description: string;
  readOnly: boolean;
};

type JsonRpc = {
  jsonrpc?: string;
  id?: number;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { message?: string };
};

const PROTOCOL = "2025-03-26";
const TIMEOUT_MS = 15_000;

export async function listConnectorTools(connector: ConnectorRecord): Promise<McpTool[]> {
  const session = await openSession(connector);
  try {
    const result = (await session.request("tools/list", {})) as { tools?: unknown };
    return readTools(result.tools);
  } finally {
    await session.close();
  }
}

export async function callConnectorTool(
  connector: ConnectorRecord,
  name: string,
  args: unknown,
): Promise<unknown> {
  const session = await openSession(connector);
  try {
    return await session.request("tools/call", { name, arguments: args ?? {} });
  } finally {
    await session.close();
  }
}

async function openSession(connector: ConnectorRecord): Promise<{
  request: (method: string, params: unknown) => Promise<unknown>;
  close: () => Promise<void>;
}> {
  if (connector.transport === "http") return openHttp(connector);
  return openStdio(connector);
}

async function openHttp(connector: ConnectorRecord) {
  const url = connector.url ?? "";
  let nextId = 1;
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
  };
  for (const [header, envName] of Object.entries(connector.headerEnv)) {
    const value = process.env[envName];
    if (value) headers[header] = value;
  }
  const request = async (method: string, params: unknown) => {
    const id = nextId;
    nextId += 1;
    const response = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const payload = (await readHttpBody(response)) as JsonRpc;
    if (payload.error) throw new Error(payload.error.message ?? "MCP request failed");
    return payload.result;
  };
  await request("initialize", {
    protocolVersion: PROTOCOL,
    capabilities: {},
    clientInfo: { name: "verse", version: "0.1.0" },
  });
  await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(() => undefined);
  return { request, close: async () => undefined };
}

async function openStdio(connector: ConnectorRecord) {
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, PATHEXT: process.env.PATHEXT };
  for (const name of connector.env) {
    if (process.env[name]) env[name] = process.env[name];
  }
  const child = spawn(connector.command ?? "", connector.args, {
    cwd: connector.root,
    env,
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });
  const pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  let nextId = 1;
  let buffer = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    buffer += chunk;
    let index = buffer.indexOf("\n");
    while (index !== -1) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (line) onLine(line, pending);
      index = buffer.indexOf("\n");
    }
  });
  const fail = (error: Error) => {
    for (const waiter of pending.values()) waiter.reject(error);
    pending.clear();
  };
  child.on("error", (error) => fail(error));
  child.on("exit", () => fail(new Error("MCP process exited")));
  const request = (method: string, params: unknown) => {
    const id = nextId;
    nextId += 1;
    const payload = `${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`;
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error("MCP request timed out"));
      }, TIMEOUT_MS);
      pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      child.stdin.write(payload);
    });
  };
  await request("initialize", {
    protocolVersion: PROTOCOL,
    capabilities: {},
    clientInfo: { name: "verse", version: "0.1.0" },
  });
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
  return {
    request,
    close: async () => {
      child.stdin.end();
      kill(child);
    },
  };
}

function onLine(
  line: string,
  pending: Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>,
): void {
  let payload: JsonRpc;
  try {
    payload = JSON.parse(line) as JsonRpc;
  } catch {
    return;
  }
  if (typeof payload.id !== "number") return;
  const waiter = pending.get(payload.id);
  if (!waiter) return;
  pending.delete(payload.id);
  if (payload.error) waiter.reject(new Error(payload.error.message ?? "MCP request failed"));
  else waiter.resolve(payload.result);
}

function readTools(value: unknown): McpTool[] {
  if (!Array.isArray(value)) return [];
  const tools: McpTool[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const record = item as {
      name?: unknown;
      description?: unknown;
      annotations?: { readOnlyHint?: unknown };
    };
    if (typeof record.name !== "string" || record.name.trim() === "") continue;
    tools.push({
      name: record.name.trim(),
      description: typeof record.description === "string" ? record.description : record.name,
      readOnly: record.annotations?.readOnlyHint === true,
    });
  }
  return tools;
}

async function readHttpBody(response: Response): Promise<unknown> {
  const text = await response.text();
  const trimmed = text.trim();
  if (trimmed.startsWith("{")) return JSON.parse(trimmed) as unknown;
  const data = trimmed
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .join("");
  if (!data) throw new Error(`MCP HTTP ${response.status}`);
  return JSON.parse(data) as unknown;
}

function kill(child: ChildProcessWithoutNullStreams): void {
  if (!child.killed) child.kill();
}
