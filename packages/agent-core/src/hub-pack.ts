import { approval, failed, rejected } from "@verse/security";
import type { HostContext, LooseCall, ToolPack } from "@verse/shared";
import {
  type AddAgentInput,
  type AddConnectorInput,
  type AddRemoteInput,
  type AddSkillInput,
  type HubRoots,
  writeAgent,
  writeConnector,
  writeRemoteAgent,
  writeSkill,
} from "./hub-write.js";

const OPERATIONS = ["add_skill", "add_connector", "add_agent", "add_remote"] as const;

export type HubAdded = {
  kind: "skill" | "connector" | "agent" | "remote";
  id: string;
};

export type HubHooks = {
  afterAdd?: (added: HubAdded) => Promise<void>;
};

export function hubPack(roots: HubRoots, hooks: HubHooks = {}): ToolPack {
  return {
    slug: "hub",
    contractVersion: 1,
    tools: [
      {
        type: "function",
        function: {
          name: "hub",
          description:
            "Add a skill, connector, agent, or remote agent to the local hub. operation is add_skill, add_connector, add_agent, or add_remote. Each add waits for a person. Do not pass a secret value.",
          parameters: {
            type: "object",
            properties: {
              operation: { type: "string", enum: [...OPERATIONS] },
              name: { type: "string" },
              description: { type: "string" },
              body: { type: "string" },
              slug: { type: "string" },
              transport: { type: "string", enum: ["stdio", "http"] },
              command: { type: "string" },
              args: { type: "array", items: { type: "string" } },
              url: { type: "string" },
              env: { type: "array", items: { type: "string" } },
              instructions: { type: "string" },
              packs: { type: "array", items: { type: "string" } },
              template: { type: "string" },
              model: { type: "string" },
              context: { type: "string" },
              skillName: { type: "string" },
              skillDescription: { type: "string" },
              skillBody: { type: "string" },
              cardUrl: { type: "string" },
            },
            required: ["operation"],
          },
        },
      },
    ],
    read: () => ({ specialist: "hub", contractVersion: 1 }),
    needsStrongModel: () => true,
    parseCall: (_name, raw) => {
      const parsed = parseHub(raw);
      if (!parsed.ok) return parsed;
      return { ok: true, call: { name: "hub", input: parsed.call }, repos: [] };
    },
    runCall: (call, ctx) => runHub(call, ctx, roots, hooks),
  };
}

type HubCall =
  | ({ operation: "add_skill" } & AddSkillInput)
  | ({ operation: "add_connector" } & AddConnectorInput)
  | ({ operation: "add_agent" } & AddAgentInput)
  | ({ operation: "add_remote" } & AddRemoteInput);

function parseHub(raw: unknown): { ok: true; call: HubCall } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Tool arguments must be an object." };
  }
  const input = raw as Record<string, unknown>;
  if (input.operation === "add_skill") {
    if (typeof input.name !== "string" || typeof input.description !== "string") {
      return { ok: false, error: "name and description are required." };
    }
    if (typeof input.body !== "string") return { ok: false, error: "body is required." };
    return {
      ok: true,
      call: {
        operation: "add_skill",
        name: input.name,
        description: input.description,
        body: input.body,
      },
    };
  }
  if (input.operation === "add_connector") {
    if (typeof input.slug !== "string") return { ok: false, error: "slug is required." };
    if (input.transport !== "stdio" && input.transport !== "http") {
      return { ok: false, error: "transport must be stdio or http." };
    }
    return {
      ok: true,
      call: {
        operation: "add_connector",
        slug: input.slug,
        name: typeof input.name === "string" ? input.name : undefined,
        transport: input.transport,
        command: typeof input.command === "string" ? input.command : undefined,
        args: stringList(input.args),
        url: typeof input.url === "string" ? input.url : undefined,
        env: stringList(input.env),
      },
    };
  }
  if (input.operation === "add_remote") {
    if (typeof input.slug !== "string") return { ok: false, error: "slug is required." };
    if (typeof input.cardUrl !== "string") return { ok: false, error: "cardUrl is required." };
    return {
      ok: true,
      call: {
        operation: "add_remote",
        slug: input.slug,
        name: typeof input.name === "string" ? input.name : undefined,
        cardUrl: input.cardUrl,
        env: stringList(input.env),
      },
    };
  }
  if (input.operation === "add_agent") {
    if (typeof input.slug !== "string") return { ok: false, error: "slug is required." };
    const template = typeof input.template === "string" ? input.template : undefined;
    if (typeof input.instructions !== "string" && !template) {
      return { ok: false, error: "slug and instructions are required." };
    }
    return {
      ok: true,
      call: {
        operation: "add_agent",
        slug: input.slug,
        name: typeof input.name === "string" ? input.name : undefined,
        description: typeof input.description === "string" ? input.description : undefined,
        model: typeof input.model === "string" ? input.model : undefined,
        instructions: typeof input.instructions === "string" ? input.instructions : undefined,
        context: typeof input.context === "string" ? input.context : undefined,
        packs: stringList(input.packs),
        template,
        skillName: typeof input.skillName === "string" ? input.skillName : undefined,
        skillDescription:
          typeof input.skillDescription === "string" ? input.skillDescription : undefined,
        skillBody: typeof input.skillBody === "string" ? input.skillBody : undefined,
      },
    };
  }
  return { ok: false, error: "hub operation is not valid." };
}

async function runHub(
  call: LooseCall,
  ctx: HostContext,
  roots: HubRoots,
  hooks: HubHooks,
): Promise<unknown> {
  const parsed = parseHub(call.input);
  if (!parsed.ok) return rejected(parsed.error);
  if (!ctx.personApproved) {
    return approval(`${parsed.call.operation} waits for Approve. The model cannot approve it.`);
  }
  if (ctx.evalSession) return rejected("eval: command was not executed.");
  try {
    if (parsed.call.operation === "add_skill") {
      await writeSkill(roots, parsed.call);
      await hooks.afterAdd?.({ kind: "skill", id: parsed.call.name.trim() });
      return { ok: true, summary: "added", kind: "skill", name: parsed.call.name.trim() };
    }
    if (parsed.call.operation === "add_connector") {
      await writeConnector(roots, parsed.call);
      await hooks.afterAdd?.({ kind: "connector", id: parsed.call.slug.trim() });
      return { ok: true, summary: "added", kind: "connector", slug: parsed.call.slug.trim() };
    }
    if (parsed.call.operation === "add_remote") {
      await writeRemoteAgent(roots, parsed.call);
      await hooks.afterAdd?.({ kind: "remote", id: parsed.call.slug.trim() });
      return { ok: true, summary: "added", kind: "remote", slug: parsed.call.slug.trim() };
    }
    await writeAgent(roots, parsed.call);
    await hooks.afterAdd?.({ kind: "agent", id: parsed.call.slug.trim() });
    return { ok: true, summary: "added", kind: "agent", slug: parsed.call.slug.trim() };
  } catch (error) {
    return failed(error instanceof Error ? error.message : "The hub add failed.");
  }
}

function stringList(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) return undefined;
  return value.map((item) => String(item));
}
