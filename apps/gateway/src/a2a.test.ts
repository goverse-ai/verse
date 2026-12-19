import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import type { HubInfo } from "@verse/shared";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime } from "./runtime.js";

const servers: { close: () => Promise<void> }[] = [];

afterEach(async () => {
  while (servers.length > 0) {
    const server = servers.pop();
    if (server) await server.close();
  }
});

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
        packs: ["skill", "hub", "memory", "todo", "a2a"],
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

async function startCard(): Promise<{ cardUrl: string; close: () => Promise<void> }> {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const address = server.address();
    const port = address && typeof address !== "string" ? address.port : 0;
    if (req.method === "GET" && url.pathname === "/.well-known/agent-card.json") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          name: "Echo",
          description: "Echoes a job.",
          version: "1.0.0",
          supportedInterfaces: [
            {
              url: `http://127.0.0.1:${port}/a2a`,
              protocolBinding: "JSONRPC",
              protocolVersion: "1.0",
            },
          ],
          capabilities: { streaming: false, pushNotifications: false },
          defaultInputModes: ["text/plain"],
          defaultOutputModes: ["text/plain"],
          skills: [{ id: "echo", name: "Echo", description: "Echoes the input.", tags: ["echo"] }],
        }),
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  servers.push({
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  });
  return {
    cardUrl: `http://127.0.0.1:${address.port}/.well-known/agent-card.json`,
    close: async () => undefined,
  };
}

async function startGateway(): Promise<{ base: string }> {
  const root = await mkdtemp(path.join(tmpdir(), "verse-a2a-"));
  const agentsRoot = path.join(root, "agents");
  const skillsRoot = path.join(root, "skills");
  const connectorsRoot = path.join(root, "connectors");
  const remoteAgentsRoot = path.join(root, "remote-agents");
  await mkdir(agentsRoot, { recursive: true });
  await mkdir(skillsRoot, { recursive: true });
  await mkdir(connectorsRoot, { recursive: true });
  await mkdir(remoteAgentsRoot, { recursive: true });
  await seedVerse(agentsRoot);
  const runtime = createRuntime({
    stateRoot: path.join(root, "state"),
    agentsRoot,
    skillsRoot,
    connectorsRoot,
    remoteAgentsRoot,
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
  return { base: `http://127.0.0.1:${address.port}` };
}

describe("gateway a2a", () => {
  it("publishes a Verse Agent Card", async () => {
    const gateway = await startGateway();
    const card = (await (await fetch(`${gateway.base}/.well-known/agent-card.json`)).json()) as {
      name?: string;
      supportedInterfaces?: { url?: string; protocolBinding?: string }[];
    };
    expect(card.name).toBe("verse");
    expect(card.supportedInterfaces?.[0]?.protocolBinding).toBe("JSONRPC");
    expect(card.supportedInterfaces?.[0]?.url).toBe(`${gateway.base}/a2a`);
  });

  it("adds a remote agent from a card URL and lists it on Hub", async () => {
    const fixture = await startCard();
    const gateway = await startGateway();
    const added = (await (
      await fetch(`${gateway.base}/v1/hub/add/remote`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slug: "echo", cardUrl: fixture.cardUrl }),
      })
    ).json()) as { ok: boolean; message?: string };
    expect(added.ok).toBe(true);
    const hub = (await (await fetch(`${gateway.base}/v1/hub`)).json()) as HubInfo;
    expect(hub.remoteAgents.some((agent) => agent.slug === "echo")).toBe(true);
    expect(hub.remoteAgents.find((agent) => agent.slug === "echo")?.skills).toContain("Echo");
    expect(JSON.stringify(hub)).not.toMatch(/api[_-]?key/i);
    const connected = (await (
      await fetch(`${gateway.base}/v1/hub/remote`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slug: "echo", enabled: true }),
      })
    ).json()) as { ok: boolean };
    expect(connected.ok).toBe(true);
    const next = (await (await fetch(`${gateway.base}/v1/hub`)).json()) as HubInfo;
    expect(next.remoteAgents.find((agent) => agent.slug === "echo")?.enabled).toBe(true);
  });

  it("accepts inbound SendMessage and keeps the operator session separate", async () => {
    const gateway = await startGateway();
    const payload = (await (
      await fetch(`${gateway.base}/a2a`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "SendMessage",
          params: {
            message: {
              messageId: "m1",
              role: "ROLE_USER",
              parts: [{ text: "do local work" }],
            },
          },
        }),
      })
    ).json()) as {
      result?: {
        task?: {
          id?: string;
          status?: { state?: string; message?: { parts?: { text?: string }[] } };
        };
      };
    };
    expect(payload.result?.task?.id).toBeTruthy();
    expect(payload.result?.task?.status?.state).toBe("TASK_STATE_FAILED");
    expect(payload.result?.task?.status?.message?.parts?.[0]?.text).toMatch(
      /store|OPENROUTER|turn/i,
    );
    const session = (await (await fetch(`${gateway.base}/v1/session`)).json()) as {
      channelId?: string;
      messages?: unknown[];
    };
    expect(session.channelId).toBe("desktop");
    expect(session.messages ?? []).toEqual([]);
  });
});
