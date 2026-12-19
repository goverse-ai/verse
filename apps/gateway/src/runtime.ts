import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import {
  type AddAgentInput,
  type AddConnectorInput,
  type AddRemoteInput,
  type AddSkillInput,
  discoverAgents,
  type HubAdded,
  type LoadedAgent,
  type LoopEvent,
  mountPacks,
  runTurn,
  type SkillRecord,
  type TodoItem,
  writeAgent,
  writeConnector,
  writeRemoteAgent,
  writeSkill,
} from "@verse/agent-core";
import {
  openStore,
  readStorePreference,
  type SessionRecord,
  type SessionStore,
  STORE_OPTIONS,
  type StoreKind,
  writeStorePreference,
} from "@verse/memory";
import { createLogger, emptyMetrics, type Logger } from "@verse/observe";
import { missingKeyMessage, modelChoice, modelLabel, providerApiKey } from "@verse/providers";
import type { HealthInfo } from "@verse/shared";
import {
  type ConnectorRecord,
  closeBrowser,
  listConnectorTools,
  type RemoteAgentRecord,
} from "@verse/tools";
import type { WebSocketServer } from "ws";
import { handleA2aRpc, inboundCard } from "./a2a-inbound.js";
import { queryTurnId, readJson, send } from "./http.js";
import {
  allowedMcpTools,
  enabledSkills,
  ensureProfile,
  type HubState,
  hubSnapshot,
  loadCatalog,
  migratePacks,
  profileFor,
  readHubState,
  writeHubState,
} from "./hub.js";
import { choiceFor, packsFor, turnPrompt } from "./packs.js";
import { VERSE_LEAD } from "./rules.js";
import { readTodos, type TodoState, writeTodos } from "./todos.js";

const operatorChannel = "desktop";

export type GatewayRuntime = {
  boot: () => Promise<void>;
  handle: (req: IncomingMessage, res: ServerResponse) => Promise<void>;
  attachSockets: (sockets: WebSocketServer) => void;
  shutdown: () => Promise<void>;
};

export function createRuntime(options: {
  stateRoot: string;
  agentsRoot: string;
  skillsRoot: string;
  connectorsRoot: string;
  remoteAgentsRoot?: string;
  loadEnv?: (extra: readonly string[]) => Promise<void>;
}): GatewayRuntime {
  const remoteAgentsRoot =
    options.remoteAgentsRoot ?? path.join(path.dirname(options.connectorsRoot), "remote-agents");
  const pending = new Map<string, (decision: "approve" | "deny") => void>();
  let agents: LoadedAgent[] = [];
  let agentRefused: string[] = [];
  let active: LoadedAgent | null = null;
  let sharedSkills: SkillRecord[] = [];
  let connectors: ConnectorRecord[] = [];
  let remoteAgents: RemoteAgentRecord[] = [];
  let catalogRefused: string[] = [];
  let hub: HubState = { agent: null, profiles: {} };
  let todos: TodoState = {};
  let store: SessionStore | null = null;
  let storeKind: StoreKind | null = null;
  let session: SessionRecord | null = null;
  let busy = false;
  let remoteWait = 0;
  let inboundBusy = false;
  let abort: AbortController | null = null;
  let a2aSession: SessionRecord | null = null;
  const remoteIds = new Map<string, { taskId: string; contextId: string }>();
  let sockets: WebSocketServer | null = null;

  const logSink = async (record: Parameters<SessionStore["appendLog"]>[0]) => {
    if (!store) return;
    await store.appendLog(record);
  };
  const log: Logger = createLogger({ component: "gateway", sink: logSink });

  function emit(event: LoopEvent): void {
    if (!sockets) return;
    const data = JSON.stringify(event);
    for (const client of sockets.clients) {
      if (client.readyState === 1) client.send(data);
    }
  }

  function storeInfo() {
    return {
      kind: storeKind,
      chosen: storeKind !== null,
      options: STORE_OPTIONS,
    };
  }

  async function startStore(kind: StoreKind): Promise<void> {
    if (store) await store.close().catch(() => undefined);
    store = await openStore(kind, options.stateRoot);
    storeKind = kind;
    session = active
      ? await store.openSession({ agentId: active.manifest.slug, channelId: operatorChannel })
      : null;
    log.info("store opened", { kind });
  }

  function currentProfile() {
    return profileFor(hub, active);
  }

  function currentSkills(): SkillRecord[] {
    return enabledSkills(active, sharedSkills, currentProfile().skills);
  }

  function currentPacks(): ReturnType<typeof packsFor> {
    if (!active) return [];
    const profile = currentProfile();
    return packsFor(active, {
      skills: currentSkills,
      connectors: () => connectors,
      enabledConnectors: () => profile.connectors,
      allowedTools: (connector) => allowedMcpTools(profile, connector),
      remoteAgents: () => remoteAgents,
      enabledRemoteAgents: () => profile.remoteAgents,
      rememberRemote: (agent, ids) => {
        remoteIds.set(agent, ids);
      },
      recallRemote: (agent) => remoteIds.get(agent) ?? {},
      onRemoteWait: (waiting) => {
        remoteWait += waiting ? 1 : -1;
        if (remoteWait < 0) remoteWait = 0;
        log.info(waiting ? "a2a outbound start" : "a2a outbound end", {
          agentId: active?.manifest.slug,
        });
      },
      selectedPacks: profile.packs,
      hubRoots: {
        agentsRoot: options.agentsRoot,
        skillsRoot: options.skillsRoot,
        connectorsRoot: options.connectorsRoot,
        remoteAgentsRoot,
      },
      afterHubAdd,
      agentId: () => active?.manifest.slug ?? "",
      listJournal: async () => (store ? store.listJournal() : []),
      listTodos: async (agentId) => todos[agentId] ?? [],
      saveTodos: async (agentId, items) => {
        todos = { ...todos, [agentId]: items };
        await writeTodos(options.stateRoot, todos);
      },
    });
  }

  function pickAgent(wanted: string | null | undefined): LoadedAgent | null {
    const slug = (wanted ?? "").trim();
    if (slug) {
      const found = agents.find((agent) => agent.manifest.slug === slug);
      if (found) return found;
    }
    return agents.find((agent) => agent.manifest.slug === "verse") ?? agents[0] ?? null;
  }

  function activeTodos(): TodoItem[] {
    const slug = active?.manifest.slug;
    return slug ? (todos[slug] ?? []) : [];
  }

  function specialists(): { slug: string; description: string }[] {
    return agents.map((agent) => ({
      slug: agent.manifest.slug,
      description: agent.manifest.description,
    }));
  }

  function connectedRemotes(): { slug: string; description: string }[] {
    const enabled = new Set(currentProfile().remoteAgents);
    return remoteAgents
      .filter((agent) => enabled.has(agent.slug))
      .map((agent) => ({
        slug: agent.slug,
        description: agent.card?.description || agent.name,
      }));
  }

  function inboundHost() {
    return {
      baseUrl: (hostHeader: string | undefined) => {
        const host = hostHeader?.trim() || "127.0.0.1:4777";
        return `http://${host}`;
      },
      runJob: (text: string) => runInboundJob(text),
    };
  }

  async function runInboundJob(text: string): Promise<{ ok: boolean; text: string }> {
    log.info("a2a inbound", { channelId: "a2a" });
    if (!store || !storeKind) return { ok: false, text: "Choose a store first." };
    if ((busy && remoteWait === 0) || inboundBusy) {
      return { ok: false, text: "A turn is already running." };
    }
    if (!active) return { ok: false, text: "No agent package is loaded." };
    const missing = missingKeyMessage();
    const apiKey = missing ? "" : providerApiKey();
    if (!apiKey)
      return { ok: false, text: missing ?? "Set OPENROUTER_API_KEY in apps/gateway/.env.local." };
    inboundBusy = true;
    const nested = busy;
    if (!nested) {
      busy = true;
      abort = new AbortController();
    }
    const agent = active;
    const currentStore = store;
    let reply = "";
    try {
      await refreshAgents();
      await refreshCatalog();
      a2aSession = await currentStore.openSession({
        agentId: agent.manifest.slug,
        channelId: "a2a",
      });
      const skills = currentSkills();
      await runTurn({
        system: await turnPrompt(agent, text, skills, currentProfile().packs, {
          specialists: specialists(),
          todos: activeTodos(),
          remoteAgents: connectedRemotes(),
        }),
        messages: a2aSession.messages,
        userText: text,
        stateRoot: options.stateRoot,
        choice: choiceFor(agent),
        apiKey,
        emit: (event) => {
          if (event.type === "reply") reply = event.text;
          if (event.type === "error") reply = event.message;
          emit(event);
        },
        packs: currentPacks(),
        signal: abort?.signal,
        maxRounds: 16,
        conversationId: a2aSession.sessionId,
        agentId: a2aSession.agentId,
        channelId: a2aSession.channelId,
        writeJournal: (record) => currentStore.appendJournal(record),
        writeTrace: (record) => currentStore.appendTrace(record),
        writeSpan: (record) => currentStore.appendSpan(record),
        log: log.child({ conversationId: a2aSession.sessionId, agentId: a2aSession.agentId }),
        decide: (callId) =>
          new Promise((resolve) => {
            pending.set(callId, resolve);
          }),
      });
      await currentStore.saveSession(a2aSession).catch(() => undefined);
      return { ok: true, text: reply || "The inbound turn finished." };
    } catch (error) {
      return { ok: false, text: error instanceof Error ? error.message : "inbound turn failed" };
    } finally {
      inboundBusy = false;
      if (!nested) {
        abort = null;
        busy = false;
      }
    }
  }

  async function refreshAgents(): Promise<void> {
    const discovered = await discoverAgents(options.agentsRoot, VERSE_LEAD);
    agents = discovered.agents;
    agentRefused = discovered.refused;
    const slug = active?.manifest.slug ?? hub.agent;
    active = pickAgent(slug);
    hub.agent = active?.manifest.slug ?? null;
  }

  async function refreshCatalog(): Promise<void> {
    const catalog = await loadCatalog({
      skillsRoot: options.skillsRoot,
      connectorsRoot: options.connectorsRoot,
      remoteAgentsRoot,
    });
    sharedSkills = catalog.sharedSkills;
    connectors = catalog.connectors;
    remoteAgents = catalog.remoteAgents;
    catalogRefused = catalog.refused;
    const extra = [
      ...connectors.flatMap((connector) => [
        ...connector.env,
        ...Object.values(connector.headerEnv),
      ]),
      ...remoteAgents.flatMap((agent) => [...agent.env, ...Object.values(agent.headerEnv)]),
    ];
    if (options.loadEnv) await options.loadEnv(extra);
  }

  async function afterHubAdd(added: HubAdded): Promise<void> {
    if (added.kind === "agent") {
      await refreshAgents();
      return;
    }
    await refreshCatalog();
    if (added.kind === "remote") return;
    if (added.kind === "skill" && active) {
      const profile = ensureProfile(hub, active);
      profile.skills = [...new Set([...profile.skills, added.id])];
      await writeHubState(options.stateRoot, hub);
    }
  }

  function hubRoots() {
    return {
      agentsRoot: options.agentsRoot,
      skillsRoot: options.skillsRoot,
      connectorsRoot: options.connectorsRoot,
      remoteAgentsRoot,
    };
  }

  function belongsToActive(agentId: string | undefined): boolean {
    if (!active) return true;
    if (!agentId) return true;
    return agentId === active.manifest.slug;
  }

  async function health(): Promise<HealthInfo> {
    const mounted = mountPacks(active ? currentPacks() : []);
    const writable = store ? await store.writable() : false;
    let keyPresent = false;
    try {
      keyPresent = Boolean(providerApiKey());
    } catch {
      keyPresent = false;
    }
    return {
      ok: Boolean(store && writable && active && mounted.packs.length > 0),
      store: {
        chosen: storeKind !== null,
        kind: storeKind,
        writable,
      },
      keyPresent,
      agentLoaded: active !== null,
      packs: mounted.packs.map((pack) => pack.slug),
      busy,
    };
  }

  return {
    async boot() {
      hub = await readHubState(options.stateRoot);
      todos = await readTodos(options.stateRoot);
      await refreshAgents();
      await refreshCatalog();
      migratePacks(hub, agents);
      const wanted = (hub.agent ?? process.env.VERSE_AGENT ?? "verse").trim() || "verse";
      active = pickAgent(wanted);
      hub.agent = active?.manifest.slug ?? null;
      if (active) ensureProfile(hub, active);
      await writeHubState(options.stateRoot, hub);
      const chosen = await readStorePreference(options.stateRoot);
      if (chosen) await startStore(chosen);
      log.info("gateway ready", { agent: active?.manifest.slug ?? null, store: storeKind });
    },
    attachSockets(server) {
      sockets = server;
    },
    async handle(req, res) {
      const started = Date.now();
      if (req.method === "OPTIONS") {
        send(res, 204, {});
        return;
      }
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      try {
        if (req.method === "GET" && url.pathname === "/.well-known/agent-card.json") {
          send(res, 200, inboundCard(req.headers.host, inboundHost()));
          return;
        }
        if (req.method === "POST" && url.pathname === "/a2a") {
          const body = await readJson(req);
          const result = await handleA2aRpc(body, inboundHost());
          send(res, result.status, result.payload);
          return;
        }
        if (req.method === "GET" && url.pathname === "/v1/health") {
          send(res, 200, await health());
          return;
        }
        if (req.method === "GET" && url.pathname === "/v1/hub") {
          await refreshAgents();
          await refreshCatalog();
          if (active) ensureProfile(hub, active);
          send(
            res,
            200,
            hubSnapshot({
              agents,
              active,
              sharedSkills,
              connectors,
              remoteAgents,
              state: hub,
              refused: [...agentRefused, ...catalogRefused],
              sessionId: session?.sessionId ?? null,
              todos: activeTodos(),
            }),
          );
          return;
        }
        if (req.method === "POST" && url.pathname === "/v1/hub/agent") {
          if (busy) {
            send(res, 200, { ok: false, message: "A turn is already running." });
            return;
          }
          const body = (await readJson(req)) as { slug?: unknown };
          if (typeof body.slug !== "string") {
            send(res, 200, { ok: false, message: "slug is required." });
            return;
          }
          const next = agents.find((agent) => agent.manifest.slug === body.slug);
          if (!next) {
            send(res, 200, { ok: false, message: "Unknown agent." });
            return;
          }
          active = next;
          hub.agent = next.manifest.slug;
          ensureProfile(hub, next);
          await writeHubState(options.stateRoot, hub);
          if (store) {
            session = await store.openSession({
              agentId: next.manifest.slug,
              channelId: operatorChannel,
            });
          }
          send(res, 200, { ok: true, agent: next.manifest.slug });
          return;
        }
        if (req.method === "POST" && url.pathname === "/v1/hub/skill") {
          const body = (await readJson(req)) as { name?: unknown; enabled?: unknown };
          if (typeof body.name !== "string" || typeof body.enabled !== "boolean") {
            send(res, 200, { ok: false, message: "name and enabled are required." });
            return;
          }
          if ((active?.skills ?? []).some((skill) => skill.name === body.name)) {
            send(res, 200, { ok: false, message: "Agent skills stay enabled." });
            return;
          }
          if (!sharedSkills.some((skill) => skill.name === body.name)) {
            send(res, 200, { ok: false, message: "Unknown skill." });
            return;
          }
          if (!active) {
            send(res, 200, { ok: false, message: "No agent package is loaded." });
            return;
          }
          const profile = ensureProfile(hub, active);
          profile.skills = body.enabled
            ? [...new Set([...profile.skills, body.name])]
            : profile.skills.filter((name) => name !== body.name);
          await writeHubState(options.stateRoot, hub);
          send(res, 200, { ok: true });
          return;
        }
        if (req.method === "POST" && url.pathname === "/v1/hub/connector") {
          const body = (await readJson(req)) as { slug?: unknown; enabled?: unknown };
          if (typeof body.slug !== "string" || typeof body.enabled !== "boolean") {
            send(res, 200, { ok: false, message: "slug and enabled are required." });
            return;
          }
          if (!connectors.some((connector) => connector.slug === body.slug)) {
            send(res, 200, { ok: false, message: "Unknown connector." });
            return;
          }
          if (!active) {
            send(res, 200, { ok: false, message: "No agent package is loaded." });
            return;
          }
          const profile = ensureProfile(hub, active);
          profile.connectors = body.enabled
            ? [...new Set([...profile.connectors, body.slug])]
            : profile.connectors.filter((slug) => slug !== body.slug);
          await writeHubState(options.stateRoot, hub);
          send(res, 200, { ok: true });
          return;
        }
        if (req.method === "POST" && url.pathname === "/v1/hub/remote") {
          const body = (await readJson(req)) as { slug?: unknown; enabled?: unknown };
          if (typeof body.slug !== "string" || typeof body.enabled !== "boolean") {
            send(res, 200, { ok: false, message: "slug and enabled are required." });
            return;
          }
          if (!remoteAgents.some((agent) => agent.slug === body.slug)) {
            send(res, 200, { ok: false, message: "Unknown remote agent." });
            return;
          }
          if (!active) {
            send(res, 200, { ok: false, message: "No agent package is loaded." });
            return;
          }
          const profile = ensureProfile(hub, active);
          profile.remoteAgents = body.enabled
            ? [...new Set([...profile.remoteAgents, body.slug])]
            : profile.remoteAgents.filter((slug) => slug !== body.slug);
          await writeHubState(options.stateRoot, hub);
          send(res, 200, { ok: true });
          return;
        }
        if (req.method === "POST" && url.pathname === "/v1/hub/pack") {
          const body = (await readJson(req)) as { slug?: unknown; enabled?: unknown };
          if (typeof body.slug !== "string" || typeof body.enabled !== "boolean") {
            send(res, 200, { ok: false, message: "slug and enabled are required." });
            return;
          }
          if (!active) {
            send(res, 200, { ok: false, message: "No agent package is loaded." });
            return;
          }
          if (!active.manifest.packs.includes(body.slug)) {
            send(res, 200, { ok: false, message: "That pack is not on this agent." });
            return;
          }
          const profile = ensureProfile(hub, active);
          const next = body.enabled
            ? [...new Set([...profile.packs, body.slug])]
            : profile.packs.filter((slug) => slug !== body.slug);
          if (next.length === 0) {
            send(res, 200, { ok: false, message: "An agent needs at least one pack." });
            return;
          }
          profile.packs = next;
          await writeHubState(options.stateRoot, hub);
          send(res, 200, { ok: true });
          return;
        }
        if (req.method === "GET" && url.pathname === "/v1/hub/tools") {
          const slug = url.searchParams.get("connector")?.trim() ?? "";
          const connector = connectors.find((item) => item.slug === slug);
          if (!connector) {
            send(res, 200, { ok: false, message: "Unknown connector." });
            return;
          }
          if (!currentProfile().connectors.includes(slug)) {
            send(res, 200, { ok: false, message: "Connect the connector first." });
            return;
          }
          try {
            const listed = await listConnectorTools(connector);
            const allowed = allowedMcpTools(currentProfile(), slug);
            send(res, 200, {
              ok: true,
              tools: listed.map((tool) => ({
                name: tool.name,
                description: tool.description,
                readOnly: tool.readOnly,
                enabled: !allowed || allowed.includes(tool.name),
              })),
            });
          } catch (error) {
            send(res, 200, {
              ok: false,
              message: error instanceof Error ? error.message : "could not list tools",
            });
          }
          return;
        }
        if (req.method === "POST" && url.pathname === "/v1/hub/tool") {
          const body = (await readJson(req)) as {
            connector?: unknown;
            name?: unknown;
            enabled?: unknown;
          };
          if (
            typeof body.connector !== "string" ||
            typeof body.name !== "string" ||
            typeof body.enabled !== "boolean"
          ) {
            send(res, 200, { ok: false, message: "connector, name, and enabled are required." });
            return;
          }
          if (!active) {
            send(res, 200, { ok: false, message: "No agent package is loaded." });
            return;
          }
          const connector = connectors.find((item) => item.slug === body.connector);
          if (!connector) {
            send(res, 200, { ok: false, message: "Unknown connector." });
            return;
          }
          const profile = ensureProfile(hub, active);
          if (!profile.connectors.includes(connector.slug)) {
            send(res, 200, { ok: false, message: "Connect the connector first." });
            return;
          }
          try {
            const listed = (await listConnectorTools(connector)).map((tool) => tool.name);
            if (!listed.includes(body.name)) {
              send(res, 200, { ok: false, message: "Unknown tool." });
              return;
            }
            const current = allowedMcpTools(profile, connector.slug) ?? listed;
            const next = body.enabled
              ? [...new Set([...current, body.name])]
              : current.filter((name) => name !== body.name);
            profile.tools[connector.slug] = next;
            await writeHubState(options.stateRoot, hub);
            send(res, 200, { ok: true });
          } catch (error) {
            send(res, 200, {
              ok: false,
              message: error instanceof Error ? error.message : "could not change the tool",
            });
          }
          return;
        }
        if (req.method === "POST" && url.pathname === "/v1/hub/add/skill") {
          if (busy) {
            send(res, 200, { ok: false, message: "A turn is already running." });
            return;
          }
          const body = (await readJson(req)) as Partial<AddSkillInput>;
          if (
            typeof body.name !== "string" ||
            typeof body.description !== "string" ||
            typeof body.body !== "string"
          ) {
            send(res, 200, { ok: false, message: "name, description, and body are required." });
            return;
          }
          try {
            await writeSkill(hubRoots(), {
              name: body.name,
              description: body.description,
              body: body.body,
            });
            await afterHubAdd({ kind: "skill", id: body.name.trim() });
            send(res, 200, { ok: true, name: body.name.trim() });
          } catch (error) {
            send(res, 200, {
              ok: false,
              message: error instanceof Error ? error.message : "could not add the skill",
            });
          }
          return;
        }
        if (req.method === "POST" && url.pathname === "/v1/hub/add/connector") {
          if (busy) {
            send(res, 200, { ok: false, message: "A turn is already running." });
            return;
          }
          const body = (await readJson(req)) as Partial<AddConnectorInput>;
          if (
            typeof body.slug !== "string" ||
            (body.transport !== "stdio" && body.transport !== "http")
          ) {
            send(res, 200, { ok: false, message: "slug and transport are required." });
            return;
          }
          try {
            await writeConnector(hubRoots(), {
              slug: body.slug,
              name: typeof body.name === "string" ? body.name : undefined,
              transport: body.transport,
              command: typeof body.command === "string" ? body.command : undefined,
              args: Array.isArray(body.args)
                ? body.args.filter((item) => typeof item === "string")
                : undefined,
              url: typeof body.url === "string" ? body.url : undefined,
              env: Array.isArray(body.env)
                ? body.env.filter((item) => typeof item === "string")
                : undefined,
            });
            await afterHubAdd({ kind: "connector", id: body.slug.trim() });
            send(res, 200, { ok: true, slug: body.slug.trim() });
          } catch (error) {
            send(res, 200, {
              ok: false,
              message: error instanceof Error ? error.message : "could not add the connector",
            });
          }
          return;
        }
        if (req.method === "POST" && url.pathname === "/v1/hub/add/remote") {
          if (busy) {
            send(res, 200, { ok: false, message: "A turn is already running." });
            return;
          }
          const body = (await readJson(req)) as Partial<AddRemoteInput>;
          if (typeof body.slug !== "string" || typeof body.cardUrl !== "string") {
            send(res, 200, { ok: false, message: "slug and cardUrl are required." });
            return;
          }
          try {
            await writeRemoteAgent(hubRoots(), {
              slug: body.slug,
              name: typeof body.name === "string" ? body.name : undefined,
              cardUrl: body.cardUrl,
              env: Array.isArray(body.env)
                ? body.env.filter((item) => typeof item === "string")
                : undefined,
            });
            await afterHubAdd({ kind: "remote", id: body.slug.trim() });
            send(res, 200, { ok: true, slug: body.slug.trim() });
          } catch (error) {
            send(res, 200, {
              ok: false,
              message: error instanceof Error ? error.message : "could not add the remote agent",
            });
          }
          return;
        }
        if (req.method === "POST" && url.pathname === "/v1/hub/add/agent") {
          if (busy) {
            send(res, 200, { ok: false, message: "A turn is already running." });
            return;
          }
          const body = (await readJson(req)) as Partial<AddAgentInput>;
          if (typeof body.slug !== "string") {
            send(res, 200, { ok: false, message: "slug is required." });
            return;
          }
          if (typeof body.instructions !== "string" && typeof body.template !== "string") {
            send(res, 200, { ok: false, message: "slug and instructions are required." });
            return;
          }
          try {
            await writeAgent(hubRoots(), {
              slug: body.slug,
              name: typeof body.name === "string" ? body.name : undefined,
              description: typeof body.description === "string" ? body.description : undefined,
              model: typeof body.model === "string" ? body.model : undefined,
              instructions: typeof body.instructions === "string" ? body.instructions : undefined,
              context: typeof body.context === "string" ? body.context : undefined,
              packs: Array.isArray(body.packs)
                ? body.packs.filter((item) => typeof item === "string")
                : undefined,
              template: typeof body.template === "string" ? body.template : undefined,
              skillName: typeof body.skillName === "string" ? body.skillName : undefined,
              skillDescription:
                typeof body.skillDescription === "string" ? body.skillDescription : undefined,
              skillBody: typeof body.skillBody === "string" ? body.skillBody : undefined,
            });
            await afterHubAdd({ kind: "agent", id: body.slug.trim() });
            send(res, 200, { ok: true, slug: body.slug.trim() });
          } catch (error) {
            send(res, 200, {
              ok: false,
              message: error instanceof Error ? error.message : "could not add the agent",
            });
          }
          return;
        }
        if (req.method === "GET" && url.pathname === "/v1/info") {
          const mounted = mountPacks(active ? currentPacks() : []);
          send(res, 200, {
            name: active?.manifest.name ?? "verse",
            model: modelLabel(active ? choiceFor(active) : modelChoice()),
            tools: mounted.tools.length,
            packs: mounted.packs.map((pack) => pack.slug),
            refused: mounted.refused,
            skipped: [...mounted.skipped, ...agentRefused, ...catalogRefused],
            agentId: active?.manifest.slug ?? null,
            sessionId: session?.sessionId ?? null,
            channelId: session?.channelId ?? operatorChannel,
            agents: agents.map((agent) => ({
              slug: agent.manifest.slug,
              name: agent.manifest.name,
            })),
            store: storeKind,
          });
          return;
        }
        if (req.method === "GET" && url.pathname === "/v1/store") {
          send(res, 200, storeInfo());
          return;
        }
        if (req.method === "POST" && url.pathname === "/v1/store") {
          const body = (await readJson(req)) as { kind?: unknown };
          if (body.kind !== "sqlite" && body.kind !== "memory") {
            send(res, 200, { ok: false, message: "Choose sqlite or memory." });
            return;
          }
          await writeStorePreference(options.stateRoot, body.kind);
          await startStore(body.kind);
          send(res, 200, { ok: true, ...storeInfo() });
          return;
        }
        if (req.method === "GET" && url.pathname === "/v1/session") {
          if (!session) {
            send(res, 200, {
              agentId: active?.manifest.slug ?? "git",
              sessionId: "",
              channelId: operatorChannel,
              messages: [],
            });
            return;
          }
          send(res, 200, {
            agentId: session.agentId,
            sessionId: session.sessionId,
            channelId: session.channelId,
            messages: session.messages,
          });
          return;
        }
        if (req.method === "GET" && url.pathname === "/v1/traces") {
          const rows = store ? await store.listTraces(queryTurnId(url)) : [];
          send(
            res,
            200,
            rows.filter((row) => belongsToActive(row.agentId)),
          );
          return;
        }
        if (req.method === "GET" && url.pathname === "/v1/spans") {
          const rows = store ? await store.listSpans(queryTurnId(url)) : [];
          send(
            res,
            200,
            rows.filter((row) => belongsToActive(row.agentId)),
          );
          return;
        }
        if (req.method === "GET" && url.pathname === "/v1/logs") {
          const rows = store ? await store.listLogs(queryTurnId(url)) : [];
          const conversationId = session?.sessionId;
          send(
            res,
            200,
            rows.filter((row) => {
              if (!belongsToActive(row.agentId)) return false;
              if (!conversationId) return true;
              return !row.conversationId || row.conversationId === conversationId;
            }),
          );
          return;
        }
        if (req.method === "GET" && url.pathname === "/v1/metrics") {
          send(
            res,
            200,
            store
              ? await store.metrics({ busy, sockets: sockets?.clients.size ?? 0 })
              : emptyMetrics(storeKind),
          );
          return;
        }
        if (req.method === "POST" && url.pathname === "/v1/turns/stop") {
          abort?.abort();
          for (const [callId, resolve] of pending) {
            pending.delete(callId);
            resolve("deny");
          }
          send(res, 200, { ok: true });
          return;
        }
        if (req.method === "POST" && url.pathname.startsWith("/v1/approvals/")) {
          const callId = decodeURIComponent(url.pathname.slice("/v1/approvals/".length));
          const body = (await readJson(req)) as { decision?: unknown };
          const resolve = pending.get(callId);
          if (!resolve) {
            send(res, 404, { ok: false });
            return;
          }
          pending.delete(callId);
          resolve(body.decision === "approve" ? "approve" : "deny");
          send(res, 200, { ok: true });
          return;
        }
        if (req.method === "POST" && url.pathname === "/v1/turns") {
          if (!store || !storeKind) {
            send(res, 200, { ok: false, message: "Choose a store first." });
            return;
          }
          if (busy) {
            send(res, 200, { ok: false, message: "A turn is already running." });
            return;
          }
          if (!active || !session) {
            send(res, 200, { ok: false, message: "No agent package is loaded." });
            return;
          }
          const body = (await readJson(req)) as { message?: unknown };
          if (typeof body.message !== "string" || body.message.trim() === "") {
            send(res, 200, { ok: false, message: "empty" });
            return;
          }
          const missing = missingKeyMessage();
          const apiKey = missing ? "" : providerApiKey();
          if (!apiKey) {
            emit({
              type: "error",
              turnId: "local",
              message: missing ?? "Set OPENROUTER_API_KEY in apps/gateway/.env.local.",
            });
            send(res, 200, { ok: true });
            return;
          }
          busy = true;
          abort = new AbortController();
          send(res, 200, { ok: true });
          const current = session;
          const agent = active;
          const currentStore = store;
          try {
            await refreshAgents();
            await refreshCatalog();
            const skills = currentSkills();
            await runTurn({
              system: await turnPrompt(agent, body.message.trim(), skills, currentProfile().packs, {
                specialists: specialists(),
                todos: activeTodos(),
                remoteAgents: connectedRemotes(),
              }),
              messages: current.messages,
              userText: body.message.trim(),
              stateRoot: options.stateRoot,
              choice: choiceFor(agent),
              apiKey,
              emit,
              packs: currentPacks(),
              signal: abort.signal,
              maxRounds: 16,
              conversationId: current.sessionId,
              agentId: current.agentId,
              channelId: current.channelId,
              writeJournal: (record) => currentStore.appendJournal(record),
              writeTrace: (record) => currentStore.appendTrace(record),
              writeSpan: (record) => currentStore.appendSpan(record),
              log: log.child({ conversationId: current.sessionId, agentId: current.agentId }),
              decide: (callId) =>
                new Promise((resolve) => {
                  pending.set(callId, resolve);
                }),
            });
          } catch (error) {
            emit({
              type: "error",
              turnId: "local",
              message: error instanceof Error ? error.message : "turn failed",
            });
          } finally {
            await currentStore.saveSession(current).catch(() => undefined);
            abort = null;
            busy = false;
          }
          return;
        }
        send(res, 404, { ok: false });
      } catch (error) {
        send(res, 400, {
          ok: false,
          message: error instanceof Error ? error.message : "bad request",
        });
      } finally {
        if (req.method !== "OPTIONS") {
          log.child({ agentId: active?.manifest.slug }).info("request", {
            method: req.method ?? "GET",
            path: url.pathname,
            durationMs: Date.now() - started,
          });
        }
      }
    },
    async shutdown() {
      abort?.abort();
      for (const resolve of pending.values()) resolve("deny");
      if (store && session) await store.saveSession(session).catch(() => undefined);
      if (store) await store.close().catch(() => undefined);
      await closeBrowser().catch(() => undefined);
    },
  };
}
