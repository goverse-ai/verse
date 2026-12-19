import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  discoverSharedSkills,
  KNOWN_PACKS,
  type LoadedAgent,
  listAgentTemplates,
  type SkillRecord,
  type TodoItem,
} from "@verse/agent-core";
import {
  type ConnectorRecord,
  connectorPublic,
  discoverConnectors,
  discoverRemoteAgents,
  type RemoteAgentRecord,
  remotePublic,
} from "@verse/tools";

export type AgentProfile = {
  packs: string[];
  skills: string[];
  connectors: string[];
  remoteAgents: string[];
  tools: Record<string, string[]>;
};

export type HubState = {
  agent: string | null;
  profiles: Record<string, AgentProfile>;
  packsRev?: number;
};

export const HUB_PACKS_REV = 3;

export type HubAgentCard = {
  slug: string;
  name: string;
  description: string;
  model: string;
  packs: string[];
  skills: string[];
  context: string[];
  connectors: string[];
  sessionId: string | null;
  memory: boolean;
  observe: boolean;
};

export type HubSnapshot = {
  agent: string | null;
  agents: HubAgentCard[];
  card: HubAgentCard | null;
  skills: {
    name: string;
    description: string;
    source: "agent" | "shared";
    enabled: boolean;
  }[];
  packs: { slug: string; version: number; allowed: boolean; enabled: boolean }[];
  connectors: (ReturnType<typeof connectorPublic> & { tools: string[] | null })[];
  remoteAgents: ReturnType<typeof remotePublic>[];
  templates: ReturnType<typeof listAgentTemplates>;
  todos: TodoItem[];
  refused: string[];
};

export async function readHubState(stateRoot: string): Promise<HubState> {
  try {
    const text = await readFile(path.join(stateRoot, "hub.json"), "utf8");
    return parseHubState(JSON.parse(text) as unknown);
  } catch {
    return { agent: null, profiles: {} };
  }
}

export function parseHubState(value: unknown): HubState {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { agent: null, profiles: {} };
  }
  const record = value as Record<string, unknown>;
  const agent = typeof record.agent === "string" ? record.agent : null;
  const packsRev = typeof record.packsRev === "number" ? record.packsRev : undefined;
  if (record.profiles && typeof record.profiles === "object" && !Array.isArray(record.profiles)) {
    const profiles: Record<string, AgentProfile> = {};
    for (const [slug, profile] of Object.entries(record.profiles as Record<string, unknown>)) {
      profiles[slug] = parseProfile(profile);
    }
    return { agent, profiles, packsRev };
  }
  const profiles: Record<string, AgentProfile> = {};
  if (agent) {
    profiles[agent] = {
      packs: [],
      skills: stringList(record.skills),
      connectors: stringList(record.connectors),
      remoteAgents: stringList(record.remoteAgents),
      tools: {},
    };
  }
  return { agent, profiles, packsRev };
}

export function migratePacks(state: HubState, agents: LoadedAgent[]): HubState {
  if ((state.packsRev ?? 1) >= HUB_PACKS_REV) return state;
  for (const agent of agents) {
    const profile = state.profiles[agent.manifest.slug];
    if (!profile) continue;
    if (agent.manifest.packs.includes("memory") && !profile.packs.includes("memory")) {
      profile.packs = [...profile.packs, "memory"];
    }
    if (agent.manifest.packs.includes("a2a") && !profile.packs.includes("a2a")) {
      profile.packs = [...profile.packs, "a2a"];
    }
    if (!profile.remoteAgents) profile.remoteAgents = [];
  }
  state.packsRev = HUB_PACKS_REV;
  return state;
}

export async function writeHubState(stateRoot: string, state: HubState): Promise<void> {
  await mkdir(stateRoot, { recursive: true });
  await writeFile(path.join(stateRoot, "hub.json"), `${JSON.stringify(state, null, 2)}\n`, "utf8");
}

export function defaultProfile(agent: LoadedAgent): AgentProfile {
  return {
    packs: [...agent.manifest.packs],
    skills: [],
    connectors: [],
    remoteAgents: [],
    tools: {},
  };
}

export function profileFor(state: HubState, agent: LoadedAgent | null): AgentProfile {
  if (!agent) return { packs: [], skills: [], connectors: [], remoteAgents: [], tools: {} };
  const stored = state.profiles[agent.manifest.slug];
  if (!stored) return defaultProfile(agent);
  const allowed = new Set(agent.manifest.packs);
  const packs = stored.packs.filter((pack) => allowed.has(pack));
  return {
    packs: packs.length > 0 ? packs : [...agent.manifest.packs],
    skills: stored.skills,
    connectors: stored.connectors,
    remoteAgents: stored.remoteAgents ?? [],
    tools: stored.tools,
  };
}

export function ensureProfile(state: HubState, agent: LoadedAgent): AgentProfile {
  const profile = profileFor(state, agent);
  state.profiles[agent.manifest.slug] = profile;
  return profile;
}

export async function loadCatalog(options: {
  skillsRoot: string;
  connectorsRoot: string;
  remoteAgentsRoot: string;
}): Promise<{
  sharedSkills: SkillRecord[];
  connectors: ConnectorRecord[];
  remoteAgents: RemoteAgentRecord[];
  refused: string[];
}> {
  const skills = await discoverSharedSkills(options.skillsRoot);
  const connectors = await discoverConnectors(options.connectorsRoot);
  const remoteAgents = await discoverRemoteAgents(options.remoteAgentsRoot);
  return {
    sharedSkills: skills.skills,
    connectors: connectors.connectors,
    remoteAgents: remoteAgents.agents,
    refused: [...skills.refused, ...connectors.refused, ...remoteAgents.refused],
  };
}

export function enabledSkills(
  agent: LoadedAgent | null,
  shared: readonly SkillRecord[],
  enabledShared: readonly string[],
): SkillRecord[] {
  const local = agent?.skills ?? [];
  const extra = shared.filter((skill) => enabledShared.includes(skill.name));
  const names = new Set(local.map((skill) => skill.name));
  return [...local, ...extra.filter((skill) => !names.has(skill.name))];
}

export function allowedMcpTools(
  profile: AgentProfile,
  connector: string,
): readonly string[] | null {
  if (!Object.hasOwn(profile.tools, connector)) return null;
  return profile.tools[connector] ?? [];
}

export function agentCard(
  agent: LoadedAgent,
  extras: { connectors?: string[]; sessionId?: string | null } = {},
): HubAgentCard {
  return {
    slug: agent.manifest.slug,
    name: agent.manifest.name,
    description: agent.manifest.description,
    model: agent.manifest.model,
    packs: agent.manifest.packs,
    skills: agent.skills.map((skill) => skill.name),
    context: agent.manifest.context,
    connectors: extras.connectors ?? [],
    sessionId: extras.sessionId ?? null,
    memory: agent.manifest.packs.includes("memory"),
    observe: true,
  };
}

export function hubSnapshot(input: {
  agents: LoadedAgent[];
  active: LoadedAgent | null;
  sharedSkills: SkillRecord[];
  connectors: ConnectorRecord[];
  remoteAgents?: RemoteAgentRecord[];
  state: HubState;
  refused: string[];
  sessionId?: string | null;
  todos?: TodoItem[];
}): HubSnapshot {
  const profile = profileFor(input.state, input.active);
  const enabled = new Set(
    enabledSkills(input.active, input.sharedSkills, profile.skills).map((skill) => skill.name),
  );
  const skills = [
    ...(input.active?.skills ?? []).map((skill) => ({
      name: skill.name,
      description: skill.description,
      source: skill.source,
      enabled: true,
    })),
    ...input.sharedSkills
      .filter((skill) => !(input.active?.skills ?? []).some((item) => item.name === skill.name))
      .map((skill) => ({
        name: skill.name,
        description: skill.description,
        source: skill.source,
        enabled: enabled.has(skill.name),
      })),
  ];
  const allowed = new Set(input.active?.manifest.packs ?? []);
  const selected = new Set(profile.packs);
  return {
    agent: input.active?.manifest.slug ?? null,
    agents: input.agents.map((agent) => agentCard(agent)),
    card: input.active
      ? agentCard(input.active, {
          connectors: profile.connectors,
          sessionId: input.sessionId ?? null,
        })
      : null,
    skills,
    packs: Object.entries(KNOWN_PACKS).map(([slug, version]) => ({
      slug,
      version,
      allowed: allowed.has(slug),
      enabled: allowed.has(slug) && selected.has(slug),
    })),
    connectors: input.connectors.map((connector) => ({
      ...connectorPublic(connector, profile.connectors.includes(connector.slug)),
      tools: allowedMcpTools(profile, connector.slug)
        ? [...(profile.tools[connector.slug] ?? [])]
        : null,
    })),
    remoteAgents: (input.remoteAgents ?? []).map((agent) =>
      remotePublic(agent, profile.remoteAgents.includes(agent.slug)),
    ),
    templates: listAgentTemplates(),
    todos: input.todos ?? [],
    refused: input.refused,
  };
}

function parseProfile(value: unknown): AgentProfile {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { packs: [], skills: [], connectors: [], remoteAgents: [], tools: {} };
  }
  const record = value as Record<string, unknown>;
  return {
    packs: stringList(record.packs),
    skills: stringList(record.skills),
    connectors: stringList(record.connectors),
    remoteAgents: stringList(record.remoteAgents),
    tools: toolMap(record.tools),
  };
}

function toolMap(value: unknown): Record<string, string[]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, string[]> = {};
  for (const [slug, tools] of Object.entries(value as Record<string, unknown>)) {
    out[slug] = stringList(tools);
  }
  return out;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim() !== "");
}
