export type A2aSkill = {
  id: string;
  name: string;
  description: string;
};

export type A2aInterface = {
  url: string;
  protocolBinding: string;
  protocolVersion: string;
};

export type A2aCard = {
  name: string;
  description: string;
  version: string;
  url: string;
  skills: A2aSkill[];
};

const CARD_LIMIT = 200_000;
const TIMEOUT_MS = 15_000;

export function cardFetchUrl(cardUrl: string): string {
  const trimmed = cardUrl.trim();
  if (!/^https?:\/\//.test(trimmed)) throw new Error("card URL must be http or https");
  if (trimmed.includes("..")) throw new Error("card URL is not valid");
  if (trimmed.endsWith("/.well-known/agent-card.json") || trimmed.endsWith(".json")) return trimmed;
  return `${trimmed.replace(/\/$/, "")}/.well-known/agent-card.json`;
}

export async function fetchAgentCard(
  cardUrl: string,
  headers: Record<string, string> = {},
): Promise<A2aCard> {
  const url = cardFetchUrl(cardUrl);
  const response = await fetch(url, {
    method: "GET",
    headers: { accept: "application/json", ...headers },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Agent Card returned ${response.status}.`);
  const text = await response.text();
  if (text.length > CARD_LIMIT) throw new Error("Agent Card is too large.");
  return parseAgentCard(JSON.parse(text) as unknown);
}

export function parseAgentCard(value: unknown): A2aCard {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Agent Card must be an object");
  }
  const record = value as Record<string, unknown>;
  const name = typeof record.name === "string" ? record.name.trim() : "";
  if (!name) throw new Error("Agent Card needs a name");
  const description = typeof record.description === "string" ? record.description.trim() : "";
  const version =
    typeof record.version === "string" && record.version.trim() ? record.version : "1.0.0";
  const skills = parseSkills(record.skills);
  const url = jsonRpcUrl(record);
  if (!url) throw new Error("Agent Card needs a JSONRPC interface");
  return { name, description, version, url, skills };
}

export function verseAgentCard(baseUrl: string): Record<string, unknown> {
  const root = baseUrl.replace(/\/$/, "");
  return {
    name: "verse",
    description: "Local Verse host. Runs a job with the packs mounted on this machine.",
    version: "1.0.0",
    supportedInterfaces: [
      {
        url: `${root}/a2a`,
        protocolBinding: "JSONRPC",
        protocolVersion: "1.0",
      },
    ],
    capabilities: { streaming: false, pushNotifications: false },
    defaultInputModes: ["text/plain"],
    defaultOutputModes: ["text/plain"],
    skills: [
      {
        id: "local-work",
        name: "Local work",
        description: "Do a job on this machine with the mounted Verse packs.",
        tags: ["verse", "local"],
      },
    ],
  };
}

function jsonRpcUrl(record: Record<string, unknown>): string {
  const interfaces = Array.isArray(record.supportedInterfaces) ? record.supportedInterfaces : [];
  for (const item of interfaces) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    if (row.protocolBinding !== "JSONRPC") continue;
    if (typeof row.url === "string" && /^https?:\/\//.test(row.url)) return row.url;
  }
  if (typeof record.url === "string" && /^https?:\/\//.test(record.url)) return record.url;
  return "";
}

function parseSkills(value: unknown): A2aSkill[] {
  if (!Array.isArray(value)) return [];
  const skills: A2aSkill[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    const id = typeof row.id === "string" ? row.id.trim() : "";
    const name = typeof row.name === "string" ? row.name.trim() : id;
    if (!id && !name) continue;
    skills.push({
      id: id || name,
      name: name || id,
      description: typeof row.description === "string" ? row.description.trim() : "",
    });
  }
  return skills;
}
