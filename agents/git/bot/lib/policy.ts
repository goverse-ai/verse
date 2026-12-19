import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export const DEFAULT_ROOT = "C:\\Users\\minhq\\Documents\\Tech";

export const CONTRACT_VERSION = 2;
export const SPECIALIST_SLUG = "git";
export const HARNESS_NAME = "Verse";

export const READ_OPERATIONS = [
  "status",
  "diff",
  "log",
  "remotes",
  "pr_status",
  "branches",
  "resolve",
] as const;

export const WRITE_OPERATIONS = [
  "clone",
  "fetch",
  "pull",
  "checkout",
  "create_branch",
  "add",
  "commit",
  "push",
  "open_pr",
] as const;

export const APPROVAL_OPERATIONS = ["push", "open_pr"] as const;

export const REPO_STATES = ["clean", "dirty", "ahead", "behind", "diverged"] as const;

export type RepoState = (typeof REPO_STATES)[number];

export const DEFAULT_BRANCHES = ["main", "master"] as const;

export const CONTRACT_LIMITS = [
  "Clone accepts only github.com URLs.",
  "Paths must stay under an allowed root.",
  "There is no force-push.",
  "There is no remote branch delete.",
  "There is no hard reset.",
  "There is no clean.",
  "status reports clean, dirty, ahead, behind, or diverged.",
  "pull stops when the branch has diverged.",
  "Commit rejects an empty index and a detached HEAD.",
  "Commit and push on main or master need confirmDefaultBranch.",
  "Push rejects a branch that is not ahead of its upstream.",
  "open_pr rejects a branch that is not on origin.",
] as const;

export function requiresApproval<T extends { operation: string }>(
  input: T,
): input is Extract<T, { operation: (typeof APPROVAL_OPERATIONS)[number] }> {
  return (APPROVAL_OPERATIONS as readonly string[]).includes(input.operation);
}

const OUTPUT_CAP = 80_000;

export type BranchInfo = {
  name: string;
  upstream: string | null;
  ahead: number;
  behind: number;
};

export type CommandResult = {
  ok: boolean;
  operation: string;
  summary: string;
  stdout: string;
  stderr: string;
  repo?: string;
  name?: string;
  branch?: string | null;
  upstream?: string | null;
  ahead?: number;
  behind?: number;
  state?: RepoState;
  matches?: string[];
  branches?: BranchInfo[];
};

export function allowedRoots(): string[] {
  const extra = (process.env.VC_ALLOWED_ROOTS ?? "")
    .split(";")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  const resolved = [DEFAULT_ROOT, ...extra].map((entry) => path.resolve(entry));
  const seen = new Set<string>();
  const roots: string[] = [];
  for (const root of resolved) {
    const key = root.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    roots.push(root);
  }
  return roots;
}

export function resolveInsideRoots(target: string): string {
  const resolved = path.resolve(target);
  const roots = allowedRoots();
  const allowed = roots.some((root) => isInside(root, resolved));
  if (!allowed) {
    throw new Error(`Path is outside the allowed roots (${roots.join("; ")}): ${resolved}`);
  }
  return resolved;
}

export function assertCloneDestination(destination: string): string {
  const resolved = resolveInsideRoots(destination);
  const isRoot = allowedRoots().some((root) => root.toLowerCase() === resolved.toLowerCase());
  if (isRoot) {
    throw new Error(
      "Clone destination must be a folder inside an allowed root, not the root itself.",
    );
  }
  return resolved;
}

export function assertGithubRemote(url: string): string {
  const trimmed = url.trim();
  const patterns = [
    /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/,
    /^git@github\.com:([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/,
    /^ssh:\/\/git@github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(trimmed);
    if (!match) continue;
    const owner = match[1] ?? "";
    const repo = match[2] ?? "";
    if (owner === "." || owner === ".." || repo === "." || repo === "..") {
      break;
    }
    return trimmed;
  }
  throw new Error(
    "Clone URL must be a github.com repository (https://github.com/owner/repo or git@github.com:owner/repo).",
  );
}

export function assertRef(name: string, label: string): string {
  const trimmed = name.trim();
  if (
    !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(trimmed) ||
    trimmed.includes("..") ||
    trimmed.includes("@{") ||
    trimmed.includes("//") ||
    trimmed.endsWith(".lock") ||
    trimmed.startsWith("-") ||
    trimmed.endsWith("/")
  ) {
    throw new Error(`${label} is not an allowed git name.`);
  }
  return trimmed;
}

export function assertRemoteName(name: string): string {
  const trimmed = name.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(trimmed)) {
    throw new Error("Remote name is not allowed.");
  }
  return trimmed;
}

export function resolveRepoFile(repo: string, file: string): string {
  if (file === "." || file === "./") return repo;
  if (file.startsWith("-")) {
    throw new Error(`File path is not allowed: ${file}`);
  }
  const resolved = path.resolve(repo, file);
  if (!isInside(repo, resolved)) {
    throw new Error(`File is outside the repository: ${file}`);
  }
  return resolved;
}

export type ExitResult = {
  code: number;
  stdout: string;
  stderr: string;
  missing: boolean;
};

export function isInsideAllowed(target: string): boolean {
  const resolved = path.resolve(target);
  return allowedRoots().some((root) => isInside(root, resolved));
}

export function rejected(
  operation: string,
  stderr: string,
  extra: Partial<CommandResult> = {},
): CommandResult {
  return {
    ok: false,
    operation,
    summary: "rejected",
    stdout: "",
    stderr,
    ...extra,
  };
}

export async function runExit(
  command: string,
  args: string[],
  cwd: string,
  timeoutMs = 120_000,
): Promise<ExitResult> {
  try {
    const { stdout, stderr } = await execFileAsync(command, args, {
      cwd,
      timeout: timeoutMs,
      maxBuffer: 1_000_000,
      windowsHide: true,
      encoding: "utf8",
      env: gitEnv(),
    });
    return { code: 0, stdout, stderr, missing: false };
  } catch (error) {
    const failed = error as NodeJS.ErrnoException & {
      stdout?: string;
      stderr?: string;
      code?: string | number;
    };
    if (failed.code === "ENOENT") {
      return { code: -1, stdout: "", stderr: "", missing: true };
    }
    const code = typeof failed.code === "number" ? failed.code : 1;
    return {
      code,
      stdout: failed.stdout ?? "",
      stderr: failed.stderr || failed.message,
      missing: false,
    };
  }
}

export async function runArgv(
  operation: string,
  command: string,
  args: string[],
  cwd: string,
): Promise<CommandResult> {
  try {
    const { stdout, stderr } = await execFileAsync(command, args, {
      cwd,
      timeout: 120_000,
      maxBuffer: 1_000_000,
      windowsHide: true,
      encoding: "utf8",
      env: gitEnv(),
    });
    return {
      ok: true,
      operation,
      summary: `${operation} finished.`,
      stdout: cap(stdout),
      stderr: cap(stderr),
    };
  } catch (error) {
    const failed = error as NodeJS.ErrnoException & {
      stdout?: string;
      stderr?: string;
    };
    if (failed.code === "ENOENT") {
      return {
        ok: false,
        operation,
        summary: `${command} was not found on PATH. Install it and sign in before retrying.`,
        stdout: "",
        stderr: "",
      };
    }
    return {
      ok: false,
      operation,
      summary: `${operation} failed.`,
      stdout: cap(failed.stdout ?? ""),
      stderr: cap(failed.stderr || failed.message),
    };
  }
}

function gitEnv(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    GIT_TERMINAL_PROMPT: "0",
    GH_PROMPT_DISABLED: "1",
  };
}

function isInside(root: string, target: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(target));
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function cap(text: string): string {
  if (text.length <= OUTPUT_CAP) return text;
  return `${text.slice(0, OUTPUT_CAP)}\n… truncated`;
}
