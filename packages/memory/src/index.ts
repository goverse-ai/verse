import { randomBytes } from "node:crypto";
import {
  appendJournalFiles,
  appendLogFiles,
  appendSpanFiles,
  appendTraceFiles,
  type JournalRecord,
  type LogRecord,
  loadActiveJsonSession,
  loadJsonSession,
  type SessionRecord,
  type SpanRecord,
  saveJsonSession,
  type TraceRecord,
} from "./json.js";
import { conversationId } from "./store.js";

export {
  openStore,
  readStorePreference,
  type SessionStore,
  STORE_OPTIONS,
  type StoreInfo,
  type StoreKind,
  type StoreOption,
  writeStorePreference,
} from "./store.js";
export type { JournalRecord, LogRecord, SessionRecord, SpanRecord, TraceRecord };

export function turnSessionId(): string {
  return `ses_${randomBytes(8).toString("hex")}`;
}

export { conversationId };

export async function appendJournal(stateRoot: string, record: JournalRecord): Promise<void> {
  await appendJournalFiles(stateRoot, record);
}

export async function appendTrace(stateRoot: string, record: TraceRecord): Promise<void> {
  await appendTraceFiles(stateRoot, record);
}

export async function appendSpan(stateRoot: string, record: SpanRecord): Promise<void> {
  await appendSpanFiles(stateRoot, record);
}

export async function appendLog(stateRoot: string, record: LogRecord): Promise<void> {
  await appendLogFiles(stateRoot, record);
}

export async function loadSession(
  stateRoot: string,
  sessionId: string,
): Promise<SessionRecord | null> {
  return loadJsonSession(stateRoot, sessionId);
}

export async function saveSession(stateRoot: string, session: SessionRecord): Promise<void> {
  await saveJsonSession(stateRoot, session);
}

export async function loadActiveSession(stateRoot: string): Promise<SessionRecord | null> {
  return loadActiveJsonSession(stateRoot);
}

export async function openSession(
  stateRoot: string,
  input: { agentId: string; channelId: string },
): Promise<SessionRecord> {
  const active = await loadActiveJsonSession(stateRoot);
  if (active && active.agentId === input.agentId && active.channelId === input.channelId) {
    return active;
  }
  const session: SessionRecord = {
    agentId: input.agentId,
    sessionId: conversationId(),
    channelId: input.channelId,
    messages: [],
    updatedAt: new Date().toISOString(),
  };
  await saveJsonSession(stateRoot, session);
  return session;
}
