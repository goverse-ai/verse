import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import type { HubInfo, LogRecord } from "@verse/shared";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type GatewayRuntime } from "./runtime.js";

const servers: { close: () => Promise<void> }[] = [];

afterEach(async () => {
  while (servers.length > 0) {
    const server = servers.pop();
    if (server) await server.close();
  }
});

async function seedAgent(agentsRoot: string): Promise<void> {
  const folder = path.join(agentsRoot, "git");
  await mkdir(path.join(folder, "bot"), { recursive: true });
  await writeFile(
    path.join(folder, "agent.json"),
    `${JSON.stringify(
      {
        slug: "git",
        version: 1,
        name: "git",
        model: "auto",
        packs: ["skill", "hub"],
        instructions: "bot/instructions.md",
        skills: [],
        context: [],
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
  await writeFile(path.join(folder, "bot", "instructions.md"), "Test agent.\n", "utf8");
}

async function seedVerse(agentsRoot: string): Promise<void> {
  const folder = path.join(agentsRoot, "verse");
  await mkdir(path.join(folder, "bot"), { recursive: true });
  await writeFile(
    path.join(folder, "agent.json"),
    `${JSON.stringify(
      {
        slug: "verse",
        version: 1,
        name: "verse",
        description: "Orchestrate local work.",
        model: "auto",
        packs: ["skill", "hub", "memory", "todo"],
        instructions: "bot/instructions.md",
        skills: [],
        context: [],
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
  await writeFile(path.join(folder, "bot", "instructions.md"), "Test manager.\n", "utf8");
}

async function start(extra?: (agentsRoot: string) => Promise<void>): Promise<{
  base: string;
  runtime: GatewayRuntime;
}> {
  const root = await mkdtemp(path.join(tmpdir(), "verse-hub-add-"));
  const agentsRoot = path.join(root, "agents");
  const skillsRoot = path.join(root, "skills");
  const connectorsRoot = path.join(root, "connectors");
  await mkdir(agentsRoot, { recursive: true });
  await mkdir(skillsRoot, { recursive: true });
  await mkdir(connectorsRoot, { recursive: true });
  await seedAgent(agentsRoot);
  if (extra) await extra(agentsRoot);
  const runtime = createRuntime({
    stateRoot: path.join(root, "state"),
    agentsRoot,
    skillsRoot,
    connectorsRoot,
  });
  await runtime.boot();
  const server = createServer((req, res) => {
    void runtime.handle(req, res);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  servers.push({
    close: async () => {
      await runtime.shutdown();
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    },
  });
  return { base: `http://127.0.0.1:${address.port}`, runtime };
}

async function post(
  base: string,
  route: string,
  body: unknown,
): Promise<{ ok: boolean; message?: string }> {
  const response = await fetch(`${base}${route}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return (await response.json()) as { ok: boolean; message?: string };
}

describe("hub add routes", () => {
  it("adds a skill from the form route and enables it", async () => {
    const { base } = await start();
    const added = await post(base, "/v1/hub/add/skill", {
      name: "note-taking",
      description: "Use when the user asks to keep a note.",
      body: "Write the note.",
    });
    expect(added.ok).toBe(true);
    const hub = (await (await fetch(`${base}/v1/hub`)).json()) as HubInfo;
    const skill = hub.skills.find((item) => item.name === "note-taking");
    expect(skill?.enabled).toBe(true);
    expect(JSON.stringify(hub)).not.toMatch(/OPENROUTER_API_KEY|sk-/);
  });

  it("adds a connector and leaves it disconnected", async () => {
    const { base } = await start();
    const added = await post(base, "/v1/hub/add/connector", {
      slug: "echo",
      transport: "stdio",
      command: "node",
      env: ["ECHO_TOKEN"],
    });
    expect(added.ok).toBe(true);
    const hub = (await (await fetch(`${base}/v1/hub`)).json()) as HubInfo;
    const connector = hub.connectors.find((item) => item.slug === "echo");
    expect(connector?.enabled).toBe(false);
    expect(connector?.env).toEqual(["ECHO_TOKEN"]);
  });

  it("adds an agent the hub can switch to", async () => {
    const { base } = await start();
    const added = await post(base, "/v1/hub/add/agent", {
      slug: "scratch",
      template: "specialist",
    });
    expect(added.ok).toBe(true);
    const hub = (await (await fetch(`${base}/v1/hub`)).json()) as HubInfo;
    expect(hub.agents.map((agent) => agent.slug)).toContain("scratch");
    expect(hub.templates.some((item) => item.id === "specialist")).toBe(true);
    expect(hub.card?.description).toBeDefined();
    expect(
      hub.agents.find((agent) => agent.slug === "scratch")?.description.length,
    ).toBeGreaterThan(0);
    const chosen = await post(base, "/v1/hub/agent", { slug: "scratch" });
    expect(chosen.ok).toBe(true);
    const switched = (await (await fetch(`${base}/v1/hub`)).json()) as HubInfo;
    expect(switched.card?.slug).toBe("scratch");
    expect(switched.card?.memory).toBe(true);
    expect(switched.card?.observe).toBe(true);
  });

  it("adds an agent the hub can switch to from instructions", async () => {
    const { base } = await start();
    const added = await post(base, "/v1/hub/add/agent", {
      slug: "notes",
      instructions: "Keep notes when asked.",
      packs: ["skill"],
    });
    expect(added.ok).toBe(true);
    const hub = (await (await fetch(`${base}/v1/hub`)).json()) as HubInfo;
    expect(hub.agents.map((agent) => agent.slug)).toContain("notes");
    const chosen = await post(base, "/v1/hub/agent", { slug: "notes" });
    expect(chosen.ok).toBe(true);
  });

  it("turns off a pack the active agent lists", async () => {
    const { base } = await start();
    const changed = await post(base, "/v1/hub/pack", { slug: "hub", enabled: false });
    expect(changed.ok).toBe(true);
    const hub = (await (await fetch(`${base}/v1/hub`)).json()) as HubInfo;
    expect(hub.packs.find((pack) => pack.slug === "hub")?.enabled).toBe(false);
    expect(hub.packs.find((pack) => pack.slug === "skill")?.enabled).toBe(true);
    expect(hub.card?.packs).toContain("hub");
  });

  it("keeps observe logs on the active agent", async () => {
    const { base } = await start();
    const chosen = await post(base, "/v1/store", { kind: "sqlite" });
    expect(chosen.ok).toBe(true);
    await fetch(`${base}/v1/hub`);
    const gitLogs = (await (await fetch(`${base}/v1/logs`)).json()) as LogRecord[];
    expect(gitLogs.some((row) => row.agentId === "git")).toBe(true);
    expect(gitLogs.some((row) => !row.agentId)).toBe(true);
    const added = await post(base, "/v1/hub/add/agent", {
      slug: "notes",
      template: "notes",
    });
    expect(added.ok).toBe(true);
    const switched = await post(base, "/v1/hub/agent", { slug: "notes" });
    expect(switched.ok).toBe(true);
    await fetch(`${base}/v1/hub`);
    const notesLogs = (await (await fetch(`${base}/v1/logs`)).json()) as LogRecord[];
    expect(notesLogs.some((row) => row.agentId === "notes")).toBe(true);
    expect(notesLogs.some((row) => row.agentId === "git")).toBe(false);
    expect(notesLogs.some((row) => !row.agentId)).toBe(true);
  });

  it("loads verse when Hub has no saved agent", async () => {
    const { base } = await start(seedVerse);
    const hub = (await (await fetch(`${base}/v1/hub`)).json()) as HubInfo;
    expect(hub.agent).toBe("verse");
    expect(hub.agents.map((agent) => agent.slug)).toEqual(expect.arrayContaining(["git", "verse"]));
    expect(hub.todos).toEqual([]);
  });
});
