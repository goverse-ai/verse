import { describe, expect, it } from "vitest";
import { hubSnapshot, migratePacks, parseHubState, profileFor } from "./hub.js";

const connector = {
  slug: "echo",
  version: 1,
  name: "Echo",
  transport: "stdio" as const,
  command: "node",
  args: [] as string[],
  env: ["ECHO_TOKEN"],
  headerEnv: {},
  root: ".",
};

const git = {
  root: ".",
  prompt: "git",
  skills: [],
  manifest: {
    slug: "git",
    version: 1,
    name: "git",
    description: "Version control",
    model: "auto",
    packs: ["git", "skill"],
    instructions: "bot/instructions.md",
    skills: [],
    context: [],
  },
};

describe("hubSnapshot", () => {
  it("never includes a secret value", () => {
    process.env.ECHO_TOKEN = "super-secret-value";
    const snapshot = hubSnapshot({
      agents: [],
      active: null,
      sharedSkills: [],
      connectors: [connector],
      state: {
        agent: null,
        profiles: {
          git: { packs: ["git"], skills: [], connectors: ["echo"], remoteAgents: [], tools: {} },
        },
      },
      refused: [],
    });
    expect(JSON.stringify(snapshot)).not.toContain("super-secret-value");
    expect(snapshot.connectors[0]?.env).toEqual(["ECHO_TOKEN"]);
    expect(snapshot.connectors[0]?.missing).toEqual([]);
  });

  it("shows the active agent card", () => {
    const snapshot = hubSnapshot({
      agents: [git],
      active: git,
      sharedSkills: [],
      connectors: [],
      state: { agent: "git", profiles: {} },
      refused: [],
    });
    expect(snapshot.card?.model).toBe("auto");
    expect(snapshot.card?.description).toBe("Version control");
    expect(snapshot.card?.packs).toEqual(["git", "skill"]);
    expect(snapshot.templates.some((item) => item.id === "specialist")).toBe(true);
    expect(snapshot.packs.find((pack) => pack.slug === "git")?.enabled).toBe(true);
    expect(snapshot.todos).toEqual([]);
  });

  it("shows the active agent todos", () => {
    const snapshot = hubSnapshot({
      agents: [git],
      active: git,
      sharedSkills: [],
      connectors: [],
      state: { agent: "git", profiles: {} },
      refused: [],
      todos: [{ id: "t1", text: "Read the ask", status: "in_progress" }],
    });
    expect(snapshot.todos).toEqual([{ id: "t1", text: "Read the ask", status: "in_progress" }]);
  });
});

describe("parseHubState", () => {
  it("migrates a host-wide skill list onto the active agent", () => {
    const state = parseHubState({
      agent: "git",
      skills: ["note-taking"],
      connectors: ["echo"],
    });
    expect(state.profiles.git?.skills).toEqual(["note-taking"]);
    expect(state.profiles.git?.connectors).toEqual(["echo"]);
  });

  it("adds memory to an old profile once", () => {
    const state = migratePacks(
      {
        agent: "git",
        profiles: {
          git: { packs: ["git", "skill"], skills: [], connectors: [], remoteAgents: [], tools: {} },
        },
      },
      [
        {
          ...git,
          manifest: { ...git.manifest, packs: ["git", "skill", "memory"] },
        },
      ],
    );
    expect(state.profiles.git?.packs).toEqual(["git", "skill", "memory"]);
    expect(state.packsRev).toBe(3);
    const gitProfile = state.profiles.git;
    if (gitProfile) gitProfile.packs = ["git", "skill"];
    migratePacks(state, [
      {
        ...git,
        manifest: { ...git.manifest, packs: ["git", "skill", "memory"] },
      },
    ]);
    expect(state.profiles.git?.packs).toEqual(["git", "skill"]);
  });
});

describe("profileFor", () => {
  it("keeps a pack subset for that agent", () => {
    const profile = profileFor(
      {
        agent: "git",
        profiles: {
          git: { packs: ["skill"], skills: [], connectors: [], remoteAgents: [], tools: {} },
        },
      },
      git,
    );
    expect(profile.packs).toEqual(["skill"]);
  });
});
