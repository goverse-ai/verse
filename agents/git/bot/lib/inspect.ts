import type { Dirent } from "node:fs";
import { readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";
import {
  allowedRoots,
  type BranchInfo,
  type CommandResult,
  DEFAULT_BRANCHES,
  isInsideAllowed,
  type RepoState,
  rejected,
  resolveInsideRoots,
  runArgv,
  runExit,
} from "./policy.js";

const WALK_DEPTH = 3;
const BRANCH_CAP = 50;
const SKIP_DIRS = new Set(["node_modules", ".git"]);

export type HeadInfo = {
  branch: string | null;
  detached: boolean;
};

export type StatusFacts = {
  branch: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  dirty: boolean;
  detached: boolean;
  state: RepoState;
};

export function parseStatusShort(stdout: string): StatusFacts {
  const lines = stdout.split(/\r?\n/).filter((line) => line.length > 0);
  const header = lines.find((line) => line.startsWith("## ")) ?? "";
  const dirty = lines.some((line) => !line.startsWith("## "));
  const body = header.slice(3).trim();
  let branch: string | null = null;
  let upstream: string | null = null;
  let ahead = 0;
  let behind = 0;
  let detached = false;

  if (body === "" || body.startsWith("HEAD (no branch)") || body === "HEAD") {
    detached = true;
  } else {
    const noCommits = /^No commits yet on (.+)$/.exec(body);
    const source = (noCommits?.[1] ?? body).trim();
    const tracked = /^(.*?) \[(.+)\]$/.exec(source);
    const core = (tracked?.[1] ?? source).trim();
    const track = tracked?.[2] ?? "";
    const splitAt = core.indexOf("...");
    if (splitAt === -1) {
      branch = core || null;
    } else {
      branch = core.slice(0, splitAt) || null;
      upstream = core.slice(splitAt + 3) || null;
    }
    ahead = trackCount(track, "ahead");
    behind = trackCount(track, "behind");
  }

  return {
    branch,
    upstream,
    ahead,
    behind,
    dirty,
    detached,
    state: chooseState({ ahead, behind, dirty }),
  };
}

export function chooseState(facts: { ahead: number; behind: number; dirty: boolean }): RepoState {
  if (facts.ahead > 0 && facts.behind > 0) return "diverged";
  if (facts.dirty) return "dirty";
  if (facts.ahead > 0) return "ahead";
  if (facts.behind > 0) return "behind";
  return "clean";
}

export function parseBranchLine(line: string): BranchInfo | null {
  const [name, upstream, track = ""] = line.split("\t");
  if (!name) return null;
  return {
    name,
    upstream: upstream ? upstream : null,
    ahead: trackCount(track, "ahead"),
    behind: trackCount(track, "behind"),
  };
}

export function isDefaultBranch(branch: string | null): boolean {
  if (!branch) return false;
  return (DEFAULT_BRANCHES as readonly string[]).includes(branch);
}

export async function readHead(repo: string): Promise<HeadInfo | CommandResult> {
  const symbolic = await runExit("git", ["symbolic-ref", "--quiet", "--short", "HEAD"], repo);
  if (symbolic.missing) {
    return {
      ok: false,
      operation: "status",
      summary: "git was not found on PATH. Install it and sign in before retrying.",
      stdout: "",
      stderr: "",
      repo,
    };
  }
  if (symbolic.code === 0) {
    const branch = symbolic.stdout.trim();
    if (branch !== "") return { branch, detached: false };
  }
  const parsed = await runArgv("status", "git", ["rev-parse", "--abbrev-ref", "HEAD"], repo);
  if (!parsed.ok) return { ...parsed, repo };
  const branch = parsed.stdout.trim();
  if (branch === "" || branch === "HEAD") return { branch: null, detached: true };
  return { branch, detached: false };
}

export function headRejected(
  operation: string,
  repo: string,
  head: HeadInfo,
  confirmDefaultBranch: boolean,
  blockDefault: boolean,
): CommandResult | null {
  if (head.detached || !head.branch) {
    return rejected(operation, "HEAD is detached.", { repo, branch: null });
  }
  if (blockDefault && isDefaultBranch(head.branch) && !confirmDefaultBranch) {
    return rejected(
      operation,
      `Branch ${head.branch} needs confirmDefaultBranch after the user names it.`,
      { repo, branch: head.branch },
    );
  }
  return null;
}

export async function indexHasChanges(repo: string): Promise<boolean | CommandResult> {
  const result = await runExit("git", ["diff", "--cached", "--quiet"], repo);
  if (result.missing) {
    return {
      ok: false,
      operation: "commit",
      summary: "git was not found on PATH. Install it and sign in before retrying.",
      stdout: "",
      stderr: "",
      repo,
    };
  }
  if (result.code === 0) return false;
  if (result.code === 1) return true;
  return {
    ok: false,
    operation: "commit",
    summary: "commit failed.",
    stdout: result.stdout,
    stderr: result.stderr,
    repo,
  };
}

export async function localBranchExists(repo: string, branch: string): Promise<boolean> {
  const result = await runExit(
    "git",
    ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`],
    repo,
  );
  return result.code === 0;
}

export async function publishReady(
  operation: "push" | "open_pr",
  repo: string,
  confirmDefaultBranch: boolean,
): Promise<CommandResult | null> {
  const head = await readHead(repo);
  if ("ok" in head) return { ...head, operation };
  const blocked = headRejected(operation, repo, head, confirmDefaultBranch, operation === "push");
  if (blocked) return blocked;
  const branch = head.branch ?? "";

  if (operation === "open_pr") {
    const listed = await runArgv(
      "open_pr",
      "git",
      ["ls-remote", "--heads", "origin", branch],
      repo,
    );
    if (!listed.ok) {
      return rejected("open_pr", listed.stderr || "Branch is not on origin.", {
        repo,
        branch,
      });
    }
    if (listed.stdout.trim() === "") {
      return rejected("open_pr", "Branch is not on origin.", { repo, branch });
    }
    return null;
  }

  const upstream = await runExit(
    "git",
    ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"],
    repo,
  );
  if (upstream.missing) {
    return {
      ok: false,
      operation: "push",
      summary: "git was not found on PATH. Install it and sign in before retrying.",
      stdout: "",
      stderr: "",
      repo,
    };
  }
  if (upstream.code !== 0) return null;
  const ahead = await runExit("git", ["rev-list", "--count", "@{upstream}..HEAD"], repo);
  if (ahead.code !== 0) {
    return {
      ok: false,
      operation: "push",
      summary: "push failed.",
      stdout: ahead.stdout,
      stderr: ahead.stderr,
      repo,
      branch,
    };
  }
  const count = Number(ahead.stdout.trim());
  if (!Number.isFinite(count) || count < 1) {
    return rejected("push", "Branch is not ahead of its upstream.", {
      repo,
      branch,
      ahead: 0,
    });
  }
  return null;
}

export function pullDiverged(result: CommandResult): boolean {
  return /fast-forward|diverg/i.test(`${result.stdout}\n${result.stderr}`);
}

export async function resolveRepos(query: string): Promise<CommandResult> {
  const trimmed = query.trim();
  if (trimmed === "" || hasDotDot(trimmed)) {
    return rejected("resolve", "Query is not an allowed repository name.");
  }
  if (path.isAbsolute(trimmed) || /^[A-Za-z]:[\\/]/.test(trimmed)) {
    const resolved = resolveInsideRoots(trimmed);
    const repo = await findGitRoot(resolved);
    if (!repo) {
      return rejected("resolve", "No repository matched.", { matches: [] });
    }
    return {
      ok: true,
      operation: "resolve",
      summary: "resolve finished.",
      stdout: repo,
      stderr: "",
      repo,
      name: path.basename(repo),
      matches: [repo],
    };
  }

  const suffix = trimmed
    .replaceAll("/", path.sep)
    .replaceAll("\\", path.sep)
    .replace(/[\\/]+$/, "");
  const hits: string[] = [];
  for (const root of allowedRoots()) {
    await walkRoot(root, suffix, hits);
    if (hits.length > 20) break;
  }
  const unique = [...new Set(hits.map((hit) => path.resolve(hit)))];
  if (unique.length === 0) {
    return rejected("resolve", "No repository matched.", { matches: [] });
  }
  if (unique.length > 1) {
    return rejected("resolve", "Several repositories matched. Stop and ask which path.", {
      matches: unique,
      stdout: unique.join("\n"),
    });
  }
  const repo = unique[0] ?? "";
  return {
    ok: true,
    operation: "resolve",
    summary: "resolve finished.",
    stdout: repo,
    stderr: "",
    repo,
    name: path.basename(repo),
    matches: [repo],
  };
}

async function walkRoot(root: string, suffix: string, hits: string[]): Promise<void> {
  const rootReal = await safeRealpath(root);
  if (!rootReal || !isInsideAllowed(rootReal)) return;
  if (await hasGitDir(rootReal)) {
    if (nameMatch(path.basename(rootReal), suffix)) hits.push(rootReal);
    return;
  }
  await visit(rootReal, rootReal, 0, suffix, hits);
}

async function visit(
  root: string,
  dir: string,
  depth: number,
  suffix: string,
  hits: string[],
): Promise<void> {
  if (hits.length > 20 || depth > WALK_DEPTH) return;
  let entries: Dirent[];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (hits.length > 20) return;
    if (!entry.isDirectory() || SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    const real = await safeRealpath(full);
    if (!real || !isInside(root, real)) continue;
    const git = await hasGitDir(real);
    const relative = path.relative(root, real);
    const named = nameMatch(entry.name, suffix);
    const suffixed = suffix.includes(path.sep) && relative.toLowerCase() === suffix.toLowerCase();
    if (git && (named || suffixed)) hits.push(real);
    if (depth < WALK_DEPTH) {
      await visit(root, real, depth + 1, suffix, hits);
    }
  }
}

async function findGitRoot(start: string): Promise<string | null> {
  const startReal = await safeRealpath(start);
  if (!startReal) return null;
  let current = startReal;
  const info = await stat(current).catch(() => null);
  if (!info) return null;
  if (!info.isDirectory()) current = path.dirname(current);
  const roots = allowedRoots();
  for (let depth = 0; depth < 8; depth += 1) {
    if (!roots.some((root) => isInside(root, current))) return null;
    if (await hasGitDir(current)) return current;
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
  return null;
}

async function hasGitDir(dir: string): Promise<boolean> {
  try {
    await stat(path.join(dir, ".git"));
    return true;
  } catch {
    return false;
  }
}

async function safeRealpath(target: string): Promise<string | null> {
  try {
    return await realpath(target);
  } catch {
    return null;
  }
}

function isInside(root: string, target: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(target));
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function nameMatch(entryName: string, suffix: string): boolean {
  return (
    !suffix.includes(path.sep) && entryName.toLowerCase() === path.basename(suffix).toLowerCase()
  );
}

function hasDotDot(value: string): boolean {
  return value.split(/[\\/]/).some((part) => part === ".." || part === ".");
}

function trackCount(track: string, label: "ahead" | "behind"): number {
  const match = new RegExp(`${label} (\\d+)`).exec(track);
  if (!match?.[1]) return 0;
  const count = Number(match[1]);
  return Number.isFinite(count) ? count : 0;
}

export const BRANCH_LIST_ARGS = [
  "for-each-ref",
  `--count=${BRANCH_CAP}`,
  "--format=%(refname:short)%09%(upstream:short)%09%(upstream:track)",
  "refs/heads",
];
