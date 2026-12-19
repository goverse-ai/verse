export type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type ChatMessage =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export type LoopEvent =
  | { type: "delta"; turnId: string; text: string }
  | { type: "reply"; turnId: string; text: string }
  | { type: "tool"; turnId: string; name: string }
  | { type: "tool_result"; turnId: string; text: string; isError: boolean }
  | { type: "approval"; turnId: string; callId: string; toolName: string; args: unknown }
  | { type: "error"; turnId: string; message: string }
  | { type: "done"; turnId: string };

export type ToolDefinition = {
  type: string;
  function: {
    name: string;
    description: string;
    parameters: object;
  };
};

export type LooseCall = { name: string; input: unknown };

export type ParseResult =
  { ok: true; call: LooseCall; repos: string[] } | { ok: false; error: string };

export type HostContext = {
  stateRoot: string;
  personApproved: boolean;
  evalSession?: boolean;
};

export type ToolPack = {
  slug: string;
  contractVersion: number;
  tools: readonly ToolDefinition[];
  read: () => { specialist: string; contractVersion: number };
  needsStrongModel: (call: LooseCall) => boolean;
  parseCall: (name: string, raw: unknown) => ParseResult;
  runCall: (call: LooseCall, ctx: HostContext) => Promise<unknown>;
};

export type AgentInfo = {
  name: string;
  model: string;
  tools: number;
  packs: string[];
  refused: string | null;
  skipped: string[];
  agentId?: string;
  sessionId?: string;
  channelId?: string;
  agents?: { slug: string; name: string }[];
  store?: string | null;
};

export type StoreKind = "sqlite" | "memory";

export type StoreOption = {
  kind: StoreKind | "postgres";
  label: string;
  detail: string;
  available: boolean;
  recommended?: boolean;
};

export type StoreInfo = {
  kind: StoreKind | null;
  chosen: boolean;
  options: StoreOption[];
};

export type SessionHistory = {
  agentId: string;
  sessionId: string;
  channelId: string;
  messages: ChatMessage[];
};

export type TokenUsage = {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
};

export type TraceRecord = {
  turnId: string;
  agentId?: string;
  sessionId?: string;
  kind: "model" | "tool";
  provider?: string;
  model?: string;
  toolName?: string;
  startedAt: string;
  durationMs: number;
  status: "ok" | "error";
  usage?: TokenUsage;
};

export type SpanKind = "turn" | "model" | "tool" | "approval";

export type SpanRecord = {
  spanId: string;
  parentSpanId?: string;
  turnId: string;
  conversationId?: string;
  agentId?: string;
  kind: SpanKind;
  name: string;
  startedAt: string;
  durationMs: number;
  status: "ok" | "error";
  provider?: string;
  model?: string;
  toolName?: string;
  usage?: TokenUsage;
  debug?: {
    input?: string;
    output?: string;
  };
};

export type LogLevel = "debug" | "info" | "warn" | "error";

export type LogRecord = {
  ts: string;
  level: LogLevel;
  component: string;
  msg: string;
  conversationId?: string;
  turnId?: string;
  spanId?: string;
  agentId?: string;
  fields?: Record<string, unknown>;
};

export type JournalRecord = {
  sessionId: string;
  conversationId?: string;
  agentId?: string;
  channelId?: string;
  userMessage: string;
  result: string;
  toolNames: string[];
  status: "completed" | "failed";
};

export type LatencySnapshot = {
  p50: number;
  p95: number;
  max: number;
};

export type MetricSnapshot = {
  turns: number;
  modelCalls: number;
  toolCalls: number;
  errors: number;
  approvals: number;
  denials: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  modelLatencyMs: LatencySnapshot;
  toolLatencyMs: LatencySnapshot;
  busy: boolean;
  sockets: number;
  store: string | null;
};

export type HealthInfo = {
  ok: boolean;
  store: {
    chosen: boolean;
    kind: StoreKind | null;
    writable: boolean;
  };
  keyPresent: boolean;
  agentLoaded: boolean;
  packs: string[];
  busy: boolean;
};

export type HubSkill = {
  name: string;
  description: string;
  source: "agent" | "shared";
  enabled: boolean;
};

export type HubPack = {
  slug: string;
  version: number;
  allowed: boolean;
  enabled: boolean;
};

export type HubConnector = {
  slug: string;
  name: string;
  version: number;
  transport: "stdio" | "http";
  enabled: boolean;
  env: string[];
  missing: string[];
  tools: string[] | null;
};

export type HubRemoteAgent = {
  slug: string;
  name: string;
  version: number;
  cardUrl: string;
  description: string;
  skills: string[];
  enabled: boolean;
  env: string[];
  missing: string[];
};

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

export type HubTodo = {
  id: string;
  text: string;
  status: "pending" | "in_progress" | "done" | "cancelled";
};

export type HubTemplate = {
  id: string;
  name: string;
  description: string;
  model: string;
  packs: string[];
  instructions: string;
  context: string;
  skill: { name: string; description: string; body: string };
};

export type HubTool = {
  name: string;
  description: string;
  readOnly: boolean;
  enabled: boolean;
};

export type HubInfo = {
  agent: string | null;
  agents: HubAgentCard[];
  card: HubAgentCard | null;
  skills: HubSkill[];
  packs: HubPack[];
  connectors: HubConnector[];
  remoteAgents: HubRemoteAgent[];
  templates: HubTemplate[];
  todos: HubTodo[];
  refused: string[];
};

export type HubAddSkill = {
  name: string;
  description: string;
  body: string;
};

export type HubAddConnector = {
  slug: string;
  name?: string;
  transport: "stdio" | "http";
  command?: string;
  args?: string[];
  url?: string;
  env?: string[];
};

export type HubAddRemote = {
  slug: string;
  name?: string;
  cardUrl: string;
  env?: string[];
};

export type HubAddAgent = {
  slug: string;
  name?: string;
  description?: string;
  model?: string;
  instructions?: string;
  context?: string;
  packs?: string[];
  template?: string;
  skillName?: string;
  skillDescription?: string;
  skillBody?: string;
};

export type AgentClient = {
  info: () => Promise<AgentInfo>;
  history: () => Promise<SessionHistory>;
  store: () => Promise<StoreInfo>;
  chooseStore: (kind: StoreKind) => Promise<{ ok: boolean; message?: string }>;
  send: (message: string) => Promise<{ ok: boolean; message?: string }>;
  decide: (callId: string, decision: "approve" | "deny") => Promise<{ ok: boolean }>;
  stop: () => Promise<{ ok: boolean }>;
  onEvent: (listener: (event: LoopEvent) => void) => () => void;
  health: () => Promise<HealthInfo>;
  traces: (turnId?: string) => Promise<TraceRecord[]>;
  spans: (turnId?: string) => Promise<SpanRecord[]>;
  logs: (turnId?: string) => Promise<LogRecord[]>;
  metrics: () => Promise<MetricSnapshot>;
  hub: () => Promise<HubInfo>;
  chooseAgent: (slug: string) => Promise<{ ok: boolean; message?: string }>;
  setSkill: (name: string, enabled: boolean) => Promise<{ ok: boolean; message?: string }>;
  setConnector: (slug: string, enabled: boolean) => Promise<{ ok: boolean; message?: string }>;
  setRemoteAgent: (slug: string, enabled: boolean) => Promise<{ ok: boolean; message?: string }>;
  setPack: (slug: string, enabled: boolean) => Promise<{ ok: boolean; message?: string }>;
  listTools: (connector: string) => Promise<{ ok: boolean; tools?: HubTool[]; message?: string }>;
  setTool: (
    connector: string,
    name: string,
    enabled: boolean,
  ) => Promise<{ ok: boolean; message?: string }>;
  addSkill: (input: HubAddSkill) => Promise<{ ok: boolean; message?: string }>;
  addConnector: (input: HubAddConnector) => Promise<{ ok: boolean; message?: string }>;
  addRemote: (input: HubAddRemote) => Promise<{ ok: boolean; message?: string }>;
  addAgent: (input: HubAddAgent) => Promise<{ ok: boolean; message?: string }>;
};

export const GATEWAY_URL = "http://127.0.0.1:4777";

export function createAgentClient(baseUrl = GATEWAY_URL): AgentClient {
  const http = baseUrl.replace(/\/$/, "");
  const wsBase = http.replace(/^http/, "ws");
  return {
    info: () => request<AgentInfo>(http, "/v1/info"),
    history: () => request<SessionHistory>(http, "/v1/session"),
    store: () => request<StoreInfo>(http, "/v1/store"),
    chooseStore: (kind) => request(http, "/v1/store", { kind }),
    send: (message) => request(http, "/v1/turns", { message }),
    decide: (callId, decision) =>
      request(http, `/v1/approvals/${encodeURIComponent(callId)}`, { decision }),
    stop: () => request(http, "/v1/turns/stop", {}),
    health: () => request<HealthInfo>(http, "/v1/health"),
    traces: (turnId) => request<TraceRecord[]>(http, withTurn("/v1/traces", turnId)),
    spans: (turnId) => request<SpanRecord[]>(http, withTurn("/v1/spans", turnId)),
    logs: (turnId) => request<LogRecord[]>(http, withTurn("/v1/logs", turnId)),
    metrics: () => request<MetricSnapshot>(http, "/v1/metrics"),
    hub: () => request<HubInfo>(http, "/v1/hub"),
    chooseAgent: (slug) => request(http, "/v1/hub/agent", { slug }),
    setSkill: (name, enabled) => request(http, "/v1/hub/skill", { name, enabled }),
    setConnector: (slug, enabled) => request(http, "/v1/hub/connector", { slug, enabled }),
    setRemoteAgent: (slug, enabled) => request(http, "/v1/hub/remote", { slug, enabled }),
    setPack: (slug, enabled) => request(http, "/v1/hub/pack", { slug, enabled }),
    listTools: (connector) =>
      request(http, `/v1/hub/tools?connector=${encodeURIComponent(connector)}`),
    setTool: (connector, name, enabled) =>
      request(http, "/v1/hub/tool", { connector, name, enabled }),
    addSkill: (input) => request(http, "/v1/hub/add/skill", input),
    addConnector: (input) => request(http, "/v1/hub/add/connector", input),
    addRemote: (input) => request(http, "/v1/hub/add/remote", input),
    addAgent: (input) => request(http, "/v1/hub/add/agent", input),
    onEvent: (listener) => {
      const socket = new WebSocket(`${wsBase}/v1/events`);
      const onMessage = (event: MessageEvent) => {
        listener(JSON.parse(String(event.data)) as LoopEvent);
      };
      socket.addEventListener("message", onMessage);
      return () => {
        socket.removeEventListener("message", onMessage);
        socket.close();
      };
    },
  };
}

function withTurn(path: string, turnId?: string): string {
  if (!turnId) return path;
  return `${path}?turnId=${encodeURIComponent(turnId)}`;
}

async function request<T>(base: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${base}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => null)) as T | null;
  if (!response.ok || payload === null) {
    throw new Error(`Gateway ${path} returned ${response.status}.`);
  }
  return payload;
}
