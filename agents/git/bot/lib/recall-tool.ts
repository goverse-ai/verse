import { type FileHandle, open, readdir } from "node:fs/promises";
import path from "node:path";
import { resolveInsideRoots } from "./policy.js";

const TAIL_BYTES = 1_000_000;
const SESSION_ID = /^[A-Za-z0-9_-]+$/;
const TOOL_NAME = /"toolName"\s*:\s*"([A-Za-z0-9_]+)"/g;

export type RecallInput = {
  repo: string;
  max?: number;
};

export type RecallRecord = {
  at: string;
  sessionId: string;
  userMessage: string;
  toolNames: string[];
  untrusted: true;
};

export type RecallResult = {
  ok: boolean;
  untrusted: true;
  summary: string;
  repo?: string;
  records: RecallRecord[];
};

export async function runRecall(input: RecallInput, stateRoot: string): Promise<RecallResult> {
  const repo = resolveInsideRoots(input.repo);
  const limit = input.max ?? 10;
  const memoryDir = path.join(stateRoot, "memory");
  let names: string[];
  try {
    names = await readdir(memoryDir);
  } catch {
    return {
      ok: false,
      untrusted: true,
      summary: "memory_absent",
      repo,
      records: [],
    };
  }

  const files = names
    .filter((name) => name === "journal.jsonl" || /^journal-.+\.jsonl$/.test(name))
    .sort((left, right) => journalOrder(left) - journalOrder(right));
  const parsed: Array<{
    at: string;
    sessionId: string;
    userMessage: string;
    blob: string;
  }> = [];
  for (const name of files) {
    const text = await readTail(path.join(memoryDir, name));
    for (const line of text.split(/\n/)) {
      const record = parseRecord(line);
      if (!record) continue;
      if (!mentionsRepo(record.blob, repo)) continue;
      parsed.push(record);
    }
  }

  const chosen = parsed.slice(-limit).reverse();
  const records: RecallRecord[] = [];
  for (const record of chosen) {
    records.push({
      at: record.at,
      sessionId: record.sessionId,
      userMessage: record.userMessage,
      toolNames: await toolNames(stateRoot, record.sessionId),
      untrusted: true,
    });
  }
  return {
    ok: true,
    untrusted: true,
    summary: "untrusted",
    repo,
    records,
  };
}

function journalOrder(name: string): number {
  if (name === "journal.jsonl") return Number.MAX_SAFE_INTEGER;
  const match = /^journal-(\d+)\.jsonl$/.exec(name);
  return match?.[1] ? Number(match[1]) : 0;
}

function parseRecord(line: string): {
  at: string;
  sessionId: string;
  userMessage: string;
  blob: string;
} | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  try {
    const value = JSON.parse(trimmed) as {
      at?: unknown;
      sessionId?: unknown;
      userMessage?: unknown;
      result?: unknown;
    };
    if (typeof value.at !== "string" || typeof value.sessionId !== "string") {
      return null;
    }
    if (!SESSION_ID.test(value.sessionId)) return null;
    const userMessage = typeof value.userMessage === "string" ? value.userMessage : "";
    const result = typeof value.result === "string" ? value.result : "";
    return {
      at: value.at,
      sessionId: value.sessionId,
      userMessage,
      blob: `${userMessage}\n${result}`,
    };
  } catch {
    return null;
  }
}

function mentionsRepo(blob: string, repo: string): boolean {
  const haystack = blob.toLowerCase();
  if (haystack.includes(repo.toLowerCase())) return true;
  const slash = repo.replaceAll("\\", "/").toLowerCase();
  if (haystack.includes(slash)) return true;
  const base = path.basename(repo);
  if (base.length < 4) return false;
  return new RegExp(`(^|[\\\\/\\s])${escapeRegExp(base)}($|[\\\\/\\s])`, "i").test(blob);
}

async function toolNames(stateRoot: string, sessionId: string): Promise<string[]> {
  if (!SESSION_ID.test(sessionId)) return [];
  const file = path.join(stateRoot, "sessions", sessionId, "events.ndjson");
  const text = await readTail(file);
  const found: string[] = [];
  for (const match of text.matchAll(TOOL_NAME)) {
    const name = match[1];
    if (!name || found.includes(name)) continue;
    found.push(name);
  }
  return found;
}

async function readTail(file: string): Promise<string> {
  let handle: FileHandle | undefined;
  try {
    handle = await open(file, "r");
    const info = await handle.stat();
    const start = Math.max(0, info.size - TAIL_BYTES);
    const length = info.size - start;
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, start);
    const text = buffer.toString("utf8");
    return start > 0 ? text.slice(text.indexOf("\n") + 1) : text;
  } catch {
    return "";
  } finally {
    await handle?.close();
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
