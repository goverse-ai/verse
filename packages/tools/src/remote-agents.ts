import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { type A2aCard, fetchAgentCard } from "./a2a-card.js";

export const REMOTE_AGENT_VERSION = 1;
const SLUG = /^[a-z][a-z0-9-]{0,62}$/;
const ENV_NAME = /^[A-Z][A-Z0-9_]{0,63}$/;

export type RemoteAgentRecord = {
  slug: string;
  version: number;
  name: string;
  cardUrl: string;
  env: string[];
  headerEnv: Record<string, string>;
  card: A2aCard | null;
  root: string;
};

export type RemoteAgentCatalog = {
  agents: RemoteAgentRecord[];
  refused: string[];
};

export function parseRemoteAgent(value: unknown, root: string, folder: string): RemoteAgentRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("remote.json must be an object");
  }
  const record = value as Record<string, unknown>;
  if (typeof record.slug !== "string" || !SLUG.test(record.slug)) {
    throw new Error("slug is not valid");
  }
  if (record.slug !== folder) throw new Error("slug must match the folder name");
  if (record.version !== REMOTE_AGENT_VERSION) {
    throw new Error(
      `remote agent version ${String(record.version)} is not ${REMOTE_AGENT_VERSION}`,
    );
  }
  if (typeof record.cardUrl !== "string" || !/^https?:\/\//.test(record.cardUrl)) {
    throw new Error("cardUrl must be an http or https url");
  }
  const name =
    typeof record.name === "string" && record.name.trim() ? record.name.trim() : record.slug;
  return {
    slug: record.slug,
    version: REMOTE_AGENT_VERSION,
    name,
    cardUrl: record.cardUrl.trim(),
    env: envNames(record.env),
    headerEnv: headerEnvNames(record.headerEnv),
    card: parseCachedCard(record.card),
    root,
  };
}

export async function discoverRemoteAgents(remoteRoot: string): Promise<RemoteAgentCatalog> {
  const agents: RemoteAgentRecord[] = [];
  const refused: string[] = [];
  let names: string[] = [];
  try {
    names = await readdir(remoteRoot);
  } catch {
    return { agents, refused };
  }
  for (const name of names.sort()) {
    const root = path.join(remoteRoot, name);
    try {
      const info = await stat(root);
      if (!info.isDirectory()) continue;
      const text = await readFile(path.join(root, "remote.json"), "utf8");
      const agent = parseRemoteAgent(JSON.parse(text) as unknown, root, name);
      if (agents.some((item) => item.slug === agent.slug)) {
        refused.push(`Refused duplicate remote agent ${agent.slug}.`);
        continue;
      }
      agents.push(agent);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      refused.push(
        `Refused ${name}: ${error instanceof Error ? error.message : "remote agent is not valid"}.`,
      );
    }
  }
  return { agents, refused };
}

export function remoteHeaders(
  agent: RemoteAgentRecord,
  env: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const [header, envName] of Object.entries(agent.headerEnv)) {
    const value = env[envName];
    if (value) headers[header] = value;
  }
  return headers;
}

export function missingRemoteEnv(
  agent: RemoteAgentRecord,
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const names = new Set([...agent.env, ...Object.values(agent.headerEnv)]);
  return [...names].filter((name) => !env[name]);
}

export function remotePublic(agent: RemoteAgentRecord, enabled: boolean, env = process.env) {
  return {
    slug: agent.slug,
    name: agent.card?.name || agent.name,
    version: agent.version,
    cardUrl: agent.cardUrl,
    description: agent.card?.description ?? "",
    skills: (agent.card?.skills ?? []).map((skill) => skill.name),
    enabled,
    env: agent.env,
    missing: missingRemoteEnv(agent, env),
  };
}

export async function refreshRemoteCard(agent: RemoteAgentRecord): Promise<A2aCard> {
  return fetchAgentCard(agent.cardUrl, remoteHeaders(agent));
}

function parseCachedCard(value: unknown): A2aCard | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.name !== "string" || typeof record.url !== "string") return null;
  const skills = Array.isArray(record.skills)
    ? record.skills.flatMap((item) => {
        if (!item || typeof item !== "object" || Array.isArray(item)) return [];
        const row = item as Record<string, unknown>;
        const id = typeof row.id === "string" ? row.id : "";
        const name = typeof row.name === "string" ? row.name : id;
        if (!name) return [];
        return [
          {
            id: id || name,
            name,
            description: typeof row.description === "string" ? row.description : "",
          },
        ];
      })
    : [];
  return {
    name: record.name,
    description: typeof record.description === "string" ? record.description : "",
    version: typeof record.version === "string" ? record.version : "1.0.0",
    url: record.url,
    skills,
  };
}

function envNames(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error("env must be a list of names");
  return value.map((item, index) => {
    if (typeof item !== "string" || !ENV_NAME.test(item)) {
      throw new Error(`env[${index}] is not an environment name`);
    }
    return item;
  });
}

function headerEnvNames(value: unknown): Record<string, string> {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("headerEnv must be an object of header to environment name");
  }
  const out: Record<string, string> = {};
  for (const [header, envName] of Object.entries(value as Record<string, unknown>)) {
    if (typeof envName !== "string" || !ENV_NAME.test(envName)) {
      throw new Error(`headerEnv ${header} is not an environment name`);
    }
    out[header] = envName;
  }
  return out;
}
