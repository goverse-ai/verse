import type { ChatMessage, ToolDefinition } from "@verse/shared";

export const FAST_MODEL = "openai/gpt-6-luna";
export const STRONG_MODEL = "anthropic/claude-sonnet-5.5";

export type ProviderName = "openrouter" | "openai";

export type TokenUsage = {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
};

export type ModelChoice =
  { mode: "auto"; fast: string; strong: string } | { mode: "pinned"; id: string };

export type CompleteResult = {
  content?: unknown;
  tool_calls?: unknown[];
  usage?: TokenUsage;
  provider: ProviderName;
  model: string;
};

const OPENROUTER_ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
const OPENAI_ENDPOINT = "https://api.openai.com/v1/chat/completions";

export function providerName(env: NodeJS.ProcessEnv = process.env): ProviderName {
  const raw = (env.VERSE_PROVIDER ?? "openrouter").trim().toLowerCase();
  if (raw === "" || raw === "openrouter") return "openrouter";
  if (raw === "openai") return "openai";
  throw new Error(`Unknown VERSE_PROVIDER ${raw}. Use openrouter or openai.`);
}

export function providerApiKey(env: NodeJS.ProcessEnv = process.env): string {
  const provider = providerName(env);
  if (provider === "openai") return env.OPENAI_API_KEY ?? "";
  return env.OPENROUTER_API_KEY ?? "";
}

export function missingKeyMessage(env: NodeJS.ProcessEnv = process.env): string | null {
  try {
    const provider = providerName(env);
    if (providerApiKey(env)) return null;
    if (provider === "openai") return "Set OPENAI_API_KEY in apps/gateway/.env.local.";
    return "Set OPENROUTER_API_KEY in apps/gateway/.env.local.";
  } catch (error) {
    return error instanceof Error ? error.message : "Unknown VERSE_PROVIDER.";
  }
}

export function modelChoice(env: NodeJS.ProcessEnv = process.env): ModelChoice {
  const raw = (env.VC_MODEL ?? "auto").trim();
  if (raw === "" || raw === "auto") {
    return { mode: "auto", fast: FAST_MODEL, strong: STRONG_MODEL };
  }
  return { mode: "pinned", id: raw };
}

export function modelLabel(choice: ModelChoice): string {
  if (choice.mode === "auto") return "auto";
  return choice.id;
}

export function modelId(choice: ModelChoice, tier: "fast" | "strong"): string {
  if (choice.mode === "pinned") return choice.id;
  return tier === "fast" ? choice.fast : choice.strong;
}

export async function complete(
  apiKey: string,
  model: string,
  system: string,
  messages: ChatMessage[],
  tools: ToolDefinition[],
  signal?: AbortSignal,
  onDelta?: (text: string) => void,
): Promise<CompleteResult> {
  const provider = providerName();
  const wireModel = wireModelId(provider, model);
  const timeout = AbortSignal.timeout(120_000);
  const headers: Record<string, string> = {
    authorization: `Bearer ${apiKey}`,
    "content-type": "application/json",
  };
  if (provider === "openrouter") {
    headers["http-referer"] = "http://127.0.0.1";
    headers["x-title"] = "Verse";
  }
  const requestBody: Record<string, unknown> = {
    model: wireModel,
    max_tokens: 2048,
    stream: true,
    stream_options: { include_usage: true },
    messages: [{ role: "system", content: system }, ...messages],
  };
  if (tools.length > 0) {
    requestBody.tools = tools;
    requestBody.tool_choice = "auto";
  }
  const response = await fetch(provider === "openai" ? OPENAI_ENDPOINT : OPENROUTER_ENDPOINT, {
    method: "POST",
    headers,
    body: JSON.stringify(requestBody),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as {
      error?: { message?: string };
    } | null;
    const detail = payload?.error?.message || `${provider} returned ${response.status}.`;
    throw new Error(detail);
  }
  if (!response.body) throw new Error(`${provider} returned no stream.`);
  const parsed = await readStream(response.body, onDelta);
  if (!parsed.content && (!parsed.tool_calls || parsed.tool_calls.length === 0)) {
    throw new Error(`${provider} returned no message.`);
  }
  return { ...parsed, provider, model: wireModel };
}

function wireModelId(provider: ProviderName, model: string): string {
  if (provider !== "openai") return model;
  const slash = model.indexOf("/");
  return slash >= 0 ? model.slice(slash + 1) : model;
}

async function readStream(
  body: ReadableStream<Uint8Array>,
  onDelta?: (text: string) => void,
): Promise<{ content?: string; tool_calls?: unknown[]; usage?: TokenUsage }> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  let usage: TokenUsage | undefined;
  const tools = new Map<number, { id: string; name: string; arguments: string }>();

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const data = trimmed.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      let payload: {
        choices?: Array<{
          delta?: {
            content?: unknown;
            tool_calls?: Array<{
              index?: number;
              id?: string;
              function?: { name?: string; arguments?: string };
            }>;
          };
        }>;
        usage?: {
          prompt_tokens?: number;
          completion_tokens?: number;
          total_tokens?: number;
        };
        error?: { message?: string };
      };
      try {
        payload = JSON.parse(data) as typeof payload;
      } catch {
        continue;
      }
      if (payload.error?.message) throw new Error(payload.error.message);
      if (payload.usage) {
        usage = {
          promptTokens: payload.usage.prompt_tokens,
          completionTokens: payload.usage.completion_tokens,
          totalTokens: payload.usage.total_tokens,
        };
      }
      const delta = payload.choices?.[0]?.delta;
      if (!delta) continue;
      if (typeof delta.content === "string" && delta.content) {
        content += delta.content;
        onDelta?.(delta.content);
      }
      for (const call of delta.tool_calls ?? []) {
        const index = typeof call.index === "number" ? call.index : 0;
        const current = tools.get(index) ?? { id: "", name: "", arguments: "" };
        if (call.id) current.id = call.id;
        if (call.function?.name) current.name += call.function.name;
        if (call.function?.arguments) current.arguments += call.function.arguments;
        tools.set(index, current);
      }
    }
  }

  const tool_calls = [...tools.entries()]
    .sort((left, right) => left[0] - right[0])
    .map(([, call], index) => ({
      id: call.id || `call_${index}`,
      type: "function",
      function: { name: call.name, arguments: call.arguments },
    }));

  return {
    content: content || undefined,
    tool_calls: tool_calls.length > 0 ? tool_calls : undefined,
    usage,
  };
}
