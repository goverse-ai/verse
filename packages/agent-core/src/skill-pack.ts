import { failed, rejected } from "@verse/security";
import type { HostContext, LooseCall, ToolPack } from "@verse/shared";
import { readSkillBody, type SkillRecord } from "./skills.js";

const OPERATIONS = ["list", "load"] as const;

export function skillPack(skills: () => readonly SkillRecord[]): ToolPack {
  return {
    slug: "skill",
    contractVersion: 1,
    tools: [
      {
        type: "function",
        function: {
          name: "skill",
          description:
            "List enabled skills or load one SKILL.md body. operation is list or load. load needs name. A skill adds no machine power.",
          parameters: {
            type: "object",
            properties: {
              operation: { type: "string", enum: [...OPERATIONS] },
              name: { type: "string" },
            },
            required: ["operation"],
          },
        },
      },
    ],
    read: () => ({ specialist: "skill", contractVersion: 1 }),
    needsStrongModel: () => false,
    parseCall: (_name, raw) => {
      const parsed = parseSkillCall(raw);
      if (!parsed.ok) return parsed;
      return { ok: true, call: { name: "skill", input: parsed.call }, repos: [] };
    },
    runCall: (call, ctx) => runSkill(call, ctx, skills),
  };
}

function parseSkillCall(
  raw: unknown,
):
  | { ok: true; call: { operation: "list" } | { operation: "load"; name: string } }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Tool arguments must be an object." };
  }
  const input = raw as Record<string, unknown>;
  if (input.operation !== "list" && input.operation !== "load") {
    return { ok: false, error: "skill operation is not valid." };
  }
  if (input.operation === "list") return { ok: true, call: { operation: "list" } };
  if (typeof input.name !== "string" || input.name.trim() === "") {
    return { ok: false, error: "name is required." };
  }
  return { ok: true, call: { operation: "load", name: input.name.trim() } };
}

async function runSkill(
  call: LooseCall,
  _ctx: HostContext,
  skills: () => readonly SkillRecord[],
): Promise<unknown> {
  const parsed = parseSkillCall(call.input);
  if (!parsed.ok) return rejected(parsed.error);
  const enabled = skills();
  if (parsed.call.operation === "list") {
    return {
      ok: true,
      summary: "listed",
      skills: enabled.map((skill) => ({ name: skill.name, description: skill.description })),
    };
  }
  const skillName = parsed.call.name;
  const skill = enabled.find((item) => item.name === skillName);
  if (!skill) return rejected(`Skill ${skillName} is not enabled.`);
  try {
    const body = await readSkillBody(skill);
    return { ok: true, summary: "loaded", name: skill.name, body };
  } catch (error) {
    return failed(error instanceof Error ? error.message : "The skill failed to load.");
  }
}
