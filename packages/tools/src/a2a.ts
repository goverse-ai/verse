import { approval, failed, rejected } from "@verse/security";
import type { HostContext, LooseCall, ToolPack } from "@verse/shared";
import { cancelRemoteTask, getRemoteTask, sendRemoteMessage } from "./a2a-client.js";
import { missingRemoteEnv, type RemoteAgentRecord } from "./remote-agents.js";

const OPERATIONS = ["agents", "card", "send", "task", "cancel", "handoff"] as const;

export type A2aHost = {
  agents: () => readonly RemoteAgentRecord[];
  enabled: () => readonly string[];
  remember?: (agent: string, ids: { taskId: string; contextId: string }) => void;
  recall?: (agent: string) => { taskId?: string; contextId?: string };
  onRemoteWait?: (waiting: boolean) => void;
};

export function a2aPack(host: A2aHost): ToolPack {
  return {
    slug: "a2a",
    contractVersion: 1,
    tools: [
      {
        type: "function",
        function: {
          name: "a2a",
          description:
            "List connected remote A2A agents, read a card, send a job, read or cancel a task, or hand off a todo. operation is agents, card, send, task, cancel, or handoff. send is autonomous when the remote agent is connected. handoff waits for a person. The remote agent does its own job.",
          parameters: {
            type: "object",
            properties: {
              operation: { type: "string", enum: [...OPERATIONS] },
              agent: { type: "string" },
              message: { type: "string" },
              taskId: { type: "string" },
            },
            required: ["operation"],
          },
        },
      },
    ],
    read: () => ({ specialist: "a2a", contractVersion: 1 }),
    needsStrongModel: (call) => {
      const operation = operationName(call);
      return operation === "send" || operation === "handoff";
    },
    parseCall: (_name, raw) => {
      const parsed = parseA2a(raw);
      if (!parsed.ok) return parsed;
      return { ok: true, call: { name: "a2a", input: parsed.call }, repos: [] };
    },
    runCall: (call, ctx) => runA2a(call, ctx, host),
  };
}

type A2aCall =
  | { operation: "agents" }
  | { operation: "card"; agent: string }
  | { operation: "send"; agent: string; message: string }
  | { operation: "handoff"; agent: string; message: string }
  | { operation: "task"; agent: string; taskId: string }
  | { operation: "cancel"; agent: string; taskId: string };

function parseA2a(raw: unknown): { ok: true; call: A2aCall } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Tool arguments must be an object." };
  }
  const input = raw as Record<string, unknown>;
  if (input.operation === "agents") return { ok: true, call: { operation: "agents" } };
  if (
    input.operation !== "card" &&
    input.operation !== "send" &&
    input.operation !== "task" &&
    input.operation !== "cancel" &&
    input.operation !== "handoff"
  ) {
    return { ok: false, error: "a2a operation is not valid." };
  }
  if (typeof input.agent !== "string" || input.agent.trim() === "") {
    return { ok: false, error: "agent is required." };
  }
  const agent = input.agent.trim();
  if (input.operation === "card") return { ok: true, call: { operation: "card", agent } };
  if (input.operation === "send" || input.operation === "handoff") {
    if (typeof input.message !== "string" || input.message.trim() === "") {
      return { ok: false, error: "message is required." };
    }
    return {
      ok: true,
      call: { operation: input.operation, agent, message: input.message.trim() },
    };
  }
  if (typeof input.taskId !== "string" || input.taskId.trim() === "") {
    return { ok: false, error: "taskId is required." };
  }
  return { ok: true, call: { operation: input.operation, agent, taskId: input.taskId.trim() } };
}

async function runA2a(call: LooseCall, ctx: HostContext, host: A2aHost): Promise<unknown> {
  const parsed = parseA2a(call.input);
  if (!parsed.ok) return rejected(parsed.error);
  const a2aCall = parsed.call;
  const enabled = enabledAgents(host);
  if (a2aCall.operation === "agents") {
    return {
      ok: true,
      summary: "listed",
      agents: enabled.map((item) => ({
        slug: item.slug,
        name: item.card?.name || item.name,
        description: item.card?.description ?? "",
        skills: (item.card?.skills ?? []).map((skill) => skill.name),
      })),
    };
  }
  const remote = enabled.find((item) => item.slug === a2aCall.agent);
  if (!remote) return rejected(`Remote agent ${a2aCall.agent} is not connected.`);
  const missing = missingRemoteEnv(remote);
  if (missing.length > 0) {
    return rejected(`Remote agent ${remote.slug} is missing ${missing.join(", ")}.`);
  }
  if (a2aCall.operation === "card") {
    return {
      ok: true,
      summary: "card",
      agent: remote.slug,
      name: remote.card?.name || remote.name,
      description: remote.card?.description ?? "",
      skills: remote.card?.skills ?? [],
    };
  }
  if (a2aCall.operation === "handoff" && !ctx.personApproved) {
    return approval("handoff waits for Approve. The model cannot approve it.");
  }
  if ((a2aCall.operation === "send" || a2aCall.operation === "handoff") && ctx.evalSession) {
    return rejected("eval: command was not executed.");
  }
  try {
    if (a2aCall.operation === "send" || a2aCall.operation === "handoff") {
      host.onRemoteWait?.(true);
      try {
        const ids = host.recall?.(remote.slug) ?? {};
        const task = await sendRemoteMessage(remote, a2aCall.message, ids);
        host.remember?.(remote.slug, { taskId: task.id, contextId: task.contextId });
        return {
          ok: true,
          summary: "sent",
          agent: remote.slug,
          taskId: task.id,
          contextId: task.contextId,
          state: task.state,
          text: task.text,
        };
      } finally {
        host.onRemoteWait?.(false);
      }
    }
    if (a2aCall.operation === "task") {
      const task = await getRemoteTask(remote, a2aCall.taskId);
      return {
        ok: true,
        summary: "task",
        agent: remote.slug,
        taskId: task.id,
        state: task.state,
        text: task.text,
      };
    }
    const task = await cancelRemoteTask(remote, a2aCall.taskId);
    return {
      ok: true,
      summary: "canceled",
      agent: remote.slug,
      taskId: task.id,
      state: task.state,
    };
  } catch (error) {
    return failed(error instanceof Error ? error.message : "The A2A call failed.");
  }
}

function enabledAgents(host: A2aHost): RemoteAgentRecord[] {
  const enabled = new Set(host.enabled());
  return host.agents().filter((item) => enabled.has(item.slug));
}

function operationName(call: LooseCall): string {
  if (!call.input || typeof call.input !== "object") return "";
  const operation = (call.input as { operation?: unknown }).operation;
  return typeof operation === "string" ? operation : "";
}
