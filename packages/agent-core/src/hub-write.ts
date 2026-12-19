import { access, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { AGENT_PACKAGE_VERSION, parseManifest } from "./agents.js";
import { KNOWN_PACKS } from "./packs.js";
import { parseSkillMarkdown, SKILL_NAME } from "./skills.js";
import { templateById } from "./templates.js";

const SLUG = /^[a-z][a-z0-9-]{0,62}$/;
const ENV_NAME = /^[A-Z][A-Z0-9_]{0,63}$/;

export type HubRoots = {
  agentsRoot: string;
  skillsRoot: string;
  connectorsRoot: string;
  remoteAgentsRoot: string;
};

export type AddSkillInput = {
  name: string;
  description: string;
  body: string;
};

export type AddConnectorInput = {
  slug: string;
  name?: string;
  transport: "stdio" | "http";
  command?: string;
  args?: string[];
  url?: string;
  env?: string[];
};

export type AddRemoteInput = {
  slug: string;
  name?: string;
  cardUrl: string;
  env?: string[];
};

export type AddAgentInput = {
  slug: string;
  name?: string;
  description?: string;
  model?: string;
  instructions?: string;
  context?: string;
  packs?: string[];
  template?: string;
  skillName?: string;
  skillDescription?: string;
  skillBody?: string;
};

export async function writeSkill(roots: HubRoots, input: AddSkillInput): Promise<string> {
  const name = input.name.trim();
  if (!SKILL_NAME.test(name)) throw new Error("skill name is not valid");
  const description = input.description.trim();
  const body = input.body.trim();
  if (!description) throw new Error("description is required");
  if (!body) throw new Error("body is required");
  const folder = path.join(roots.skillsRoot, name);
  await refuseIfExists(folder);
  const text = `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\n---\n\n${body}\n`;
  parseSkillMarkdown(text, name);
  await mkdir(folder, { recursive: true });
  await writeFile(path.join(folder, "SKILL.md"), text, "utf8");
  return folder;
}

export async function writeConnector(roots: HubRoots, input: AddConnectorInput): Promise<string> {
  const slug = input.slug.trim();
  if (!SLUG.test(slug)) throw new Error("slug is not valid");
  const env = (input.env ?? []).map((item) => item.trim()).filter(Boolean);
  for (const name of env) {
    if (!ENV_NAME.test(name)) throw new Error(`${name} is not an environment name`);
  }
  const record: Record<string, unknown> = {
    slug,
    version: 1,
    name: (input.name ?? slug).trim() || slug,
    transport: input.transport,
    env,
  };
  if (input.transport === "stdio") {
    const command = (input.command ?? "").trim();
    if (!command) throw new Error("stdio connector needs a command");
    if (command.includes("..")) throw new Error("command path is not valid");
    record.command = command;
    record.args = input.args ?? [];
  } else if (input.transport === "http") {
    const url = (input.url ?? "").trim();
    if (!/^https?:\/\//.test(url)) throw new Error("http connector needs an http or https url");
    record.url = url;
  } else {
    throw new Error("transport must be stdio or http");
  }
  const folder = path.join(roots.connectorsRoot, slug);
  await refuseIfExists(folder);
  await mkdir(folder, { recursive: true });
  await writeFile(
    path.join(folder, "connector.json"),
    `${JSON.stringify(record, null, 2)}\n`,
    "utf8",
  );
  return folder;
}

export async function writeRemoteAgent(roots: HubRoots, input: AddRemoteInput): Promise<string> {
  const slug = input.slug.trim();
  if (!SLUG.test(slug)) throw new Error("slug is not valid");
  const cardUrl = input.cardUrl.trim();
  if (!/^https?:\/\//.test(cardUrl)) throw new Error("cardUrl must be an http or https url");
  const env = (input.env ?? []).map((item) => item.trim()).filter(Boolean);
  for (const name of env) {
    if (!ENV_NAME.test(name)) throw new Error(`${name} is not an environment name`);
  }
  const card = await fetchRemoteCard(cardUrl);
  const record = {
    slug,
    version: 1,
    name: (input.name ?? card.name ?? slug).trim() || slug,
    cardUrl,
    env,
    headerEnv: {},
    card,
  };
  const folder = path.join(roots.remoteAgentsRoot, slug);
  await refuseIfExists(folder);
  await mkdir(folder, { recursive: true });
  await writeFile(path.join(folder, "remote.json"), `${JSON.stringify(record, null, 2)}\n`, "utf8");
  return folder;
}

async function fetchRemoteCard(cardUrl: string): Promise<{
  name: string;
  description: string;
  version: string;
  url: string;
  skills: { id: string; name: string; description: string }[];
}> {
  const url =
    cardUrl.endsWith("/.well-known/agent-card.json") || cardUrl.endsWith(".json")
      ? cardUrl
      : `${cardUrl.replace(/\/$/, "")}/.well-known/agent-card.json`;
  const response = await fetch(url, {
    method: "GET",
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Agent Card returned ${response.status}.`);
  const value = (await response.json()) as Record<string, unknown>;
  const name = typeof value.name === "string" ? value.name.trim() : "";
  if (!name) throw new Error("Agent Card needs a name");
  const interfaces = Array.isArray(value.supportedInterfaces) ? value.supportedInterfaces : [];
  let rpc = "";
  for (const item of interfaces) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    if (row.protocolBinding === "JSONRPC" && typeof row.url === "string") {
      rpc = row.url;
      break;
    }
  }
  if (!rpc && typeof value.url === "string") rpc = value.url;
  if (!rpc) throw new Error("Agent Card needs a JSONRPC interface");
  const skills = Array.isArray(value.skills)
    ? value.skills.flatMap((item) => {
        if (!item || typeof item !== "object" || Array.isArray(item)) return [];
        const row = item as Record<string, unknown>;
        const id = typeof row.id === "string" ? row.id : "";
        const skillName = typeof row.name === "string" ? row.name : id;
        if (!skillName) return [];
        return [
          {
            id: id || skillName,
            name: skillName,
            description: typeof row.description === "string" ? row.description : "",
          },
        ];
      })
    : [];
  return {
    name,
    description: typeof value.description === "string" ? value.description : "",
    version: typeof value.version === "string" ? value.version : "1.0.0",
    url: rpc,
    skills,
  };
}

export async function writeAgent(roots: HubRoots, input: AddAgentInput): Promise<string> {
  const slug = input.slug.trim();
  if (!SLUG.test(slug)) throw new Error("slug is not valid");
  const template = input.template?.trim() ? templateById(input.template) : null;
  const instructions = (input.instructions ?? template?.instructions ?? "").trim();
  if (!instructions) throw new Error("instructions are required");
  const packs = (input.packs ?? template?.packs ?? ["skill", "memory"])
    .map((item) => item.trim())
    .filter(Boolean);
  if (packs.length === 0) throw new Error("packs must list at least one pack");
  for (const pack of packs) {
    if (KNOWN_PACKS[pack] === undefined) throw new Error(`unknown pack ${pack}`);
  }
  const context = (input.context ?? template?.context ?? "").trim();
  const skillName = (input.skillName ?? template?.skill.name ?? "").trim();
  const skillDescription = (input.skillDescription ?? template?.skill.description ?? "").trim();
  const skillBody = (input.skillBody ?? template?.skill.body ?? "").trim();
  const skills: string[] = [];
  if (skillName || skillDescription || skillBody) {
    if (!SKILL_NAME.test(skillName)) throw new Error("skill name is not valid");
    if (!skillDescription) throw new Error("skill description is required");
    if (!skillBody) throw new Error("skill body is required");
    skills.push(`bot/skills/${skillName}`);
  }
  const manifest = {
    slug,
    version: AGENT_PACKAGE_VERSION,
    name: (input.name ?? template?.name ?? slug).trim() || slug,
    description: (input.description ?? template?.description ?? "").trim(),
    model: (input.model ?? template?.model ?? "auto").trim() || "auto",
    packs,
    instructions: "bot/instructions.md",
    skills,
    context: context ? ["bot/context.md"] : [],
  };
  parseManifest(manifest);
  const folder = path.join(roots.agentsRoot, slug);
  await refuseIfExists(folder);
  await mkdir(path.join(folder, "bot"), { recursive: true });
  await writeFile(
    path.join(folder, "agent.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
    "utf8",
  );
  await writeFile(path.join(folder, "bot", "instructions.md"), `${instructions}\n`, "utf8");
  if (context) {
    await writeFile(path.join(folder, "bot", "context.md"), `${context}\n`, "utf8");
  }
  if (skills.length > 0) {
    const skillFolder = path.join(folder, "bot", "skills", skillName);
    const text = `---\nname: ${skillName}\ndescription: ${JSON.stringify(skillDescription)}\n---\n\n${skillBody}\n`;
    parseSkillMarkdown(text, skillName);
    await mkdir(skillFolder, { recursive: true });
    await writeFile(path.join(skillFolder, "SKILL.md"), text, "utf8");
  }
  await writeFile(
    path.join(folder, "package.json"),
    `${JSON.stringify({ name: `@verse/${slug}`, version: "0.1.0", private: true, type: "module" }, null, 2)}\n`,
    "utf8",
  );
  await writeFile(
    path.join(folder, "AGENTS.md"),
    `# ${manifest.name}\n\nThis package is a Verse specialist. The gateway loads \`agent.json\`.\n`,
    "utf8",
  );
  return folder;
}

async function refuseIfExists(folder: string): Promise<void> {
  try {
    await access(folder);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  throw new Error(`${path.basename(folder)} already exists`);
}
