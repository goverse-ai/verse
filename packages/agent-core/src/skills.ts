import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

export const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type SkillRecord = {
  name: string;
  description: string;
  root: string;
  file: string;
  source: "agent" | "shared";
  body: string;
};

export type SkillCatalog = {
  skills: SkillRecord[];
  refused: string[];
};

const STOP = new Set([
  "about",
  "after",
  "asks",
  "from",
  "that",
  "their",
  "them",
  "then",
  "this",
  "user",
  "when",
  "with",
  "your",
]);

export function parseSkillMarkdown(
  text: string,
  folderName: string,
): { name: string; description: string; body: string } {
  const frontmatter = readFrontmatter(text);
  const name = (frontmatter.name ?? folderName).trim();
  const description = (frontmatter.description ?? "").trim();
  if (!SKILL_NAME.test(name) || name.length > 64) {
    throw new Error(`skill name ${name} is not valid`);
  }
  if (name !== folderName) {
    throw new Error(`skill name ${name} must match the folder`);
  }
  if (!description || description.length > 1024) {
    throw new Error(`skill ${name} needs a description`);
  }
  return { name, description, body: stripFrontmatter(text).trim() };
}

export async function loadSkillPath(agentRoot: string, relative: string): Promise<SkillRecord> {
  const target = safeJoin(agentRoot, relative);
  const info = await stat(target);
  if (info.isDirectory()) {
    return readSkillFolder(target, "agent");
  }
  const text = await readFile(target, "utf8");
  const folderName = skillFolderName(relative);
  const parsed = parseSkillFile(text, folderName);
  return {
    ...parsed,
    root: path.dirname(target),
    file: target,
    source: "agent",
  };
}

export async function discoverSharedSkills(skillsRoot: string): Promise<SkillCatalog> {
  const skills: SkillRecord[] = [];
  const refused: string[] = [];
  let names: string[] = [];
  try {
    names = await readdir(skillsRoot);
  } catch {
    return { skills, refused };
  }
  for (const name of names.sort()) {
    const root = path.join(skillsRoot, name);
    try {
      const info = await stat(root);
      if (!info.isDirectory()) continue;
      const skill = await readSkillFolder(root, "shared");
      if (skill.name !== name) {
        refused.push(`Refused ${name}: skill name must match the folder.`);
        continue;
      }
      if (skills.some((item) => item.name === skill.name)) {
        refused.push(`Refused duplicate skill ${skill.name}.`);
        continue;
      }
      skills.push(skill);
    } catch (error) {
      refused.push(
        `Refused ${name}: ${error instanceof Error ? error.message : "skill is not valid"}.`,
      );
    }
  }
  return { skills, refused };
}

export function skillIndex(skills: readonly SkillRecord[]): string {
  if (skills.length === 0) return "";
  const lines = [
    "Skills list name and description only. Load a skill with skill load before you follow its steps. A skill adds no machine power.",
    ...skills.map((skill) => `- ${skill.name}: ${skill.description}`),
  ];
  return lines.join("\n");
}

export function matchSkills(userText: string, skills: readonly SkillRecord[]): SkillRecord[] {
  const haystack = userText.toLowerCase();
  return skills.filter((skill) => skillMatches(haystack, skill));
}

export async function composeSkillPrompt(
  base: string,
  userText: string,
  skills: readonly SkillRecord[],
): Promise<string> {
  const matched = matchSkills(userText, skills);
  if (matched.length === 0) return base;
  const bodies: string[] = [];
  for (const skill of matched) {
    const body = await readSkillBody(skill);
    if (body) bodies.push(`# skill ${skill.name}\n\n${body}`);
  }
  return [base, ...bodies].join("\n\n");
}

export async function readSkillBody(skill: SkillRecord): Promise<string> {
  const text = await readFile(skill.file, "utf8");
  return stripFrontmatter(text).trim();
}

async function readSkillFolder(root: string, source: "agent" | "shared"): Promise<SkillRecord> {
  const file = path.join(root, "SKILL.md");
  const text = await readFile(file, "utf8");
  const folderName = path.basename(root);
  const parsed = parseSkillMarkdown(text, folderName);
  if (parsed.name !== folderName) {
    throw new Error(`skill name ${parsed.name} must match the folder`);
  }
  return { ...parsed, root, file, source };
}

function parseSkillFile(
  text: string,
  folderName: string,
): { name: string; description: string; body: string } {
  const frontmatter = readFrontmatter(text);
  if (frontmatter.name && frontmatter.description) {
    return parseSkillMarkdown(text, frontmatter.name);
  }
  const description = (frontmatter.description ?? "").trim();
  if (!description) throw new Error(`skill ${folderName} needs a description`);
  const name = SKILL_NAME.test(folderName) ? folderName : folderName.replace(/[^a-z0-9-]/g, "-");
  if (!SKILL_NAME.test(name)) throw new Error(`skill name ${name} is not valid`);
  return { name, description, body: stripFrontmatter(text).trim() };
}

function skillFolderName(relative: string): string {
  const base = path.basename(relative, path.extname(relative));
  return base === "SKILL" ? path.basename(path.dirname(relative)) : base;
}

function skillMatches(haystack: string, skill: SkillRecord): boolean {
  if (haystack.includes(skill.name) || haystack.includes(skill.name.replaceAll("-", " "))) {
    return true;
  }
  const words = skill.description
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 5 && !STOP.has(word));
  return words.some((word) => haystack.includes(word));
}

function readFrontmatter(text: string): Record<string, string> {
  if (!text.startsWith("---\n") && !text.startsWith("---\r\n")) return {};
  const end = text.indexOf("\n---", 3);
  if (end === -1) return {};
  const block = text.slice(text.startsWith("---\r\n") ? 5 : 4, end);
  const fields: Record<string, string> = {};
  for (const line of block.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const cleaned = trimmed.replace(/^##\s*/, "");
    const eq = cleaned.indexOf(":");
    if (eq < 1) continue;
    const key = cleaned.slice(0, eq).trim();
    let value = cleaned.slice(eq + 1).trim();
    if (value.startsWith('"') && value.endsWith('"')) {
      try {
        value = JSON.parse(value) as string;
      } catch {
        value = value.slice(1, -1);
      }
    } else if (value.startsWith("'") && value.endsWith("'")) {
      value = value.slice(1, -1);
    }
    fields[key] = value;
  }
  return fields;
}

function stripFrontmatter(text: string): string {
  if (!text.startsWith("---\n") && !text.startsWith("---\r\n")) return text;
  const end = text.indexOf("\n---", 3);
  if (end === -1) return text;
  return text.slice(end + 4);
}

function safeJoin(root: string, relative: string): string {
  const resolved = path.resolve(root, relative);
  const base = path.resolve(root);
  if (resolved !== base && !resolved.startsWith(base + path.sep)) {
    throw new Error(`path ${relative} leaves the agent folder`);
  }
  return resolved;
}
