import { access, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { hubPack } from "./hub-pack.js";

async function roots() {
  const root = await mkdtemp(path.join(tmpdir(), "verse-hub-pack-"));
  return {
    agentsRoot: path.join(root, "agents"),
    skillsRoot: path.join(root, "skills"),
    connectorsRoot: path.join(root, "connectors"),
    remoteAgentsRoot: path.join(root, "remote-agents"),
  };
}

async function exists(target: string): Promise<boolean> {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

describe("hubPack", () => {
  it("does not write without Approve", async () => {
    const hub = await roots();
    const pack = hubPack(hub);
    const parsed = pack.parseCall("hub", {
      operation: "add_skill",
      name: "note-taking",
      description: "Use when the user asks to keep a note.",
      body: "Write the note.",
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const blocked = (await pack.runCall(parsed.call, {
      stateRoot: process.cwd(),
      personApproved: false,
    })) as { summary?: string };
    expect(blocked.summary).toBe("approval_required");
    expect(await exists(path.join(hub.skillsRoot, "note-taking", "SKILL.md"))).toBe(false);
  });

  it("writes after Approve", async () => {
    const hub = await roots();
    const added: string[] = [];
    const pack = hubPack(hub, {
      afterAdd: async (item) => {
        added.push(`${item.kind}:${item.id}`);
      },
    });
    const parsed = pack.parseCall("hub", {
      operation: "add_skill",
      name: "note-taking",
      description: "Use when the user asks to keep a note.",
      body: "Write the note.",
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const allowed = (await pack.runCall(parsed.call, {
      stateRoot: process.cwd(),
      personApproved: true,
    })) as { summary?: string };
    expect(allowed.summary).toBe("added");
    expect(await exists(path.join(hub.skillsRoot, "note-taking", "SKILL.md"))).toBe(true);
    expect(added).toEqual(["skill:note-taking"]);
  });

  it("does not write in an eval session", async () => {
    const hub = await roots();
    const pack = hubPack(hub);
    const parsed = pack.parseCall("hub", {
      operation: "add_agent",
      slug: "notes",
      template: "notes",
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const body = (await pack.runCall(parsed.call, {
      stateRoot: process.cwd(),
      personApproved: true,
      evalSession: true,
    })) as { summary?: string };
    expect(body.summary).toBe("rejected");
    expect(await exists(path.join(hub.agentsRoot, "notes"))).toBe(false);
  });
});
