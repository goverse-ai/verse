import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { KNOWN_PACKS } from "./packs.js";
import { loadSkillPath, type SkillRecord } from "./skills.js";

export const AGENT_PACKAGE_VERSION = 1;

export type AgentManifest = {
  slug: string;
  version: number;
  name: string;
  description: string;
  model: string;
  packs: string[];
  instructions: string;
  skills: string[];
  context: string[];
};

export type LoadedAgent = {
  root: string;
  manifest: AgentManifest;
  prompt: string;
  skills: SkillRecord[];
};

const SLUG = /^[a-z][a-z0-9-]{0,62}$/;
const RELATIVE = /^(?!.*\.\.)[A-Za-z0-9._/-]+$/;

export async function discoverAgents(
  agentsRoot: string,
  lead: string,
): Promise<{
  agents: LoadedAgent[];
  refused: string[];
}> {
  const agents: LoadedAgent[] = [];
  const refused: string[] = [];
  let names: string[] = [];
  try {
    names = await readdir(agentsRoot);
  } catch {
    return { agents, refused: [`No agents folder at ${agentsRoot}.`] };
  }
  for (const name of names.sort()) {
    const root = path.join(agentsRoot, name);
    try {
      const loaded = await loadAgent(root, lead);
      if (!loaded) continue;
      if (loaded.manifest.slug !== name) {
        refused.push(`Refused ${name}: slug must match the folder name.`);
        continue;
      }
      if (agents.some((agent) => agent.manifest.slug === loaded.manifest.slug)) {
        refused.push(`Refused duplicate agent ${loaded.manifest.slug}.`);
        continue;
      }
      agents.push(loaded);
    } catch (error) {
      refused.push(
        `Refused ${name}: ${error instanceof Error ? error.message : "package is not valid"}.`,
      );
    }
  }
  return { agents, refused };
}

export async function loadAgent(root: string, lead: string): Promise<LoadedAgent | null> {
  let text = "";
  try {
    text = await readFile(path.join(root, "agent.json"), "utf8");
  } catch {
    return null;
  }
  const manifest = parseManifest(JSON.parse(text) as unknown);
  const skills = await loadAgentSkills(root, manifest);
  const prompt = await loadAgentPrompt(root, manifest, lead, skills);
  return { root, manifest, prompt, skills };
}

export async function loadAgentSkills(
  root: string,
  manifest: AgentManifest,
): Promise<SkillRecord[]> {
  const skills: SkillRecord[] = [];
  for (const relative of manifest.skills) {
    const skill = await loadSkillPath(root, relative);
    if (skills.some((item) => item.name === skill.name)) {
      throw new Error(`duplicate skill ${skill.name}`);
    }
    skills.push(skill);
  }
  return skills;
}

export async function loadAgentPrompt(
  root: string,
  manifest: AgentManifest,
  lead: string,
  _skills: readonly SkillRecord[] = [],
): Promise<string> {
  const files = [manifest.instructions, ...manifest.context];
  const parts: string[] = [];
  for (const file of files) {
    const text = await readFile(safeJoin(root, file), "utf8");
    parts.push(stripFrontmatter(text).trim());
  }
  return [lead, ...parts.filter((part) => part.length > 0)].join("\n\n");
}

export function parseManifest(value: unknown): AgentManifest {
  if (!value || typeof value !== "object") throw new Error("agent.json must be an object");
  const record = value as Record<string, unknown>;
  const slug = requiredSlug(record.slug);
  const version = record.version;
  if (version !== AGENT_PACKAGE_VERSION) {
    throw new Error(`package version ${String(version)} is not ${AGENT_PACKAGE_VERSION}`);
  }
  const name = typeof record.name === "string" && record.name.trim() ? record.name.trim() : slug;
  const description = typeof record.description === "string" ? record.description.trim() : "";
  const model =
    typeof record.model === "string" && record.model.trim() ? record.model.trim() : "auto";
  const packs = stringList(record.packs, "packs");
  if (packs.length === 0) throw new Error("packs must list at least one pack");
  for (const pack of packs) {
    if (KNOWN_PACKS[pack] === undefined) throw new Error(`unknown pack ${pack}`);
  }
  const instructions = requiredPath(record.instructions, "instructions");
  const skills = pathList(record.skills, "skills");
  const context = pathList(record.context ?? [], "context");
  return {
    slug,
    version: AGENT_PACKAGE_VERSION,
    name,
    description,
    model,
    packs,
    instructions,
    skills,
    context,
  };
}

function requiredSlug(value: unknown): string {
  if (typeof value !== "string" || !SLUG.test(value)) throw new Error("slug is not valid");
  return value;
}

function requiredPath(value: unknown, label: string): string {
  if (typeof value !== "string" || !RELATIVE.test(value)) {
    throw new Error(`${label} path is not valid`);
  }
  return value;
}

function stringList(value: unknown, label: string): string[] {
  if (
    !Array.isArray(value) ||
    value.some((item) => typeof item !== "string" || item.trim() === "")
  ) {
    throw new Error(`${label} must be a list of names`);
  }
  return value.map((item) => String(item).trim());
}

function pathList(value: unknown, label: string): string[] {
  if (!Array.isArray(value)) throw new Error(`${label} must be a list of paths`);
  return value.map((item, index) => requiredPath(item, `${label}[${index}]`));
}

function safeJoin(root: string, relative: string): string {
  const resolved = path.resolve(root, relative);
  const base = path.resolve(root);
  if (resolved !== base && !resolved.startsWith(base + path.sep)) {
    throw new Error(`path ${relative} leaves the agent folder`);
  }
  return resolved;
}

function stripFrontmatter(text: string): string {
  if (!text.startsWith("---\n") && !text.startsWith("---\r\n")) return text;
  const end = text.indexOf("\n---", 3);
  if (end === -1) return text;
  return text.slice(end + 4);
}
