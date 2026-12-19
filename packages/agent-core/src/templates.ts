import catalog from "./agent-templates.json" with { type: "json" };
import { KNOWN_PACKS } from "./packs.js";

export type AgentTemplateSkill = {
  name: string;
  description: string;
  body: string;
};

export type AgentTemplate = {
  id: string;
  name: string;
  description: string;
  model: string;
  packs: string[];
  instructions: string;
  context: string;
  skill: AgentTemplateSkill;
};

const ID = /^[a-z][a-z0-9-]{0,62}$/;

export function listAgentTemplates(): AgentTemplate[] {
  if (!Array.isArray(catalog)) throw new Error("agent templates must be a list");
  return catalog.map((item, index) => parseTemplate(item, index));
}

export function templateById(id: string): AgentTemplate {
  const wanted = id.trim();
  const found = listAgentTemplates().find((item) => item.id === wanted);
  if (!found) throw new Error(`unknown template ${wanted}`);
  return found;
}

function parseTemplate(value: unknown, index: number): AgentTemplate {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`template ${index} must be an object`);
  }
  const record = value as Record<string, unknown>;
  const id = typeof record.id === "string" ? record.id.trim() : "";
  if (!ID.test(id)) throw new Error(`template ${index} id is not valid`);
  const packs = Array.isArray(record.packs)
    ? record.packs.filter((item): item is string => typeof item === "string" && item.trim() !== "")
    : [];
  if (packs.length === 0) throw new Error(`template ${id} needs packs`);
  for (const pack of packs) {
    if (KNOWN_PACKS[pack] === undefined) throw new Error(`template ${id} unknown pack ${pack}`);
  }
  const skillRaw =
    record.skill && typeof record.skill === "object" && !Array.isArray(record.skill)
      ? (record.skill as Record<string, unknown>)
      : {};
  return {
    id,
    name: typeof record.name === "string" && record.name.trim() ? record.name.trim() : id,
    description: typeof record.description === "string" ? record.description.trim() : "",
    model: typeof record.model === "string" && record.model.trim() ? record.model.trim() : "auto",
    packs,
    instructions: typeof record.instructions === "string" ? record.instructions : "",
    context: typeof record.context === "string" ? record.context : "",
    skill: {
      name: typeof skillRaw.name === "string" ? skillRaw.name.trim() : "",
      description: typeof skillRaw.description === "string" ? skillRaw.description.trim() : "",
      body: typeof skillRaw.body === "string" ? skillRaw.body.trim() : "",
    },
  };
}
