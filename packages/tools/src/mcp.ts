import { approval, failed, rejected } from "@verse/security";
import type { HostContext, LooseCall, ToolPack } from "@verse/shared";
import { type ConnectorRecord, missingEnv } from "./connectors.js";
import { callConnectorTool, listConnectorTools, type McpTool } from "./mcp-client.js";

const OPERATIONS = ["connectors", "tools", "call"] as const;
const TOOL_CAP = 32;

export type McpHost = {
  connectors: () => readonly ConnectorRecord[];
  enabled: () => readonly string[];
  allowedTools?: (connector: string) => readonly string[] | null;
};

export function mcpPack(host: McpHost): ToolPack {
  return {
    slug: "mcp",
    contractVersion: 1,
    tools: [
      {
        type: "function",
        function: {
          name: "mcp",
          description:
            "List connected MCP connectors, list their tools, or call one tool. operation is connectors, tools, or call. call needs connector, tool, and optional arguments. A write or a tool that is not read-only waits for a person.",
          parameters: {
            type: "object",
            properties: {
              operation: { type: "string", enum: [...OPERATIONS] },
              connector: { type: "string" },
              tool: { type: "string" },
              arguments: { type: "object" },
            },
            required: ["operation"],
          },
        },
      },
    ],
    read: () => ({ specialist: "mcp", contractVersion: 1 }),
    needsStrongModel: (call) => operationName(call) === "call",
    parseCall: (_name, raw) => {
      const parsed = parseMcp(raw);
      if (!parsed.ok) return parsed;
      return { ok: true, call: { name: "mcp", input: parsed.call }, repos: [] };
    },
    runCall: (call, ctx) => runMcp(call, ctx, host),
  };
}

type McpCall =
  | { operation: "connectors" }
  | { operation: "tools"; connector: string }
  | { operation: "call"; connector: string; tool: string; arguments: unknown };

function parseMcp(raw: unknown): { ok: true; call: McpCall } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Tool arguments must be an object." };
  }
  const input = raw as Record<string, unknown>;
  if (input.operation === "connectors") return { ok: true, call: { operation: "connectors" } };
  if (input.operation !== "tools" && input.operation !== "call") {
    return { ok: false, error: "mcp operation is not valid." };
  }
  if (typeof input.connector !== "string" || input.connector.trim() === "") {
    return { ok: false, error: "connector is required." };
  }
  if (input.operation === "tools") {
    return { ok: true, call: { operation: "tools", connector: input.connector.trim() } };
  }
  if (typeof input.tool !== "string" || input.tool.trim() === "") {
    return { ok: false, error: "tool is required." };
  }
  return {
    ok: true,
    call: {
      operation: "call",
      connector: input.connector.trim(),
      tool: input.tool.trim(),
      arguments: input.arguments ?? {},
    },
  };
}

async function runMcp(call: LooseCall, ctx: HostContext, host: McpHost): Promise<unknown> {
  const parsed = parseMcp(call.input);
  if (!parsed.ok) return rejected(parsed.error);
  const enabled = enabledConnectors(host);
  if (parsed.call.operation === "connectors") {
    return {
      ok: true,
      summary: "listed",
      connectors: enabled.map((item) => ({ slug: item.slug, name: item.name })),
    };
  }
  const mcpCall = parsed.call;
  const connector = enabled.find((item) => item.slug === mcpCall.connector);
  if (!connector) return rejected(`Connector ${mcpCall.connector} is not connected.`);
  const missing = missingEnv(connector);
  if (missing.length > 0) {
    return rejected(`Connector ${connector.slug} is missing ${missing.join(", ")}.`);
  }
  try {
    if (mcpCall.operation === "tools") {
      const tools = cap(filterTools(await listConnectorTools(connector), host, connector.slug));
      return { ok: true, summary: "listed", connector: connector.slug, tools };
    }
    const tools = cap(filterTools(await listConnectorTools(connector), host, connector.slug));
    const tool = tools.find((item) => item.name === mcpCall.tool);
    if (!tool) return rejected(`Unknown tool ${mcpCall.tool}.`);
    if (!tool.readOnly && !ctx.personApproved) {
      return approval(`${tool.name} waits for Approve. The model cannot approve it.`);
    }
    if (!tool.readOnly && ctx.evalSession) {
      return rejected("eval: command was not executed.");
    }
    const result = await callConnectorTool(connector, tool.name, mcpCall.arguments);
    return { ok: true, summary: "called", connector: connector.slug, tool: tool.name, result };
  } catch (error) {
    return failed(error instanceof Error ? error.message : "The MCP call failed.");
  }
}

function enabledConnectors(host: McpHost): ConnectorRecord[] {
  const enabled = new Set(host.enabled());
  return host.connectors().filter((item) => enabled.has(item.slug));
}

function filterTools(tools: McpTool[], host: McpHost, connector: string): McpTool[] {
  const allowed = host.allowedTools?.(connector) ?? null;
  if (!allowed) return tools;
  const names = new Set(allowed);
  return tools.filter((tool) => names.has(tool.name));
}

function cap(tools: McpTool[]): McpTool[] {
  return tools.slice(0, TOOL_CAP);
}

function operationName(call: LooseCall): string {
  if (!call.input || typeof call.input !== "object") return "";
  const operation = (call.input as { operation?: unknown }).operation;
  return typeof operation === "string" ? operation : "";
}
