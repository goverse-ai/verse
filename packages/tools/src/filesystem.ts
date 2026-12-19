import { lstat, mkdir, open, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { approval, clip, failed, type PackBody, rejected } from "@verse/security";
import type { HostContext, LooseCall, ToolPack } from "@verse/shared";
import { asRecord, oneOf, optionalBoolean, optionalInteger, requiredString } from "./parse.js";
import { guardedPath, insideRootLexical, isAllowedRoot, PathRejected } from "./paths.js";
import { allowedRoots } from "./roots.js";

const OPERATIONS = ["roots", "list", "read", "stat", "write", "mkdir", "move", "delete"] as const;
const WRITES = new Set(["write", "mkdir", "move", "delete"]);

type FsCall =
  | { operation: "roots" }
  | { operation: "list"; path: string; max: number }
  | { operation: "read"; path: string; max: number }
  | { operation: "stat"; path: string }
  | { operation: "write"; path: string; content: string }
  | { operation: "mkdir"; path: string }
  | { operation: "move"; from: string; to: string }
  | { operation: "delete"; path: string; recursive: boolean };

export const filesystemPack: ToolPack = {
  slug: "filesystem",
  contractVersion: 1,
  tools: [
    {
      type: "function",
      function: {
        name: "filesystem",
        description:
          "Read and change files under an allowed root. operation is roots, list, read, stat, write, mkdir, move, or delete. Paths are absolute. roots, list, read, and stat do not need a person. write, mkdir, move, and delete wait for a person. delete of an allowed root is refused. delete of a non-empty directory needs recursive true.",
        parameters: {
          type: "object",
          properties: {
            operation: { type: "string", enum: [...OPERATIONS] },
            path: { type: "string" },
            from: { type: "string" },
            to: { type: "string" },
            content: { type: "string" },
            max: { type: "integer" },
            recursive: { type: "boolean" },
          },
          required: ["operation"],
        },
      },
    },
  ],
  read: () => ({ specialist: "filesystem", contractVersion: 1 }),
  needsStrongModel: (call) => WRITES.has(operationName(call)),
  parseCall: (_name, raw) => {
    const parsed = parseFilesystem(raw);
    if (!parsed.ok) return parsed;
    return { ok: true, call: { name: "filesystem", input: parsed.call }, repos: [] };
  },
  runCall: (call, ctx) => runFilesystem(call, ctx),
};

function operationName(call: LooseCall): string {
  const input = asRecord(call.input);
  return typeof input?.operation === "string" ? input.operation : "";
}

function parseFilesystem(raw: unknown): { ok: true; call: FsCall } | { ok: false; error: string } {
  const input = asRecord(raw);
  if (!input) return { ok: false, error: "Tool arguments must be an object." };
  const operation = oneOf(input.operation, OPERATIONS, "filesystem operation");
  if (!operation.ok) return operation;
  if (operation.value === "roots") return { ok: true, call: { operation: "roots" } };
  if (operation.value === "move") {
    const from = requiredString(input, "from");
    if (!from.ok) return from;
    const to = requiredString(input, "to");
    if (!to.ok) return to;
    return { ok: true, call: { operation: "move", from: from.value, to: to.value } };
  }
  const target = requiredString(input, "path");
  if (!target.ok) return target;
  if (operation.value === "list") {
    const max = optionalInteger(input, "max", 200, 200);
    if (!max.ok) return max;
    return { ok: true, call: { operation: "list", path: target.value, max: max.value } };
  }
  if (operation.value === "read") {
    const max = optionalInteger(input, "max", 32_000, 64_000);
    if (!max.ok) return max;
    return { ok: true, call: { operation: "read", path: target.value, max: max.value } };
  }
  if (operation.value === "stat")
    return { ok: true, call: { operation: "stat", path: target.value } };
  if (operation.value === "mkdir")
    return { ok: true, call: { operation: "mkdir", path: target.value } };
  if (operation.value === "write") {
    const content = input.content;
    if (typeof content !== "string") return { ok: false, error: "content is required." };
    if (content.length > 200_000) return { ok: false, error: "content is too large." };
    return { ok: true, call: { operation: "write", path: target.value, content } };
  }
  const recursive = optionalBoolean(input, "recursive");
  if (!recursive.ok) return recursive;
  return {
    ok: true,
    call: { operation: "delete", path: target.value, recursive: recursive.value },
  };
}

export async function runFilesystem(call: LooseCall, ctx: HostContext): Promise<PackBody> {
  const parsed = parseFilesystem(call.input);
  if (!parsed.ok) return rejected(parsed.error);
  try {
    return await execute(parsed.call, ctx.personApproved, ctx.evalSession === true);
  } catch (error) {
    if (error instanceof PathRejected) return rejected(error.message);
    return failed(error instanceof Error ? error.message : "The filesystem tool failed.");
  }
}

async function execute(
  call: FsCall,
  personApproved: boolean,
  evalSession: boolean,
): Promise<PackBody> {
  if (call.operation === "roots") return { ok: true, summary: "roots", roots: allowedRoots() };
  if (call.operation === "list") return listDir(call.path, call.max);
  if (call.operation === "read") return readText(call.path, call.max);
  if (call.operation === "stat") return statPath(call.path);
  if (!personApproved) {
    return approval(`${call.operation} waits for Approve. The model cannot approve it.`);
  }
  if (evalSession) return rejected("eval: command was not executed.");
  if (call.operation === "write") return writeText(call.path, call.content);
  if (call.operation === "mkdir") return makeDir(call.path);
  if (call.operation === "move") return movePath(call.from, call.to);
  return deletePath(call.path, call.recursive);
}

async function listDir(target: string, max: number): Promise<PackBody> {
  const resolved = await guardedPath(target);
  const info = await lstat(resolved);
  if (!info.isDirectory()) return rejected("Path is not a directory.", { path: resolved });
  const dirents = await readdir(resolved, { withFileTypes: true });
  dirents.sort((a, b) => a.name.localeCompare(b.name));
  const entries = dirents.slice(0, max).map((entry) => ({
    name: entry.name,
    kind: entry.isDirectory()
      ? "dir"
      : entry.isSymbolicLink()
        ? "symlink"
        : entry.isFile()
          ? "file"
          : "other",
  }));
  return {
    ok: true,
    summary: "listed",
    path: resolved,
    entries,
    truncated: dirents.length > max,
  };
}

async function readText(target: string, max: number): Promise<PackBody> {
  const resolved = await guardedPath(target);
  const info = await lstat(resolved);
  if (!info.isFile()) return rejected("Path is not a file.", { path: resolved });
  if (info.size > 1_000_000) return rejected("File is too large to read.", { path: resolved });
  const file = await open(resolved, "r");
  try {
    const size = Math.min(info.size, max);
    const buf = Buffer.alloc(size);
    await file.read(buf, 0, size, 0);
    if (buf.includes(0)) return rejected("File is not text.", { path: resolved });
    const text = clip(buf.toString("utf8"), max);
    return {
      ok: true,
      summary: "read",
      path: resolved,
      text: text.text,
      truncated: info.size > max,
    };
  } finally {
    await file.close();
  }
}

async function statPath(target: string): Promise<PackBody> {
  const resolved = await guardedPath(target);
  const info = await lstat(resolved);
  const kind = info.isDirectory()
    ? "dir"
    : info.isSymbolicLink()
      ? "symlink"
      : info.isFile()
        ? "file"
        : "other";
  return {
    ok: true,
    summary: "stat",
    path: resolved,
    kind,
    bytes: info.size,
    mtime: info.mtime.toISOString(),
  };
}

async function writeText(target: string, content: string): Promise<PackBody> {
  const resolved = await guardedPath(target);
  if (isAllowedRoot(resolved))
    return rejected("Refusing to write an allowed root.", { path: resolved });
  const parent = path.dirname(resolved);
  const parentInfo = await lstat(parent).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!parentInfo?.isDirectory())
    return rejected("Parent directory does not exist.", { path: resolved });
  const existing = await lstat(resolved).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (existing?.isDirectory()) return rejected("Path is a directory.", { path: resolved });
  await writeFile(resolved, content, "utf8");
  return { ok: true, summary: "wrote", path: resolved, bytes: Buffer.byteLength(content) };
}

async function makeDir(target: string): Promise<PackBody> {
  const resolved = await guardedPath(target);
  if (isAllowedRoot(resolved)) return { ok: true, summary: "exists", path: resolved };
  await mkdir(resolved, { recursive: true });
  return { ok: true, summary: "mkdir", path: resolved };
}

async function movePath(from: string, to: string): Promise<PackBody> {
  const source = await guardedPath(from);
  const dest = await guardedPath(to);
  if (isAllowedRoot(source) || isAllowedRoot(dest)) {
    return rejected("Refusing to move an allowed root.");
  }
  const destParent = await lstat(path.dirname(dest)).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!destParent?.isDirectory())
    return rejected("Destination directory does not exist.", { path: dest });
  const destInfo = await lstat(dest).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (destInfo) return rejected("Destination already exists.", { path: dest });
  await rename(source, dest);
  return { ok: true, summary: "moved", path: dest, from: source };
}

async function deletePath(target: string, recursive: boolean): Promise<PackBody> {
  const lexical = insideRootLexical(target);
  if (isAllowedRoot(lexical))
    return rejected("Refusing to delete an allowed root.", { path: lexical });
  const info = await lstat(lexical).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!info) return rejected("Path does not exist.", { path: lexical });
  if (info.isSymbolicLink()) {
    await rm(lexical);
    return { ok: true, summary: "deleted", path: lexical };
  }
  const resolved = await guardedPath(lexical);
  if (isAllowedRoot(resolved))
    return rejected("Refusing to delete an allowed root.", { path: resolved });
  if (info.isDirectory()) {
    const kids = await readdir(resolved);
    if (kids.length > 0 && !recursive) {
      return rejected("Directory is not empty. Pass recursive true to delete it.", {
        path: resolved,
      });
    }
  }
  await rm(resolved, { recursive, force: false });
  return { ok: true, summary: "deleted", path: resolved };
}
