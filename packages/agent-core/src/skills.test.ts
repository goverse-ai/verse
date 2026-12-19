import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadAgent } from "./agents.js";
import { skillPack } from "./skill-pack.js";
import {
  composeSkillPrompt,
  discoverSharedSkills,
  matchSkills,
  parseSkillMarkdown,
  skillIndex,
} from "./skills.js";

const skillText = `---
name: version-control
description: Use when the user asks to clone or commit.
---

# Version control

Secret body step.
`;

describe("skills", () => {
  it("parses Agent Skills frontmatter", () => {
    const parsed = parseSkillMarkdown(skillText, "version-control");
    expect(parsed.description).toMatch(/clone/);
    expect(parsed.body).toContain("Secret body step.");
  });

  it("refuses a name that does not match the folder", () => {
    expect(() => parseSkillMarkdown(skillText, "other")).toThrow(/must match/);
  });

  it("keeps the skill body out of the index", () => {
    const index = skillIndex([
      {
        name: "version-control",
        description: "Use when the user asks to clone or commit.",
        root: ".",
        file: "SKILL.md",
        source: "agent",
        body: "Secret body step.",
      },
    ]);
    expect(index).toContain("version-control");
    expect(index).not.toContain("Secret body step.");
  });

  it("loads a matching skill body for a turn", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "verse-skill-"));
    const folder = path.join(root, "version-control");
    await mkdir(folder);
    await writeFile(path.join(folder, "SKILL.md"), skillText, "utf8");
    const catalog = await discoverSharedSkills(root);
    expect(catalog.skills).toHaveLength(1);
    const prompt = await composeSkillPrompt("lead", "please clone this", catalog.skills);
    expect(prompt).toContain("Secret body step.");
    expect(matchSkills("unrelated weather", catalog.skills)).toEqual([]);
  });

  it("loads the git agent skills without putting bodies in the stored prompt", async () => {
    const loaded = await loadAgent(
      path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../agents/git"),
      "lead",
    );
    expect(loaded?.skills.map((skill) => skill.name)).toEqual([
      "version-control",
      "install-tools",
      "hub-add",
    ]);
    expect(loaded?.prompt).not.toContain("Clone only when the user gives");
  });

  it("loads a skill body through the skill pack", async () => {
    const loaded = await loadAgent(
      path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../agents/git"),
      "lead",
    );
    const pack = skillPack(() => loaded?.skills ?? []);
    const parsed = pack.parseCall("skill", { operation: "load", name: "version-control" });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const body = (await pack.runCall(parsed.call, {
      stateRoot: process.cwd(),
      personApproved: false,
    })) as { body?: string };
    expect(body.body).toContain("Clone only when the user gives");
  });
});
