import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { ConnectorRecord } from "./connectors.js";
import { mcpPack } from "./mcp.js";

const fixture = path.join(path.dirname(fileURLToPath(import.meta.url)), "mcp-fixture.mjs");

function connector(): ConnectorRecord {
  return {
    slug: "echo",
    version: 1,
    name: "Echo",
    transport: "stdio",
    command: process.execPath,
    args: [fixture],
    env: [],
    headerEnv: {},
    root: path.dirname(fixture),
  };
}

describe("mcpPack", () => {
  it("lists tools from a connected fixture", async () => {
    const pack = mcpPack({
      connectors: () => [connector()],
      enabled: () => ["echo"],
    });
    const parsed = pack.parseCall("mcp", { operation: "tools", connector: "echo" });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const body = (await pack.runCall(parsed.call, {
      stateRoot: process.cwd(),
      personApproved: false,
    })) as { tools?: { name: string }[] };
    expect(body.tools?.map((tool) => tool.name)).toEqual(["echo", "write_note"]);
  });

  it("requires Approve for a write tool", async () => {
    const pack = mcpPack({
      connectors: () => [connector()],
      enabled: () => ["echo"],
    });
    const parsed = pack.parseCall("mcp", {
      operation: "call",
      connector: "echo",
      tool: "write_note",
      arguments: { text: "no" },
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const blocked = (await pack.runCall(parsed.call, {
      stateRoot: process.cwd(),
      personApproved: false,
    })) as { summary?: string };
    expect(blocked.summary).toBe("approval_required");
    const allowed = (await pack.runCall(parsed.call, {
      stateRoot: process.cwd(),
      personApproved: true,
    })) as { summary?: string };
    expect(allowed.summary).toBe("called");
  });

  it("hides a tool the agent turned off", async () => {
    const pack = mcpPack({
      connectors: () => [connector()],
      enabled: () => ["echo"],
      allowedTools: () => ["echo"],
    });
    const listed = pack.parseCall("mcp", { operation: "tools", connector: "echo" });
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    const body = (await pack.runCall(listed.call, {
      stateRoot: process.cwd(),
      personApproved: false,
    })) as { tools?: { name: string }[] };
    expect(body.tools?.map((tool) => tool.name)).toEqual(["echo"]);
    const call = pack.parseCall("mcp", {
      operation: "call",
      connector: "echo",
      tool: "write_note",
    });
    expect(call.ok).toBe(true);
    if (!call.ok) return;
    const blocked = (await pack.runCall(call.call, {
      stateRoot: process.cwd(),
      personApproved: true,
    })) as { summary?: string };
    expect(blocked.summary).toBe("rejected");
  });

  it("does not run a write in an eval session", async () => {
    const pack = mcpPack({
      connectors: () => [connector()],
      enabled: () => ["echo"],
    });
    const parsed = pack.parseCall("mcp", {
      operation: "call",
      connector: "echo",
      tool: "write_note",
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const body = (await pack.runCall(parsed.call, {
      stateRoot: process.cwd(),
      personApproved: true,
      evalSession: true,
    })) as { summary?: string };
    expect(body.summary).toBe("rejected");
  });
});
