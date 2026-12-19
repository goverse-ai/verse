import { appendFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ChatMessage, JournalRecord, LogRecord, SpanRecord, TraceRecord } from "@verse/shared";

export type { JournalRecord, LogRecord, SpanRecord, TraceRecord };

export type SessionRecord = {
  agentId: string;
  sessionId: string;
  channelId: string;
  messages: ChatMessage[];
  updatedAt: string;
};

export const TRACE_CAP = 5000;
export const SPAN_CAP = 2000;
export const LOG_CAP = 2000;
export const JOURNAL_CAP = 2000;

export async function appendTraceFiles(stateRoot: string, record: TraceRecord): Promise<void> {
  await appendJsonl(stateRoot, "trace.jsonl", record, TRACE_CAP);
}

export async function appendSpanFiles(stateRoot: string, record: SpanRecord): Promise<void> {
  await appendJsonl(stateRoot, "span.jsonl", record, SPAN_CAP);
}

export async function appendLogFiles(stateRoot: string, record: LogRecord): Promise<void> {
  await appendJsonl(stateRoot, "log.jsonl", record, LOG_CAP);
}

export async function readTraceFiles(stateRoot: string, turnId?: string): Promise<TraceRecord[]> {
  return filterTurn(await readJsonl<TraceRecord>(stateRoot, "trace.jsonl"), turnId);
}

export async function readSpanFiles(stateRoot: string, turnId?: string): Promise<SpanRecord[]> {
  return filterTurn(await readJsonl<SpanRecord>(stateRoot, "span.jsonl"), turnId);
}

export async function readLogFiles(stateRoot: string, turnId?: string): Promise<LogRecord[]> {
  const rows = await readJsonl<LogRecord>(stateRoot, "log.jsonl");
  if (!turnId) return rows;
  return rows.filter((row) => row.turnId === turnId);
}

export async function readJournalFiles(stateRoot: string): Promise<JournalRecord[]> {
  const rows = await readJsonl<JournalRecord & { at?: string }>(stateRoot, "journal.jsonl");
  return rows.map((row) => ({
    sessionId: row.sessionId,
    conversationId: row.conversationId,
    agentId: row.agentId,
    channelId: row.channelId,
    userMessage: row.userMessage,
    result: row.result,
    toolNames: Array.isArray(row.toolNames) ? row.toolNames : [],
    status: row.status === "failed" ? "failed" : "completed",
  }));
}

export async function appendJournalFiles(stateRoot: string, record: JournalRecord): Promise<void> {
  const memoryDir = path.join(stateRoot, "memory");
  await mkdir(memoryDir, { recursive: true });
  const line = JSON.stringify({
    at: new Date().toISOString(),
    sessionId: record.sessionId,
    conversationId: record.conversationId ?? record.sessionId,
    agentId: record.agentId ?? "git",
    channelId: record.channelId ?? "desktop",
    status: record.status,
    userMessage: record.userMessage,
    result: record.result,
    toolNames: record.toolNames,
  });
  await appendFile(path.join(memoryDir, "journal.jsonl"), `${line}\n`, "utf8");
  await capJsonl(path.join(memoryDir, "journal.jsonl"), JOURNAL_CAP);

  if (record.toolNames.length === 0) return;
  const sessionDir = path.join(stateRoot, "sessions", record.sessionId);
  await mkdir(sessionDir, { recursive: true });
  const events = record.toolNames.map((name) => JSON.stringify({ toolName: name })).join("\n");
  await writeFile(path.join(sessionDir, "events.ndjson"), `${events}\n`, "utf8");
}

export async function loadJsonSession(
  stateRoot: string,
  sessionId: string,
): Promise<SessionRecord | null> {
  if (!isSessionId(sessionId)) return null;
  try {
    const text = await readFile(sessionFile(stateRoot, sessionId), "utf8");
    return parseSession(JSON.parse(text) as unknown);
  } catch {
    return null;
  }
}

export async function saveJsonSession(stateRoot: string, session: SessionRecord): Promise<void> {
  if (!isSessionId(session.sessionId)) {
    throw new Error("session id is not valid");
  }
  const dir = path.join(stateRoot, "conversations");
  await mkdir(dir, { recursive: true });
  const record: SessionRecord = {
    ...session,
    updatedAt: new Date().toISOString(),
  };
  await writeFile(
    sessionFile(stateRoot, session.sessionId),
    `${JSON.stringify(record, null, 2)}\n`,
    "utf8",
  );
  await writeFile(
    path.join(dir, "active.json"),
    `${JSON.stringify({ sessionId: session.sessionId, agentId: session.agentId, channelId: session.channelId }, null, 2)}\n`,
    "utf8",
  );
}

export async function loadActiveJsonSession(stateRoot: string): Promise<SessionRecord | null> {
  try {
    const text = await readFile(path.join(stateRoot, "conversations", "active.json"), "utf8");
    const value = JSON.parse(text) as { sessionId?: unknown };
    if (typeof value.sessionId !== "string") return null;
    return loadJsonSession(stateRoot, value.sessionId);
  } catch {
    return null;
  }
}

export async function listJsonSessions(stateRoot: string): Promise<SessionRecord[]> {
  let names: string[] = [];
  try {
    names = await readdir(path.join(stateRoot, "conversations"));
  } catch {
    return [];
  }
  const sessions: SessionRecord[] = [];
  for (const name of names) {
    if (!name.endsWith(".json") || name === "active.json") continue;
    const session = await loadJsonSession(stateRoot, name.slice(0, -5));
    if (session) sessions.push(session);
  }
  return sessions;
}

export function isSessionId(value: string): boolean {
  return /^ses_[A-Za-z0-9]+$/.test(value);
}

export function parseSession(value: unknown): SessionRecord | null {
  if (!value || typeof value !== "object") return null;
  const record = value as {
    agentId?: unknown;
    sessionId?: unknown;
    channelId?: unknown;
    messages?: unknown;
    updatedAt?: unknown;
  };
  if (typeof record.agentId !== "string" || typeof record.sessionId !== "string") return null;
  if (typeof record.channelId !== "string" || !Array.isArray(record.messages)) return null;
  if (!isSessionId(record.sessionId)) return null;
  return {
    agentId: record.agentId,
    sessionId: record.sessionId,
    channelId: record.channelId,
    messages: record.messages.filter(isChatMessage),
    updatedAt: typeof record.updatedAt === "string" ? record.updatedAt : new Date().toISOString(),
  };
}

function sessionFile(stateRoot: string, sessionId: string): string {
  return path.join(stateRoot, "conversations", `${sessionId}.json`);
}

async function appendJsonl(
  stateRoot: string,
  name: string,
  record: unknown,
  cap: number,
): Promise<void> {
  const memoryDir = path.join(stateRoot, "memory");
  await mkdir(memoryDir, { recursive: true });
  const file = path.join(memoryDir, name);
  await appendFile(file, `${JSON.stringify(record)}\n`, "utf8");
  await capJsonl(file, cap);
}

async function capJsonl(file: string, cap: number): Promise<void> {
  let text = "";
  try {
    text = await readFile(file, "utf8");
  } catch {
    return;
  }
  const lines = text.split(/\n/).filter((line) => line.trim().length > 0);
  if (lines.length <= cap) return;
  await writeFile(file, `${lines.slice(-cap).join("\n")}\n`, "utf8");
}

async function readJsonl<T>(stateRoot: string, name: string): Promise<T[]> {
  try {
    const text = await readFile(path.join(stateRoot, "memory", name), "utf8");
    const rows: T[] = [];
    for (const line of text.split(/\n/)) {
      if (!line.trim()) continue;
      try {
        rows.push(JSON.parse(line) as T);
      } catch {
        // Skip a broken line. The rest of the file still stands.
      }
    }
    return rows;
  } catch {
    return [];
  }
}

function filterTurn<T extends { turnId: string }>(rows: T[], turnId?: string): T[] {
  if (!turnId) return rows;
  return rows.filter((row) => row.turnId === turnId);
}

function isChatMessage(value: unknown): value is ChatMessage {
  if (!value || typeof value !== "object") return false;
  const message = value as { role?: unknown; content?: unknown };
  if (message.role === "user") return typeof message.content === "string";
  if (message.role === "assistant") {
    return message.content === null || typeof message.content === "string";
  }
  if (message.role === "tool") {
    const tool = value as { tool_call_id?: unknown; content?: unknown };
    return typeof tool.tool_call_id === "string" && typeof tool.content === "string";
  }
  return false;
}
