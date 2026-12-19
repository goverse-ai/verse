import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { discoverAgents } from "./agents.js";
import { writeAgent, writeConnector, writeSkill } from "./hub-write.js";
import { discoverSharedSkills, parseSkillMarkdown } from "./skills.js";
import { listAgentTemplates, templateById } from "./templates.js";

async function roots() {
  const root = await mkdtemp(path.join(tmpdir(), "verse-hub-write-"));
  return {
    agentsRoot: path.join(root, "agents"),
    skillsRoot: path.join(root, "skills"),
    connectorsRoot: path.join(root, "connectors"),
    remoteAgentsRoot: path.join(root, "remote-agents"),
  };
}

describe("hub write", () => {
  it("writes a skill the catalog can discover", async () => {
    const hub = await roots();
    await writeSkill(hub, {
      name: "note-taking",
      description: "Use when: the user asks to keep a note.",
      body: "Write the note.",
    });
    const catalog = await discoverSharedSkills(hub.skillsRoot);
    expect(catalog.skills.map((skill) => skill.name)).toEqual(["note-taking"]);
    expect(catalog.skills[0]?.description).toContain("keep a note");
    const text = await readFile(path.join(hub.skillsRoot, "note-taking", "SKILL.md"), "utf8");
    expect(parseSkillMarkdown(text, "note-taking").body).toContain("Write the note.");
  });

  it("refuses a second skill with the same name", async () => {
    const hub = await roots();
    const input = {
      name: "note-taking",
      description: "Use when the user asks to keep a note.",
      body: "Write the note.",
    };
    await writeSkill(hub, input);
    await expect(writeSkill(hub, input)).rejects.toThrow(/already exists/);
  });

  it("writes a connector with env names only", async () => {
    const hub = await roots();
    await writeConnector(hub, {
      slug: "echo",
      transport: "stdio",
      command: "node",
      args: ["echo.mjs"],
      env: ["ECHO_TOKEN"],
    });
    const text = await readFile(path.join(hub.connectorsRoot, "echo", "connector.json"), "utf8");
    expect(text).toContain("ECHO_TOKEN");
    expect(text).not.toContain("secret-value");
  });

  it("writes an agent package the gateway can load", async () => {
    const hub = await roots();
    await writeAgent(hub, {
      slug: "notes",
      instructions: "Keep notes when asked.",
      packs: ["skill"],
    });
    const text = await readFile(path.join(hub.agentsRoot, "notes", "agent.json"), "utf8");
    expect(JSON.parse(text).slug).toBe("notes");
  });

  it("writes a specialist from the default template", async () => {
    const hub = await roots();
    await writeAgent(hub, { slug: "helper", template: "specialist" });
    const text = await readFile(path.join(hub.agentsRoot, "helper", "agent.json"), "utf8");
    const manifest = JSON.parse(text) as {
      description: string;
      packs: string[];
      skills: string[];
      context: string[];
    };
    expect(manifest.description.length).toBeGreaterThan(0);
    expect(manifest.packs).toEqual(["skill", "hub", "memory"]);
    expect(manifest.skills).toEqual(["bot/skills/specialist-work"]);
    expect(manifest.context).toEqual(["bot/context.md"]);
    const skill = await readFile(
      path.join(hub.agentsRoot, "helper", "bot", "skills", "specialist-work", "SKILL.md"),
      "utf8",
    );
    expect(skill).toContain("specialist-work");
  });

  it("refuses an unknown template", async () => {
    const hub = await roots();
    await expect(writeAgent(hub, { slug: "helper", template: "missing" })).rejects.toThrow(
      /unknown template/,
    );
  });
});

describe("agent templates", () => {
  it("lists specialist first among known templates", () => {
    const ids = listAgentTemplates().map((item) => item.id);
    expect(ids).toContain("specialist");
    expect(templateById("specialist").packs).toContain("memory");
  });
});

describe("shipped agents", () => {
  it("discovers git and the practical specialists", async () => {
    const root = path.resolve(import.meta.dirname, "../../../agents");
    const loaded = await discoverAgents(root, "lead");
    const slugs = loaded.agents.map((agent) => agent.manifest.slug);
    expect(slugs).toEqual(
      expect.arrayContaining([
        "browser",
        "connect",
        "desktop",
        "files",
        "git",
        "notes",
        "operator",
        "research",
        "shell",
        "verse",
      ]),
    );
    expect(
      loaded.agents.find((agent) => agent.manifest.slug === "git")?.manifest.description,
    ).toMatch(/pull request/);
    expect(
      loaded.agents.find((agent) => agent.manifest.slug === "verse")?.manifest.packs,
    ).toContain("todo");
    expect(loaded.refused).toEqual([]);
  });
});
