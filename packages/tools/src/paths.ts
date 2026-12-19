import { lstat, realpath } from "node:fs/promises";
import path from "node:path";
import { allowedRoots, resolveInsideRoots } from "./roots.js";

export class PathRejected extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PathRejected";
  }
}

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

export function insideRootLexical(target: string): string {
  if (typeof target !== "string" || target.trim() === "") {
    throw new PathRejected("Path is required.");
  }
  let resolved: string;
  try {
    resolved = resolveInsideRoots(target.trim());
  } catch (error) {
    throw new PathRejected(
      error instanceof Error ? error.message : "Path is outside the allowed roots.",
    );
  }
  for (const segment of resolved.split(path.sep)) {
    if (!segment || /^[A-Za-z]:$/.test(segment)) continue;
    if (segment.endsWith(" ") || segment.endsWith(".") || RESERVED.test(segment)) {
      throw new PathRejected("Path segment is not allowed.");
    }
  }
  return resolved;
}

export function isAllowedRoot(target: string): boolean {
  const key = path.resolve(target).toLowerCase();
  return allowedRoots().some((root) => path.resolve(root).toLowerCase() === key);
}

export async function guardedPath(target: string): Promise<string> {
  const resolved = insideRootLexical(target);
  const suffix: string[] = [];
  let existing = resolved;
  for (;;) {
    try {
      await lstat(existing);
      break;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "ENOENT") throw error;
      const parent = path.dirname(existing);
      if (parent === existing) throw new PathRejected("Path does not exist.");
      suffix.push(path.basename(existing));
      existing = parent;
    }
  }
  const real = await realpath(existing);
  const full = path.resolve(real, ...suffix.reverse());
  return insideRootLexical(full);
}
