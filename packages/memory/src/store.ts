import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { snapshotMetrics } from "@verse/observe";
import type {
  JournalRecord,
  LogRecord,
  MetricSnapshot,
  SpanRecord,
  TraceRecord,
} from "@verse/shared";
import {
  appendJournalFiles,
  appendLogFiles,
  appendSpanFiles,
  appendTraceFiles,
  JOURNAL_CAP,
  LOG_CAP,
  listJsonSessions,
  loadActiveJsonSession,
  parseSession,
  readJournalFiles,
  readLogFiles,
  readSpanFiles,
  readTraceFiles,
  type SessionRecord,
  SPAN_CAP,
  TRACE_CAP,
} from "./json.js";

export type StoreKind = "sqlite" | "memory";

export type StoreOption = {
  kind: StoreKind | "postgres";
  label: string;
  detail: string;
  available: boolean;
  recommended?: boolean;
};

export type StoreInfo = {
  kind: StoreKind | null;
  chosen: boolean;
  options: StoreOption[];
};

export type SessionStore = {
  kind: StoreKind;
  openSession: (input: { agentId: string; channelId: string }) => Promise<SessionRecord>;
  loadSession: (sessionId: string) => Promise<SessionRecord | null>;
  saveSession: (session: SessionRecord) => Promise<void>;
  appendJournal: (record: JournalRecord) => Promise<void>;
  appendTrace: (record: TraceRecord) => Promise<void>;
  appendSpan: (record: SpanRecord) => Promise<void>;
  appendLog: (record: LogRecord) => Promise<void>;
  listTraces: (turnId?: string) => Promise<TraceRecord[]>;
  listSpans: (turnId?: string) => Promise<SpanRecord[]>;
  listLogs: (turnId?: string) => Promise<LogRecord[]>;
  listJournal: () => Promise<JournalRecord[]>;
  metrics: (input?: { busy?: boolean; sockets?: number }) => Promise<MetricSnapshot>;
  writable: () => Promise<boolean>;
  close: () => Promise<void>;
};

export const STORE_OPTIONS: StoreOption[] = [
  {
    kind: "sqlite",
    label: "SQLite",
    detail: "Default. Sessions stay in a local file on this machine.",
    available: true,
    recommended: true,
  },
  {
    kind: "memory",
    label: "Memory",
    detail: "Traces and sessions stay only while the gateway is running.",
    available: true,
  },
  {
    kind: "postgres",
    label: "Postgres",
    detail: "Later. For a shared or self-hosted store.",
    available: false,
  },
];

export function conversationId(): string {
  return `ses_${randomBytes(8).toString("hex")}`;
}

export async function readStorePreference(stateRoot: string): Promise<StoreKind | null> {
  try {
    const text = await readFile(path.join(stateRoot, "store.json"), "utf8");
    const value = JSON.parse(text) as { kind?: unknown };
    if (value.kind === "sqlite" || value.kind === "memory") return value.kind;
    return null;
  } catch {
    return null;
  }
}

export async function writeStorePreference(stateRoot: string, kind: StoreKind): Promise<void> {
  await mkdir(stateRoot, { recursive: true });
  await writeFile(
    path.join(stateRoot, "store.json"),
    `${JSON.stringify({ kind }, null, 2)}\n`,
    "utf8",
  );
}

export async function openStore(kind: StoreKind, stateRoot: string): Promise<SessionStore> {
  if (kind === "memory") return openMemoryStore();
  return openSqliteStore(stateRoot);
}

function openMemoryStore(): SessionStore {
  const sessions = new Map<string, SessionRecord>();
  const traces: TraceRecord[] = [];
  const spans: SpanRecord[] = [];
  const logs: LogRecord[] = [];
  const journal: JournalRecord[] = [];
  let activeId: string | null = null;
  return {
    kind: "memory",
    async openSession(input) {
      const active = activeId ? (sessions.get(activeId) ?? null) : null;
      if (active && active.agentId === input.agentId && active.channelId === input.channelId) {
        return cloneSession(active);
      }
      const session = freshSession(input);
      sessions.set(session.sessionId, session);
      activeId = session.sessionId;
      return cloneSession(session);
    },
    async loadSession(sessionId) {
      const session = sessions.get(sessionId);
      return session ? cloneSession(session) : null;
    },
    async saveSession(session) {
      const record = { ...session, updatedAt: new Date().toISOString() };
      sessions.set(record.sessionId, cloneSession(record));
      activeId = record.sessionId;
    },
    async appendJournal(record) {
      journal.push(record);
      cap(journal, JOURNAL_CAP);
    },
    async appendTrace(record) {
      traces.push(record);
      cap(traces, TRACE_CAP);
    },
    async appendSpan(record) {
      spans.push(record);
      cap(spans, SPAN_CAP);
    },
    async appendLog(record) {
      logs.push(record);
      cap(logs, LOG_CAP);
    },
    async listTraces(turnId) {
      return filterTurn(traces, turnId);
    },
    async listSpans(turnId) {
      return filterTurn(spans, turnId);
    },
    async listLogs(turnId) {
      if (!turnId) return [...logs];
      return logs.filter((row) => row.turnId === turnId);
    },
    async listJournal() {
      return [...journal];
    },
    async metrics(input) {
      return snapshotMetrics({
        traces,
        spans,
        busy: input?.busy,
        sockets: input?.sockets,
        store: "memory",
      });
    },
    async writable() {
      return true;
    },
    async close() {
      sessions.clear();
      traces.length = 0;
      spans.length = 0;
      logs.length = 0;
      journal.length = 0;
      activeId = null;
    },
  };
}

async function openSqliteStore(stateRoot: string): Promise<SessionStore> {
  const { DatabaseSync } = await import("node:sqlite");
  await mkdir(stateRoot, { recursive: true });
  const db = new DatabaseSync(path.join(stateRoot, "verse.sqlite"));
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA busy_timeout = 5000");
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      session_id TEXT PRIMARY KEY,
      agent_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      messages TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS journal (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at TEXT NOT NULL,
      session_id TEXT NOT NULL,
      conversation_id TEXT,
      agent_id TEXT,
      channel_id TEXT,
      status TEXT NOT NULL,
      user_message TEXT NOT NULL,
      result TEXT NOT NULL,
      tool_names TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS traces (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      turn_id TEXT NOT NULL,
      agent_id TEXT,
      session_id TEXT,
      kind TEXT NOT NULL,
      provider TEXT,
      model TEXT,
      tool_name TEXT,
      started_at TEXT NOT NULL,
      duration_ms INTEGER NOT NULL,
      status TEXT NOT NULL,
      usage TEXT
    );
    CREATE TABLE IF NOT EXISTS spans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      span_id TEXT NOT NULL,
      parent_span_id TEXT,
      turn_id TEXT NOT NULL,
      conversation_id TEXT,
      agent_id TEXT,
      kind TEXT NOT NULL,
      name TEXT NOT NULL,
      started_at TEXT NOT NULL,
      duration_ms INTEGER NOT NULL,
      status TEXT NOT NULL,
      provider TEXT,
      model TEXT,
      tool_name TEXT,
      usage TEXT,
      debug TEXT
    );
    CREATE TABLE IF NOT EXISTS logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts TEXT NOT NULL,
      level TEXT NOT NULL,
      component TEXT NOT NULL,
      msg TEXT NOT NULL,
      conversation_id TEXT,
      turn_id TEXT,
      span_id TEXT,
      agent_id TEXT,
      fields TEXT
    );
  `);
  ensureColumn(db, "logs", "agent_id", "TEXT");
  await importJsonSessions(db, stateRoot);

  const listTraces = async (turnId?: string): Promise<TraceRecord[]> => {
    const rows = turnId
      ? (db
          .prepare("SELECT * FROM traces WHERE turn_id = ? ORDER BY id ASC")
          .all(turnId) as TraceRow[])
      : (db.prepare("SELECT * FROM traces ORDER BY id ASC").all() as TraceRow[]);
    if (rows.length > 0) return rows.map(traceFromRow);
    return readTraceFiles(stateRoot, turnId);
  };
  const listSpans = async (turnId?: string): Promise<SpanRecord[]> => {
    const rows = turnId
      ? (db
          .prepare("SELECT * FROM spans WHERE turn_id = ? ORDER BY id ASC")
          .all(turnId) as SpanRow[])
      : (db.prepare("SELECT * FROM spans ORDER BY id ASC").all() as SpanRow[]);
    if (rows.length > 0) return rows.map(spanFromRow);
    return readSpanFiles(stateRoot, turnId);
  };

  return {
    kind: "sqlite",
    async openSession(input) {
      const activeId = readMeta(db, "activeSessionId");
      const active = activeId ? readSqliteSession(db, activeId) : null;
      if (active && active.agentId === input.agentId && active.channelId === input.channelId) {
        return active;
      }
      const session = freshSession(input);
      writeSqliteSession(db, session);
      writeMeta(db, "activeSessionId", session.sessionId);
      return session;
    },
    async loadSession(sessionId) {
      return readSqliteSession(db, sessionId);
    },
    async saveSession(session) {
      const record = { ...session, updatedAt: new Date().toISOString() };
      writeSqliteSession(db, record);
      writeMeta(db, "activeSessionId", record.sessionId);
    },
    async appendJournal(record) {
      db.prepare(
        `INSERT INTO journal (
          at, session_id, conversation_id, agent_id, channel_id, status, user_message, result, tool_names
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        new Date().toISOString(),
        record.sessionId,
        record.conversationId ?? record.sessionId,
        record.agentId ?? "git",
        record.channelId ?? "desktop",
        record.status,
        record.userMessage,
        record.result,
        JSON.stringify(record.toolNames),
      );
      pruneTable(db, "journal", JOURNAL_CAP);
      await appendJournalFiles(stateRoot, record);
    },
    async appendTrace(record) {
      db.prepare(
        `INSERT INTO traces (
          turn_id, agent_id, session_id, kind, provider, model, tool_name, started_at, duration_ms, status, usage
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.turnId,
        record.agentId ?? null,
        record.sessionId ?? null,
        record.kind,
        record.provider ?? null,
        record.model ?? null,
        record.toolName ?? null,
        record.startedAt,
        record.durationMs,
        record.status,
        record.usage ? JSON.stringify(record.usage) : null,
      );
      pruneTable(db, "traces", TRACE_CAP);
      await appendTraceFiles(stateRoot, record);
    },
    async appendSpan(record) {
      db.prepare(
        `INSERT INTO spans (
          span_id, parent_span_id, turn_id, conversation_id, agent_id, kind, name, started_at,
          duration_ms, status, provider, model, tool_name, usage, debug
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.spanId,
        record.parentSpanId ?? null,
        record.turnId,
        record.conversationId ?? null,
        record.agentId ?? null,
        record.kind,
        record.name,
        record.startedAt,
        record.durationMs,
        record.status,
        record.provider ?? null,
        record.model ?? null,
        record.toolName ?? null,
        record.usage ? JSON.stringify(record.usage) : null,
        record.debug ? JSON.stringify(record.debug) : null,
      );
      pruneTable(db, "spans", SPAN_CAP);
      await appendSpanFiles(stateRoot, record);
    },
    async appendLog(record) {
      db.prepare(
        `INSERT INTO logs (
          ts, level, component, msg, conversation_id, turn_id, span_id, agent_id, fields
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.ts,
        record.level,
        record.component,
        record.msg,
        record.conversationId ?? null,
        record.turnId ?? null,
        record.spanId ?? null,
        record.agentId ?? null,
        record.fields ? JSON.stringify(record.fields) : null,
      );
      pruneTable(db, "logs", LOG_CAP);
      await appendLogFiles(stateRoot, record);
    },
    listTraces,
    listSpans,
    async listLogs(turnId) {
      const rows = turnId
        ? (db
            .prepare("SELECT * FROM logs WHERE turn_id = ? ORDER BY id ASC")
            .all(turnId) as LogRow[])
        : (db.prepare("SELECT * FROM logs ORDER BY id ASC").all() as LogRow[]);
      if (rows.length > 0) return rows.map(logFromRow);
      return readLogFiles(stateRoot, turnId);
    },
    async listJournal() {
      const rows = db.prepare("SELECT * FROM journal ORDER BY id ASC").all() as JournalRow[];
      if (rows.length > 0) return rows.map(journalFromRow);
      return readJournalFiles(stateRoot);
    },
    async metrics(input) {
      return snapshotMetrics({
        traces: await listTraces(),
        spans: await listSpans(),
        busy: input?.busy,
        sockets: input?.sockets,
        store: "sqlite",
      });
    },
    async writable() {
      try {
        db.prepare("SELECT 1").get();
        return true;
      } catch {
        return false;
      }
    },
    async close() {
      db.close();
    },
  };
}

type TraceRow = {
  turn_id: string;
  agent_id: string | null;
  session_id: string | null;
  kind: string;
  provider: string | null;
  model: string | null;
  tool_name: string | null;
  started_at: string;
  duration_ms: number;
  status: string;
  usage: string | null;
};

type SpanRow = {
  span_id: string;
  parent_span_id: string | null;
  turn_id: string;
  conversation_id: string | null;
  agent_id: string | null;
  kind: string;
  name: string;
  started_at: string;
  duration_ms: number;
  status: string;
  provider: string | null;
  model: string | null;
  tool_name: string | null;
  usage: string | null;
  debug: string | null;
};

type LogRow = {
  ts: string;
  level: string;
  component: string;
  msg: string;
  conversation_id: string | null;
  turn_id: string | null;
  span_id: string | null;
  agent_id: string | null;
  fields: string | null;
};

type JournalRow = {
  session_id: string;
  conversation_id: string | null;
  agent_id: string | null;
  channel_id: string | null;
  status: string;
  user_message: string;
  result: string;
  tool_names: string;
};

function traceFromRow(row: TraceRow): TraceRecord {
  return {
    turnId: row.turn_id,
    agentId: row.agent_id ?? undefined,
    sessionId: row.session_id ?? undefined,
    kind: row.kind === "tool" ? "tool" : "model",
    provider: row.provider ?? undefined,
    model: row.model ?? undefined,
    toolName: row.tool_name ?? undefined,
    startedAt: row.started_at,
    durationMs: row.duration_ms,
    status: row.status === "error" ? "error" : "ok",
    usage: parseJson(row.usage),
  };
}

function spanFromRow(row: SpanRow): SpanRecord {
  const kind =
    row.kind === "model" || row.kind === "tool" || row.kind === "approval" ? row.kind : "turn";
  return {
    spanId: row.span_id,
    parentSpanId: row.parent_span_id ?? undefined,
    turnId: row.turn_id,
    conversationId: row.conversation_id ?? undefined,
    agentId: row.agent_id ?? undefined,
    kind,
    name: row.name,
    startedAt: row.started_at,
    durationMs: row.duration_ms,
    status: row.status === "error" ? "error" : "ok",
    provider: row.provider ?? undefined,
    model: row.model ?? undefined,
    toolName: row.tool_name ?? undefined,
    usage: parseJson(row.usage),
    debug: parseJson(row.debug),
  };
}

function logFromRow(row: LogRow): LogRecord {
  const level =
    row.level === "debug" || row.level === "warn" || row.level === "error" ? row.level : "info";
  return {
    ts: row.ts,
    level,
    component: row.component,
    msg: row.msg,
    conversationId: row.conversation_id ?? undefined,
    turnId: row.turn_id ?? undefined,
    spanId: row.span_id ?? undefined,
    agentId: row.agent_id ?? undefined,
    fields: parseJson(row.fields),
  };
}

function journalFromRow(row: JournalRow): JournalRecord {
  return {
    sessionId: row.session_id,
    conversationId: row.conversation_id ?? undefined,
    agentId: row.agent_id ?? undefined,
    channelId: row.channel_id ?? undefined,
    userMessage: row.user_message,
    result: row.result,
    toolNames: parseJson<string[]>(row.tool_names) ?? [],
    status: row.status === "failed" ? "failed" : "completed",
  };
}

function parseJson<T>(text: string | null): T | undefined {
  if (!text) return undefined;
  try {
    return JSON.parse(text) as T;
  } catch {
    return undefined;
  }
}

function pruneTable(db: DatabaseSync, table: string, cap: number): void {
  db.exec(
    `DELETE FROM ${table} WHERE id NOT IN (SELECT id FROM ${table} ORDER BY id DESC LIMIT ${cap})`,
  );
}

async function importJsonSessions(db: DatabaseSync, stateRoot: string): Promise<void> {
  if (readMeta(db, "importedJson") === "1") return;
  const sessions = await listJsonSessions(stateRoot);
  for (const session of sessions) writeSqliteSession(db, session);
  const active = await loadActiveJsonSession(stateRoot);
  if (active) writeMeta(db, "activeSessionId", active.sessionId);
  writeMeta(db, "importedJson", "1");
}

function readSqliteSession(db: DatabaseSync, sessionId: string): SessionRecord | null {
  const row = db
    .prepare(
      "SELECT session_id, agent_id, channel_id, messages, updated_at FROM sessions WHERE session_id = ?",
    )
    .get(sessionId) as
    | {
        session_id: string;
        agent_id: string;
        channel_id: string;
        messages: string;
        updated_at: string;
      }
    | undefined;
  if (!row) return null;
  return parseSession({
    sessionId: row.session_id,
    agentId: row.agent_id,
    channelId: row.channel_id,
    messages: JSON.parse(row.messages) as unknown,
    updatedAt: row.updated_at,
  });
}

function writeSqliteSession(db: DatabaseSync, session: SessionRecord): void {
  db.prepare(
    `INSERT INTO sessions (session_id, agent_id, channel_id, messages, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(session_id) DO UPDATE SET
       agent_id = excluded.agent_id,
       channel_id = excluded.channel_id,
       messages = excluded.messages,
       updated_at = excluded.updated_at`,
  ).run(
    session.sessionId,
    session.agentId,
    session.channelId,
    JSON.stringify(session.messages),
    session.updatedAt,
  );
}

function readMeta(db: DatabaseSync, key: string): string | null {
  const row = db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? null;
}

function writeMeta(db: DatabaseSync, key: string, value: string): void {
  db.prepare(
    "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ).run(key, value);
}

function ensureColumn(db: DatabaseSync, table: string, column: string, type: string): void {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (rows.some((row) => row.name === column)) return;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}

function freshSession(input: { agentId: string; channelId: string }): SessionRecord {
  return {
    agentId: input.agentId,
    sessionId: conversationId(),
    channelId: input.channelId,
    messages: [],
    updatedAt: new Date().toISOString(),
  };
}

function cloneSession(session: SessionRecord): SessionRecord {
  return {
    ...session,
    messages: session.messages.map((message) => ({ ...message })),
  };
}

function cap<T>(rows: T[], limit: number): void {
  if (rows.length > limit) rows.splice(0, rows.length - limit);
}

function filterTurn<T extends { turnId: string }>(rows: T[], turnId?: string): T[] {
  if (!turnId) return [...rows];
  return rows.filter((row) => row.turnId === turnId);
}
