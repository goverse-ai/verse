import {
  appendJournal,
  appendSpan,
  appendTrace,
  type SpanRecord,
  type TraceRecord,
  turnSessionId,
} from "@verse/memory";
import { type Logger, redactJson, redactText, spanId } from "@verse/observe";
import {
  type CompleteResult,
  complete,
  type ModelChoice,
  modelId,
  providerName,
} from "@verse/providers";
import { deniedBody, isApproval, isToolError } from "@verse/security";
import type {
  ChatMessage,
  JournalRecord,
  LoopEvent,
  ToolCall,
  ToolDefinition,
  ToolPack,
} from "@verse/shared";
import { mountPacks } from "./packs.js";

export type CompleteFn = (
  apiKey: string,
  model: string,
  system: string,
  messages: ChatMessage[],
  tools: ToolDefinition[],
  signal?: AbortSignal,
  onDelta?: (text: string) => void,
) => Promise<CompleteResult>;

const MAX_ROUNDS = 8;

export type { ChatMessage, LoopEvent };

const silentLog: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  child: () => silentLog,
};

export async function runTurn(options: {
  system: string;
  messages: ChatMessage[];
  userText: string;
  stateRoot: string;
  choice: ModelChoice;
  apiKey: string;
  emit: (event: LoopEvent) => void;
  decide: (callId: string) => Promise<"approve" | "deny">;
  packs?: readonly ToolPack[];
  signal?: AbortSignal;
  maxRounds?: number;
  conversationId?: string;
  agentId?: string;
  channelId?: string;
  writeJournal?: (record: JournalRecord) => Promise<void>;
  writeTrace?: (record: TraceRecord) => Promise<void>;
  writeSpan?: (record: SpanRecord) => Promise<void>;
  log?: Logger;
  evalSession?: boolean;
  completeFn?: CompleteFn;
}): Promise<void> {
  const completeTurn = options.completeFn ?? complete;
  const evalSession = options.evalSession === true;
  const turnId = turnSessionId();
  const turnSpanId = spanId();
  const turnStarted = Date.now();
  const log = (options.log ?? silentLog).child({
    conversationId: options.conversationId,
    turnId,
    spanId: turnSpanId,
  });
  const trace = async (record: TraceRecord) => {
    try {
      if (options.writeTrace) await options.writeTrace(record);
      else await appendTrace(options.stateRoot, record);
    } catch (error) {
      log.warn("trace write failed", {
        detail: error instanceof Error ? error.message : "trace write failed",
      });
    }
  };
  const span = async (record: SpanRecord) => {
    try {
      if (options.writeSpan) await options.writeSpan(record);
      else await appendSpan(options.stateRoot, record);
    } catch (error) {
      log.warn("span write failed", {
        detail: error instanceof Error ? error.message : "span write failed",
      });
    }
  };
  const toolNames: string[] = [];
  const repos: string[] = [];
  let shown = "";
  let status: "completed" | "failed" = "completed";
  options.messages.push({ role: "user", content: options.userText });
  let tier: "fast" | "strong" = options.choice.mode === "auto" ? "fast" : "strong";
  log.info("turn started");

  const finish = async (failed: string | null) => {
    if (failed) {
      status = "failed";
      options.emit({ type: "error", turnId, message: failed });
    }
    const result = [shown, ...repos].filter((part) => part.length > 0).join("\n");
    try {
      const journal = {
        sessionId: turnId,
        conversationId: options.conversationId,
        agentId: options.agentId,
        channelId: options.channelId,
        userMessage: options.userText,
        result: result || failed || "",
        toolNames,
        status,
      };
      if (options.writeJournal) await options.writeJournal(journal);
      else await appendJournal(options.stateRoot, journal);
    } catch (error) {
      log.warn("journal write failed", {
        detail: error instanceof Error ? error.message : "journal write failed",
      });
    }
    await span({
      spanId: turnSpanId,
      turnId,
      conversationId: options.conversationId,
      agentId: options.agentId,
      kind: "turn",
      name: "turn",
      startedAt: new Date(turnStarted).toISOString(),
      durationMs: Date.now() - turnStarted,
      status: failed ? "error" : "ok",
      debug: {
        input: redactText(options.userText),
        output: redactText(result || failed || ""),
      },
    });
    if (failed) log.error("turn failed", { detail: failed });
    else log.info("turn finished");
    if (!failed) options.emit({ type: "done", turnId });
  };

  const mounted = mountPacks(options.packs ?? []);
  const rounds = options.maxRounds ?? MAX_ROUNDS;
  if (mounted.refused) {
    await finish(mounted.refused);
    return;
  }

  try {
    for (let round = 0; round < rounds; round += 1) {
      if (options.signal?.aborted) throw new Error("The turn was cancelled.");
      const modelStarted = Date.now();
      const modelSpanId = spanId();
      const modelName = modelId(options.choice, tier);
      let streamed = "";
      let message: CompleteResult;
      try {
        message = await completeTurn(
          options.apiKey,
          modelName,
          options.system,
          options.messages,
          mounted.tools,
          options.signal,
          (delta) => {
            streamed += delta;
            const text = shown ? `${shown}\n${streamed}` : streamed;
            options.emit({ type: "delta", turnId, text });
          },
        );
        await trace({
          turnId,
          agentId: options.agentId,
          sessionId: options.conversationId,
          kind: "model",
          provider: message.provider,
          model: message.model,
          startedAt: new Date(modelStarted).toISOString(),
          durationMs: Date.now() - modelStarted,
          status: "ok",
          usage: message.usage,
        });
        await span({
          spanId: modelSpanId,
          parentSpanId: turnSpanId,
          turnId,
          conversationId: options.conversationId,
          agentId: options.agentId,
          kind: "model",
          name: message.model,
          startedAt: new Date(modelStarted).toISOString(),
          durationMs: Date.now() - modelStarted,
          status: "ok",
          provider: message.provider,
          model: message.model,
          usage: message.usage,
          debug: {
            input: redactJson({
              system: options.system,
              messages: options.messages,
              tools: mounted.tools.map((tool) => tool.function.name),
            }),
            output: redactJson({
              content: message.content,
              tool_calls: message.tool_calls,
            }),
          },
        });
        log.info("model finished", { spanId: modelSpanId, model: message.model });
      } catch (error) {
        await trace({
          turnId,
          agentId: options.agentId,
          sessionId: options.conversationId,
          kind: "model",
          provider: safeProvider(),
          model: modelName,
          startedAt: new Date(modelStarted).toISOString(),
          durationMs: Date.now() - modelStarted,
          status: "error",
        });
        await span({
          spanId: modelSpanId,
          parentSpanId: turnSpanId,
          turnId,
          conversationId: options.conversationId,
          agentId: options.agentId,
          kind: "model",
          name: modelName,
          startedAt: new Date(modelStarted).toISOString(),
          durationMs: Date.now() - modelStarted,
          status: "error",
          provider: safeProvider(),
          model: modelName,
          debug: {
            input: redactJson({ system: options.system, messages: options.messages }),
            output: redactText(error instanceof Error ? error.message : "model failed"),
          },
        });
        throw error;
      }
      const calls = normalizeCalls(message.tool_calls, round);
      const text = textOf(message.content);
      const parsed = calls.map((call) => {
        const pack = mounted.mounted.find((item) =>
          item.tools.some((tool) => tool.function.name === call.function.name),
        );
        const parsedCall = pack
          ? pack.parseCall(call.function.name, parseArgs(call.function.arguments))
          : { ok: false as const, error: `Unknown tool ${call.function.name}.` };
        return { call, pack, parsed: parsedCall };
      });
      const handToStrong =
        options.choice.mode === "auto" &&
        tier === "fast" &&
        parsed.some(
          ({ pack, parsed: item }) => !item.ok || (pack ? pack.needsStrongModel(item.call) : false),
        );
      if (handToStrong) {
        tier = "strong";
        options.emit({ type: "tool", turnId, name: `model ${modelId(options.choice, "strong")}` });
        continue;
      }

      if (text) {
        shown = shown ? `${shown}\n${text}` : text;
        options.emit({ type: "reply", turnId, text: shown });
      }
      if (calls.length === 0) {
        if (!shown) {
          await finish("The model returned an empty reply.");
          return;
        }
        await finish(null);
        return;
      }

      options.messages.push({
        role: "assistant",
        content: text || null,
        tool_calls: calls,
      });

      for (const item of parsed) {
        if (options.signal?.aborted) throw new Error("The turn was cancelled.");
        if (!item.parsed.ok) {
          const body = { ok: false, summary: "rejected", detail: item.parsed.error };
          pushTool(options, turnId, item.call, body, true);
          continue;
        }
        options.emit({ type: "tool", turnId, name: item.parsed.call.name });
        toolNames.push(item.parsed.call.name);
        repos.push(...item.parsed.repos);
        const toolSpanId = spanId();
        let body = await runTimedTool({
          pack: item.pack,
          call: item.parsed.call,
          stateRoot: options.stateRoot,
          personApproved: false,
          evalSession,
          turnId,
          conversationId: options.conversationId,
          agentId: options.agentId,
          parentSpanId: turnSpanId,
          spanId: toolSpanId,
          trace,
          span,
        });
        if (isApproval(body)) {
          options.emit({
            type: "approval",
            turnId,
            callId: item.call.id,
            toolName: item.parsed.call.name,
            args: item.parsed.call.input,
          });
          const approvalStarted = Date.now();
          const approvalSpanId = spanId();
          const decision = await waitForDecision(options.decide, item.call.id, options.signal);
          await span({
            spanId: approvalSpanId,
            parentSpanId: turnSpanId,
            turnId,
            conversationId: options.conversationId,
            agentId: options.agentId,
            kind: "approval",
            name: item.parsed.call.name,
            toolName: item.parsed.call.name,
            startedAt: new Date(approvalStarted).toISOString(),
            durationMs: Date.now() - approvalStarted,
            status: "ok",
            debug: {
              input: redactJson(item.parsed.call.input),
              output: decision,
            },
          });
          log.info("approval decided", { decision, toolName: item.parsed.call.name });
          body =
            decision === "approve"
              ? await runTimedTool({
                  pack: item.pack,
                  call: item.parsed.call,
                  stateRoot: options.stateRoot,
                  personApproved: true,
                  evalSession,
                  turnId,
                  conversationId: options.conversationId,
                  agentId: options.agentId,
                  parentSpanId: turnSpanId,
                  spanId: spanId(),
                  trace,
                  span,
                })
              : deniedBody();
        }
        if (isToolError(body) && options.choice.mode === "auto" && tier === "fast") {
          tier = "strong";
        }
        pushTool(options, turnId, item.call, body, isToolError(body));
      }
    }
    await finish(shown ? null : "The turn stopped before a reply.");
  } catch (error) {
    if (options.signal?.aborted) {
      await finish("The turn was cancelled.");
      return;
    }
    if (error instanceof Error && error.name === "AbortError") {
      await finish("The model request timed out.");
      return;
    }
    await finish(error instanceof Error ? error.message : "The model request failed.");
  }
}

async function runTimedTool(input: {
  pack: ToolPack | undefined;
  call: { name: string; input: unknown };
  stateRoot: string;
  personApproved: boolean;
  evalSession: boolean;
  turnId: string;
  conversationId?: string;
  agentId?: string;
  parentSpanId: string;
  spanId: string;
  trace: (record: TraceRecord) => Promise<void>;
  span: (record: SpanRecord) => Promise<void>;
}): Promise<unknown> {
  const toolStarted = Date.now();
  const body = await runSafely(
    input.pack,
    input.call,
    input.stateRoot,
    input.personApproved,
    input.evalSession,
  );
  const durationMs = Date.now() - toolStarted;
  const status = isToolError(body) ? "error" : "ok";
  await input.trace({
    turnId: input.turnId,
    agentId: input.agentId,
    sessionId: input.conversationId,
    kind: "tool",
    toolName: input.call.name,
    startedAt: new Date(toolStarted).toISOString(),
    durationMs,
    status,
  });
  await input.span({
    spanId: input.spanId,
    parentSpanId: input.parentSpanId,
    turnId: input.turnId,
    conversationId: input.conversationId,
    agentId: input.agentId,
    kind: "tool",
    name: input.call.name,
    toolName: input.call.name,
    startedAt: new Date(toolStarted).toISOString(),
    durationMs,
    status,
    debug: {
      input: redactJson(input.call.input),
      output: redactJson(body),
    },
  });
  return body;
}

function pushTool(
  options: { messages: ChatMessage[]; emit: (event: LoopEvent) => void },
  turnId: string,
  call: ToolCall,
  body: unknown,
  isError: boolean,
): void {
  const text = JSON.stringify(body);
  options.messages.push({ role: "tool", tool_call_id: call.id, content: text });
  options.emit({ type: "tool_result", turnId, text, isError });
}

function waitForDecision(
  decide: (callId: string) => Promise<"approve" | "deny">,
  callId: string,
  signal?: AbortSignal,
): Promise<"approve" | "deny"> {
  if (!signal) return decide(callId);
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error("The turn was cancelled."));
      return;
    }
    const onAbort = () => reject(new Error("The turn was cancelled."));
    signal.addEventListener("abort", onAbort, { once: true });
    decide(callId).then(
      (decision) => {
        signal.removeEventListener("abort", onAbort);
        if (signal.aborted) reject(new Error("The turn was cancelled."));
        else resolve(decision);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error instanceof Error ? error : new Error("The turn was cancelled."));
      },
    );
  });
}

async function runSafely(
  pack: ToolPack | undefined,
  call: { name: string; input: unknown },
  stateRoot: string,
  personApproved: boolean,
  evalSession: boolean,
): Promise<unknown> {
  try {
    if (!pack) return { ok: false, summary: "rejected", detail: "Unknown tool." };
    return await pack.runCall(call, { stateRoot, personApproved, evalSession });
  } catch (error) {
    return {
      ok: false,
      summary: "failed",
      stderr: error instanceof Error ? error.message : "The tool failed.",
    };
  }
}

function normalizeCalls(raw: unknown[] | undefined, round: number): ToolCall[] {
  if (!Array.isArray(raw)) return [];
  const calls: ToolCall[] = [];
  for (let index = 0; index < raw.length; index += 1) {
    const item = raw[index];
    if (!item || typeof item !== "object") continue;
    const record = item as {
      id?: unknown;
      function?: { name?: unknown; arguments?: unknown };
    };
    const name = typeof record.function?.name === "string" ? record.function.name : "";
    const args = record.function?.arguments;
    const argumentsText = typeof args === "string" ? args : JSON.stringify(args ?? {});
    calls.push({
      id: typeof record.id === "string" && record.id ? record.id : `call_${round}_${index}`,
      type: "function",
      function: { name, arguments: argumentsText },
    });
  }
  return calls;
}

function parseArgs(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function safeProvider(): string | undefined {
  try {
    return providerName();
  } catch {
    return undefined;
  }
}

function textOf(content: unknown): string {
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      if (!part || typeof part !== "object" || !("text" in part)) return "";
      const text = (part as { text?: unknown }).text;
      return typeof text === "string" ? text : "";
    })
    .join("")
    .trim();
}
