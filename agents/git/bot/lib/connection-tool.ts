import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  acceptProfile,
  type ConnectionMethod,
  type ConnectionProtocol,
  detectAuth,
  parseStored,
  type StoredConnection,
} from "./connection.js";
import { resolveInsideRoots } from "./policy.js";

export type ConnectionInput =
  | { operation: "read"; repo?: string }
  | { operation: "save"; method: ConnectionMethod; login: string; remote?: string };

export type ConnectionResult = {
  ok: boolean;
  operation: "read" | "save";
  summary: "ready" | "absent" | "unsigned" | "rejected";
  method: ConnectionMethod | null;
  login: string | null;
  remote: string | null;
  signedIn: boolean;
  detectedLogin: string | null;
  detectedProtocol: ConnectionProtocol | null;
  gitInstalled: boolean;
  ghInstalled: boolean;
  remotes: string[];
  detail: string;
};

export type ProfileStore = {
  get(): Promise<unknown>;
  put(value: StoredConnection): Promise<void>;
  delete(): Promise<void>;
};

const REJECTED_DETAIL = "Name a GitHub login. A token is not stored.";

export function fileProfileStore(file: string): ProfileStore {
  return {
    async get() {
      try {
        return JSON.parse(await readFile(file, "utf8")) as unknown;
      } catch {
        return undefined;
      }
    },
    async put(value) {
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, JSON.stringify(value), "utf8");
    },
    async delete() {
      await rm(file, { force: true });
    },
  };
}

export async function runConnection(
  input: ConnectionInput,
  store: ProfileStore,
): Promise<ConnectionResult> {
  if (input.operation === "save") {
    const profile = acceptProfile(input.method, input.login, input.remote ?? "origin");
    if (!profile) {
      return blank("save", "rejected", await detectAuth());
    }
    await store.put(profile);
    return present("save", profile, await detectAuth());
  }

  const repo = input.repo ? resolveInsideRoots(input.repo) : undefined;
  const raw = await store.get();
  const stored = parseStored(raw);
  if (raw !== undefined && !stored) {
    await store.delete();
  }
  const detected = await detectAuth(repo);
  if (!stored) return blank("read", "absent", detected);
  return present("read", stored, detected);
}

function present(
  operation: "read" | "save",
  stored: StoredConnection,
  detected: Awaited<ReturnType<typeof detectAuth>>,
): ConnectionResult {
  const unsigned = !detected.signedIn && stored.method !== "cursor";
  return {
    ok: true,
    operation,
    summary: unsigned ? "unsigned" : "ready",
    method: stored.method,
    login: stored.login,
    remote: stored.remote,
    signedIn: detected.signedIn,
    detectedLogin: detected.login,
    detectedProtocol: detected.protocol,
    gitInstalled: detected.gitInstalled,
    ghInstalled: detected.ghInstalled,
    remotes: detected.remotes,
    detail: "",
  };
}

function blank(
  operation: "read" | "save",
  summary: "absent" | "rejected",
  detected: Awaited<ReturnType<typeof detectAuth>>,
): ConnectionResult {
  return {
    ok: summary === "absent",
    operation,
    summary,
    method: null,
    login: null,
    remote: null,
    signedIn: detected.signedIn,
    detectedLogin: detected.login,
    detectedProtocol: detected.protocol,
    gitInstalled: detected.gitInstalled,
    ghInstalled: detected.ghInstalled,
    remotes: detected.remotes,
    detail: summary === "rejected" ? REJECTED_DETAIL : "",
  };
}
