import {
  composeSkillPrompt,
  type HubAdded,
  type HubRoots,
  hubPack,
  type LoadedAgent,
  memoryPack,
  type SkillRecord,
  skillPack,
  type TodoItem,
  todoPack,
} from "@verse/agent-core";
import { desktopPack } from "@verse/computer-use";
import { gitPack } from "@verse/git";
import type { ModelChoice } from "@verse/providers";
import { modelChoice } from "@verse/providers";
import type { JournalRecord, ToolPack } from "@verse/shared";
import {
  a2aPack,
  browserPack,
  type ConnectorRecord,
  filesystemPack,
  mcpPack,
  type RemoteAgentRecord,
  terminalPack,
} from "@verse/tools";
import { COMPUTER_RULES } from "./rules.js";

export function packsFor(
  agent: LoadedAgent,
  options: {
    skills: () => readonly SkillRecord[];
    connectors: () => readonly ConnectorRecord[];
    enabledConnectors: () => readonly string[];
    allowedTools?: (connector: string) => readonly string[] | null;
    remoteAgents: () => readonly RemoteAgentRecord[];
    enabledRemoteAgents: () => readonly string[];
    rememberRemote?: (agent: string, ids: { taskId: string; contextId: string }) => void;
    recallRemote?: (agent: string) => { taskId?: string; contextId?: string };
    onRemoteWait?: (waiting: boolean) => void;
    selectedPacks: readonly string[];
    hubRoots: HubRoots;
    afterHubAdd?: (added: HubAdded) => Promise<void>;
    agentId: () => string;
    listJournal: () => Promise<JournalRecord[]>;
    listTodos: (agentId: string) => Promise<TodoItem[]>;
    saveTodos: (agentId: string, items: TodoItem[]) => Promise<void>;
  },
): ToolPack[] {
  const catalog: Record<string, () => ToolPack> = {
    git: () => gitPack(),
    filesystem: () => filesystemPack,
    terminal: () => terminalPack,
    browser: () => browserPack,
    desktop: () => desktopPack,
    skill: () => skillPack(options.skills),
    mcp: () =>
      mcpPack({
        connectors: options.connectors,
        enabled: options.enabledConnectors,
        allowedTools: options.allowedTools,
      }),
    hub: () => hubPack(options.hubRoots, { afterAdd: options.afterHubAdd }),
    a2a: () =>
      a2aPack({
        agents: options.remoteAgents,
        enabled: options.enabledRemoteAgents,
        remember: options.rememberRemote,
        recall: options.recallRemote,
        onRemoteWait: options.onRemoteWait,
      }),
    memory: () =>
      memoryPack({
        agentId: options.agentId,
        listJournal: options.listJournal,
      }),
    todo: () =>
      todoPack({
        agentId: options.agentId,
        list: options.listTodos,
        save: options.saveTodos,
      }),
  };
  const allowed = new Set(agent.manifest.packs);
  return options.selectedPacks.flatMap((slug) => {
    if (!allowed.has(slug)) return [];
    const pack = catalog[slug];
    return pack ? [pack()] : [];
  });
}

export function choiceFor(agent: LoadedAgent): ModelChoice {
  const host = modelChoice();
  const pinned = (process.env.VC_MODEL ?? "").trim();
  if (pinned && pinned !== "auto") return host;
  if (agent.manifest.model && agent.manifest.model !== "auto") {
    return { mode: "pinned", id: agent.manifest.model };
  }
  return host;
}

export function rulesFor(
  agent: LoadedAgent,
  skills: readonly SkillRecord[],
  selectedPacks: readonly string[] = agent.manifest.packs,
  extras: {
    specialists?: readonly { slug: string; description: string }[];
    todos?: readonly TodoItem[];
    remoteAgents?: readonly { slug: string; description: string }[];
  } = {},
): string {
  const machine = selectedPacks.filter(
    (slug) =>
      slug !== "git" && slug !== "skill" && slug !== "memory" && slug !== "hub" && slug !== "todo",
  );
  const catalog = skills.map((skill) => `- ${skill.name}: ${skill.description}`).join("\n");
  const skillBlock =
    catalog.length > 0
      ? `Skills list name and description only. Load a skill with skill load before you follow its steps.\n${catalog}`
      : "";
  const specialists = extras.specialists ?? [];
  const specialistBlock =
    specialists.length > 0
      ? `Loaded agents. Name a slug when the person should Use it on Hub. You cannot switch agents.\n${specialists
          .map((item) => `- ${item.slug}: ${item.description || item.slug}`)
          .join("\n")}`
      : "";
  const remoteAgents = extras.remoteAgents ?? [];
  const remoteBlock =
    selectedPacks.includes("a2a") && remoteAgents.length > 0
      ? `Connected remote A2A agents. Send a job with a2a send. The remote agent does its own work. Use a2a handoff only when the person must choose.\n${remoteAgents
          .map((item) => `- ${item.slug}: ${item.description || item.slug}`)
          .join("\n")}`
      : "";
  const todos = extras.todos ?? [];
  const todoBlock = selectedPacks.includes("todo")
    ? todos.length > 0
      ? `Todos for this agent:\n${todos.map((item) => `- [${item.status}] ${item.id}: ${item.text}`).join("\n")}`
      : "Todos for this agent: none."
    : "";
  const base = [agent.prompt, skillBlock, specialistBlock, remoteBlock, todoBlock]
    .filter((part) => part.length > 0)
    .join("\n\n");
  if (machine.length === 0) return base;
  return `${base}\n\n${COMPUTER_RULES}`;
}

export async function turnPrompt(
  agent: LoadedAgent,
  userText: string,
  skills: readonly SkillRecord[],
  selectedPacks: readonly string[] = agent.manifest.packs,
  extras: {
    specialists?: readonly { slug: string; description: string }[];
    todos?: readonly TodoItem[];
    remoteAgents?: readonly { slug: string; description: string }[];
  } = {},
): Promise<string> {
  return composeSkillPrompt(rulesFor(agent, skills, selectedPacks, extras), userText, skills);
}
