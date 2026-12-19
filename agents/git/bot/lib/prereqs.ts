import { access, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { type ExitResult, runExit } from "./policy.js";

export const INSTALL_TOOLS = ["git", "gh"] as const;

export type InstallToolName = (typeof INSTALL_TOOLS)[number];

export type ToolPresence = {
  tool: InstallToolName;
  installed: boolean;
  version: string | null;
};

export type ToolPresenceMap = Record<InstallToolName, ToolPresence>;

const CREDENTIAL = /(?:ghp_|gho_|ghu_|ghs_|ghr_|github_pat_|-----BEGIN|sk-|xox[baprs]-)/i;
const INSTALL_TIMEOUT_MS = 600_000;

const PACKAGES: Record<
  InstallToolName,
  { command: string; exe: string; wingetId: string; wingetPrefix: string }
> = {
  git: {
    command: "git",
    exe: "git.exe",
    wingetId: "Git.Git",
    wingetPrefix: "Git.Git",
  },
  gh: {
    command: "gh",
    exe: "gh.exe",
    wingetId: "GitHub.cli",
    wingetPrefix: "GitHub.cli",
  },
};

let pathFresh = false;

export function parseToolVersion(text: string): string | null {
  const line = text
    .split(/\r?\n/)
    .map((entry) => entry.trim())
    .find((entry) => entry.length > 0);
  if (!line || CREDENTIAL.test(line)) return null;
  const match = /(\d+\.\d+(?:\.\d+)?)/.exec(line);
  return match?.[1] ?? null;
}

export function installFailureDetail(text: string): string {
  const lines = text
    .replace(/\r/g, "\n")
    .split(/\n/)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0 && !CREDENTIAL.test(entry));
  const line = lines.at(-1) ?? "";
  if (!line) return "Install failed.";
  return line.slice(0, 200);
}

export function alreadyInstalled(text: string): boolean {
  return /already installed/i.test(text);
}

export async function locateTools(): Promise<ToolPresenceMap> {
  await refreshProcessPath(false);
  const [git, gh] = await Promise.all([locateOne("git"), locateOne("gh")]);
  return { git, gh };
}

export async function installPackage(
  tool: InstallToolName,
): Promise<ToolPresence & { detail: string }> {
  const winget = await runExit("where.exe", ["winget"], process.cwd(), 15_000);
  if (winget.code !== 0 || winget.missing) {
    return {
      tool,
      installed: false,
      version: null,
      detail: "winget was not found.",
    };
  }
  const attempt = await wingetInstall(PACKAGES[tool].wingetId);
  const text = `${attempt.stdout}\n${attempt.stderr}`;
  if (attempt.missing) {
    return { tool, installed: false, version: null, detail: "winget was not found." };
  }
  if (attempt.code !== 0 && !alreadyInstalled(text)) {
    return {
      tool,
      installed: false,
      version: null,
      detail: installFailureDetail(text),
    };
  }
  pathFresh = false;
  await refreshProcessPath(true);
  const found = await locateOne(tool);
  if (!found.installed) {
    return {
      tool,
      installed: false,
      version: null,
      detail: "winget finished, and the command is still not available.",
    };
  }
  return { ...found, detail: "" };
}

async function locateOne(tool: InstallToolName): Promise<ToolPresence> {
  const spec = PACKAGES[tool];
  const onPath = await commandPath(spec.command);
  const located = onPath ?? (await knownInstallPath(tool));
  if (!located) return { tool, installed: false, version: null };
  prependPath(path.dirname(located));
  const versioned = await runExit(spec.command, ["--version"], process.cwd(), 15_000);
  return {
    tool,
    installed: true,
    version: parseToolVersion(`${versioned.stdout}\n${versioned.stderr}`),
  };
}

async function commandPath(command: string): Promise<string | null> {
  const found = await runExit("where.exe", [command], process.cwd(), 15_000);
  if (found.code !== 0) return null;
  const first = found.stdout
    .split(/\r?\n/)
    .map((entry) => entry.trim())
    .find((entry) => entry.length > 0 && !CREDENTIAL.test(entry));
  return first ?? null;
}

async function knownInstallPath(tool: InstallToolName): Promise<string | null> {
  const spec = PACKAGES[tool];
  const local = process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local");
  const programFiles = process.env.ProgramFiles ?? "C:\\Program Files";
  const fixed =
    tool === "git"
      ? [path.join(programFiles, "Git", "cmd", spec.exe)]
      : [
          path.join(programFiles, "GitHub CLI", spec.exe),
          path.join(local, "Programs", "GitHub CLI", spec.exe),
        ];
  for (const candidate of fixed) {
    if (await fileExists(candidate)) return candidate;
  }
  const packages = path.join(local, "Microsoft", "WinGet", "Packages");
  let names: string[] = [];
  try {
    names = await readdir(packages);
  } catch {
    return null;
  }
  for (const name of names) {
    if (!name.startsWith(spec.wingetPrefix)) continue;
    const root = path.join(packages, name);
    for (const candidate of [
      path.join(root, "bin", spec.exe),
      path.join(root, "cmd", spec.exe),
      path.join(root, spec.exe),
    ]) {
      if (await fileExists(candidate)) return candidate;
    }
  }
  return null;
}

async function wingetInstall(id: string): Promise<ExitResult> {
  const base = [
    "install",
    "--id",
    id,
    "-e",
    "--accept-source-agreements",
    "--accept-package-agreements",
    "--disable-interactivity",
  ];
  const user = await runExit(
    "winget",
    [...base, "--scope", "user"],
    process.cwd(),
    INSTALL_TIMEOUT_MS,
  );
  const text = `${user.stdout}\n${user.stderr}`;
  if (user.code === 0 || alreadyInstalled(text) || user.missing) return user;
  if (/does not support the scope|scope is not supported/i.test(text)) {
    return runExit("winget", base, process.cwd(), INSTALL_TIMEOUT_MS);
  }
  return user;
}

async function refreshProcessPath(force: boolean): Promise<void> {
  if (pathFresh && !force) return;
  const result = await runExit(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "[Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')",
    ],
    process.cwd(),
    20_000,
  );
  const next = result.stdout.replace(/\r?\n/g, "").trim();
  if (result.code === 0 && next.length > 0 && !CREDENTIAL.test(next)) {
    process.env.PATH = next;
    process.env.Path = next;
    pathFresh = true;
  }
}

function prependPath(dir: string): void {
  const current = process.env.PATH ?? process.env.Path ?? "";
  const present = current.split(";").some((entry) => entry.toLowerCase() === dir.toLowerCase());
  if (present) return;
  const next = `${dir};${current}`;
  process.env.PATH = next;
  process.env.Path = next;
}

async function fileExists(target: string): Promise<boolean> {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}
