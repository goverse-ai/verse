import { createServer } from "node:http";
import { describe, expect, it } from "vitest";
import { a2aPack } from "./a2a.js";
import { parseAgentCard, verseAgentCard } from "./a2a-card.js";
import { cancelRemoteTask, getRemoteTask, sendRemoteMessage } from "./a2a-client.js";
import type { RemoteAgentRecord } from "./remote-agents.js";

async function startFixture(): Promise<{ base: string; close: () => Promise<void> }> {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/.well-known/agent-card.json") {
      const address = server.address();
      const port = address && typeof address !== "string" ? address.port : 0;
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
    if (req.method === "POST" && url.pathname === "/a2a") {
      const chunks: Buffer[] = [];
      req.on("data", (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
      req.on("end", () => {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
          id?: unknown;
          method?: string;
          params?: { id?: string; message?: { parts?: { text?: string }[] } };
        };
        const text = body.params?.message?.parts?.[0]?.text ?? "";
        const state = body.method === "CancelTask" ? "TASK_STATE_CANCELED" : "TASK_STATE_COMPLETED";
        const reply =
          body.method === "SendMessage" ? `echo:${text}` : `echo:${body.params?.id ?? "task-1"}`;
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: body.id ?? 1,
            result:
              body.method === "SendMessage"
                ? {
                    task: {
                      id: "task-1",
                      contextId: "ctx-1",
                      status: {
                        state,
                        message: { role: "ROLE_AGENT", parts: [{ text: reply }] },
                      },
                      artifacts: [{ artifactId: "a1", parts: [{ text: reply }] }],
                    },
                  }
                : {
                    id: "task-1",
                    contextId: "ctx-1",
                    status: {
                      state,
                      message: { role: "ROLE_AGENT", parts: [{ text: reply }] },
                    },
                    artifacts: [{ artifactId: "a1", parts: [{ text: reply }] }],
                  },
          }),
        );
      });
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
  return {
    base: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

function record(base: string): RemoteAgentRecord {
  return {
    slug: "echo",
    version: 1,
    name: "Echo",
    cardUrl: `${base}/.well-known/agent-card.json`,
    env: [],
    headerEnv: {},
    card: {
      name: "Echo",
      description: "Echoes a job.",
      version: "1.0.0",
      url: `${base}/a2a`,
      skills: [{ id: "echo", name: "Echo", description: "Echoes the input." }],
    },
    root: ".",
  };
}

describe("a2a client", () => {
  it("reads a card and sends a message", async () => {
    const fixture = await startFixture();
    try {
      const card = parseAgentCard(verseAgentCard(fixture.base));
      expect(card.url).toBe(`${fixture.base}/a2a`);
      const task = await sendRemoteMessage(record(fixture.base), "hello");
      expect(task.state).toBe("TASK_STATE_COMPLETED");
      expect(task.text).toBe("echo:hello");
      const got = await getRemoteTask(record(fixture.base), task.id);
      expect(got.id).toBe("task-1");
      const canceled = await cancelRemoteTask(record(fixture.base), task.id);
      expect(canceled.state).toBe("TASK_STATE_CANCELED");
    } finally {
      await fixture.close();
    }
  });
});

describe("a2a pack", () => {
  it("sends without Approve when the remote agent is connected", async () => {
    const fixture = await startFixture();
    try {
      const pack = a2aPack({
        agents: () => [record(fixture.base)],
        enabled: () => ["echo"],
      });
      const parsed = pack.parseCall("a2a", {
        operation: "send",
        agent: "echo",
        message: "hello",
      });
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;
      const body = (await pack.runCall(parsed.call, {
        stateRoot: process.cwd(),
        personApproved: false,
      })) as { summary?: string; text?: string };
      expect(body.summary).toBe("sent");
      expect(body.text).toBe("echo:hello");
    } finally {
      await fixture.close();
    }
  });

  it("does not hand off without Approve", async () => {
    const pack = a2aPack({
      agents: () => [record("http://127.0.0.1:9")],
      enabled: () => ["echo"],
    });
    const parsed = pack.parseCall("a2a", {
      operation: "handoff",
      agent: "echo",
      message: "hello",
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const body = (await pack.runCall(parsed.call, {
      stateRoot: process.cwd(),
      personApproved: false,
    })) as { summary?: string };
    expect(body.summary).toBe("approval_required");
  });
});
