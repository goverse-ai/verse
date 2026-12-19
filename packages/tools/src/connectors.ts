import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

export const CONNECTOR_VERSION = 1;
const SLUG = /^[a-z][a-z0-9-]{0,62}$/;
const ENV_NAME = /^[A-Z][A-Z0-9_]{0,63}$/;

export type ConnectorRecord = {
  slug: string;
  version: number;
  name: string;
  transport: "stdio" | "http";
  command?: string;
  args: string[];
  url?: string;
  env: string[];
  headerEnv: Record<string, string>;
  root: string;
};

export type ConnectorCatalog = {
  connectors: ConnectorRecord[];
  refused: string[];
};

export function parseConnector(value: unknown, root: string, folder: string): ConnectorRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("connector.json must be an object");
  }
  const record = value as Record<string, unknown>;
  if (typeof record.slug !== "string" || !SLUG.test(record.slug)) {
    throw new Error("slug is not valid");
  }
  if (record.slug !== folder) throw new Error("slug must match the folder name");
  if (record.version !== CONNECTOR_VERSION) {
    throw new Error(`connector version ${String(record.version)} is not ${CONNECTOR_VERSION}`);
  }
  const name =
    typeof record.name === "string" && record.name.trim() ? record.name.trim() : record.slug;
  if (record.transport !== "stdio" && record.transport !== "http") {
    throw new Error("transport must be stdio or http");
  }
  const env = envNames(record.env);
  const headerEnv = headerEnvNames(record.headerEnv);
  if (record.transport === "stdio") {
    if (typeof record.command !== "string" || record.command.trim() === "") {
      throw new Error("stdio connector needs a command");
    }
    if (record.command.includes("..")) throw new Error("command path is not valid");
    const args = stringList(record.args ?? [], "args");
    return {
      slug: record.slug,
      version: CONNECTOR_VERSION,
      name,
      transport: "stdio",
      command: record.command.trim(),
      args,
      env,
      headerEnv,
      root,
    };
  }
  if (typeof record.url !== "string" || !/^https?:\/\//.test(record.url)) {
    throw new Error("http connector needs an http or https url");
  }
  return {
    slug: record.slug,
    version: CONNECTOR_VERSION,
    name,
    transport: "http",
    args: [],
    url: record.url.trim(),
    env,
    headerEnv,
    root,
  };
}

export async function discoverConnectors(connectorsRoot: string): Promise<ConnectorCatalog> {
  const connectors: ConnectorRecord[] = [];
  const refused: string[] = [];
  let names: string[] = [];
  try {
    names = await readdir(connectorsRoot);
  } catch {
    return { connectors, refused };
  }
  for (const name of names.sort()) {
    const root = path.join(connectorsRoot, name);
    try {
      const info = await stat(root);
      if (!info.isDirectory()) continue;
      const text = await readFile(path.join(root, "connector.json"), "utf8");
      const connector = parseConnector(JSON.parse(text) as unknown, root, name);
      if (connectors.some((item) => item.slug === connector.slug)) {
        refused.push(`Refused duplicate connector ${connector.slug}.`);
        continue;
      }
      connectors.push(connector);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      refused.push(
        `Refused ${name}: ${error instanceof Error ? error.message : "connector is not valid"}.`,
      );
    }
  }
  return { connectors, refused };
}

export function missingEnv(
  connector: ConnectorRecord,
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const names = new Set([...connector.env, ...Object.values(connector.headerEnv)]);
  return [...names].filter((name) => !env[name]);
}

export function connectorPublic(connector: ConnectorRecord, enabled: boolean, env = process.env) {
  return {
    slug: connector.slug,
    name: connector.name,
    version: connector.version,
    transport: connector.transport,
    enabled,
    env: connector.env,
    missing: missingEnv(connector, env),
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

function stringList(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new Error(`${label} must be a list of strings`);
  }
  return value.map((item) => String(item));
}
