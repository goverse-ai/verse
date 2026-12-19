import { runExit } from "./policy.js";
import { locateTools } from "./prereqs.js";

export const CONNECTION_KEY = "vc:connection";

export const CONNECTION_METHODS = ["gh", "ssh", "cursor"] as const;

export type ConnectionMethod = (typeof CONNECTION_METHODS)[number];

export type ConnectionProtocol = "https" | "ssh";

export type StoredConnection = {
  method: ConnectionMethod;
  login: string;
  remote: string;
};

export type DetectedAuth = {
  signedIn: boolean;
  login: string | null;
  protocol: ConnectionProtocol | null;
  remotes: string[];
  gitInstalled: boolean;
  ghInstalled: boolean;
};

const SECRET = /(?:ghp_|gho_|ghu_|ghs_|ghr_|github_pat_|-----BEGIN|sk-|xox[baprs]-)/i;

export function looksLikeSecret(value: string): boolean {
  if (value.length > 80) return true;
  if (/[\s@:\\/]/.test(value)) return true;
  return SECRET.test(value);
}

export function isGithubLogin(value: string): boolean {
  return /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/.test(value);
}

export function isRemoteName(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value);
}

export function parseStored(value: unknown): StoredConnection | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const method = record.method;
  const login = record.login;
  const remote = record.remote;
  if (method !== "gh" && method !== "ssh" && method !== "cursor") return null;
  if (typeof login !== "string" || typeof remote !== "string") return null;
  if (looksLikeSecret(login) || looksLikeSecret(remote)) return null;
  if (!isGithubLogin(login) || !isRemoteName(remote)) return null;
  return { method, login, remote };
}

export function acceptProfile(
  method: string,
  login: string,
  remote: string,
): StoredConnection | null {
  const trimmedLogin = login.trim();
  const trimmedRemote = remote.trim();
  if (looksLikeSecret(method) || looksLikeSecret(trimmedLogin) || looksLikeSecret(trimmedRemote)) {
    return null;
  }
  if (method !== "gh" && method !== "ssh" && method !== "cursor") return null;
  if (!isGithubLogin(trimmedLogin) || !isRemoteName(trimmedRemote)) return null;
  return { method, login: trimmedLogin, remote: trimmedRemote };
}

type AuthAccount = {
  host: string | null;
  login: string | null;
  protocol: ConnectionProtocol | null;
  active: boolean;
};

export function parseGhAuthStatus(text: string): {
  signedIn: boolean;
  login: string | null;
  protocol: ConnectionProtocol | null;
} {
  const accounts: AuthAccount[] = [];
  let host: string | null = null;
  let current: AuthAccount | null = null;
  for (const line of text.split(/\r?\n/)) {
    if (line.length === 0) continue;
    if (!/^\s/.test(line)) {
      host = line.trim();
      current = null;
      continue;
    }
    const loggedIn = /Logged in to \S+ account (\S+)/.exec(line);
    if (loggedIn) {
      const login = loggedIn[1] ?? "";
      current = {
        host,
        login: isGithubLogin(login) && !looksLikeSecret(login) ? login : null,
        protocol: null,
        active: false,
      };
      accounts.push(current);
      continue;
    }
    if (!current) continue;
    if (/Active account:\s*true/.test(line)) current.active = true;
    const protocol = /Git operations protocol:\s*(https|ssh)\b/.exec(line);
    if (protocol?.[1] === "ssh" || protocol?.[1] === "https") {
      current.protocol = protocol[1];
    }
  }
  const github = accounts.filter((account) => account.host === "github.com" && account.login);
  const chosen = github.find((account) => account.active) ?? github[0];
  if (!chosen?.login) {
    return { signedIn: false, login: null, protocol: null };
  }
  return { signedIn: true, login: chosen.login, protocol: chosen.protocol };
}

export function parseRemoteNames(text: string): string[] {
  const names: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const name = line.split(/\s+/)[0]?.trim() ?? "";
    if (!isRemoteName(name) || looksLikeSecret(name)) continue;
    if (!names.includes(name)) names.push(name);
  }
  return names;
}

export async function detectAuth(repo?: string): Promise<DetectedAuth> {
  const tools = await locateTools();
  const cwd = repo ?? process.cwd();
  const gh = tools.gh.installed
    ? await runExit("gh", ["auth", "status"], cwd)
    : { code: -1, stdout: "", stderr: "", missing: true };
  const auth = gh.missing
    ? { signedIn: false, login: null, protocol: null }
    : parseGhAuthStatus(`${gh.stdout}\n${gh.stderr}`);
  const installed = {
    gitInstalled: tools.git.installed,
    ghInstalled: tools.gh.installed,
  };
  if (!repo) {
    return { ...auth, ...installed, remotes: [] };
  }
  const listed = tools.git.installed
    ? await runExit("git", ["remote", "-v"], repo)
    : { code: -1, stdout: "", stderr: "", missing: true };
  return {
    ...auth,
    ...installed,
    remotes: listed.code === 0 ? parseRemoteNames(listed.stdout) : [],
  };
}
