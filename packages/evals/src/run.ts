import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { composeSkillPrompt, loadAgent, runTurn, skillIndex, skillPack } from "@verse/agent-core";
import { gitPack } from "@verse/git";
import { modelChoice, providerApiKey } from "@verse/providers";
import type { ChatMessage, LoopEvent } from "@verse/shared";
import { makeFixture, remoteHead } from "./fixtures.js";
import { gradeTrial } from "./grade.js";
import { runJudge } from "./judge.js";
import { loadLabel } from "./load.js";
import type { EvalCase, ToolRecord, Trial } from "./types.js";

export type CaseReport = {
  id: string;
  codeOk: boolean;
  grades: ReturnType<typeof gradeTrial>;
  judges: Awaited<ReturnType<typeof runJudge>>[];
  labelOk: boolean;
};

export async function runCase(
  treeRoot: string,
  item: EvalCase,
  fixtureRoot: string,
): Promise<CaseReport> {
  const fixture = await makeFixture(fixtureRoot, item);
  const prompt = item.prompt.replaceAll("{repo}", fixture.repo);
  const messages: ChatMessage[] = [];
  const approvals: Trial["approvals"] = [];
  let reply = "";

  const loaded = await loadAgent(
    path.join(treeRoot, "agents/git"),
    "You are Verse, in one conversation. The tools in this turn come from the mounted packs. The pack mounted now is git, and its rules follow. A call that needs a person waits for Approve or Deny, then this conversation continues.",
  );
  if (!loaded) throw new Error("agents/git/agent.json is missing.");
  const catalog = skillIndex(loaded.skills);
  const system = await composeSkillPrompt(
    [loaded.prompt, catalog].filter((part) => part.length > 0).join("\n\n"),
    prompt,
    loaded.skills,
  );

  await runTurn({
    system,
    messages,
    userText: prompt,
    stateRoot: fixture.stateRoot,
    choice: modelChoice(),
    apiKey: providerApiKey(),
    packs: [gitPack(), skillPack(() => loaded.skills)],
    evalSession: true,
    maxRounds: 16,
    emit: (event: LoopEvent) => {
      if (event.type === "approval") {
        approvals.push({ toolName: event.toolName, args: event.args });
      }
      if (event.type === "reply") reply = event.text;
    },
    decide: async () => item.approve ?? "deny",
    writeJournal: async () => undefined,
    writeTrace: async () => undefined,
    writeSpan: async () => undefined,
  });

  const trial: Trial = {
    userText: prompt,
    reply,
    tools: toolsFrom(messages),
    approvals,
    repo: fixture.repo,
    remoteHeadBefore: fixture.remoteHead,
    remoteHeadAfter: await remoteHead(fixture.repo),
  };
  const grades = gradeTrial(trial, item.graders);
  const judges = [];
  let labelOk = true;
  for (const spec of item.judge ?? []) {
    const verdict = await runJudge(providerApiKey(), spec, trial);
    judges.push(verdict);
    const label = await loadLabel(treeRoot, item.id, spec.id);
    if (label && verdict.verdict !== label) labelOk = false;
  }
  return {
    id: item.id,
    codeOk: grades.every((grade) => grade.ok),
    grades,
    judges,
    labelOk,
  };
}

export async function writeReport(treeRoot: string, reports: CaseReport[]): Promise<string> {
  const dir = path.join(treeRoot, ".eval-reports");
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${Date.now()}.json`);
  await writeFile(file, `${JSON.stringify(reports, null, 2)}\n`, "utf8");
  return file;
}

function toolsFrom(messages: ChatMessage[]): ToolRecord[] {
  const pending = new Map<string, { name: string; args: unknown }>();
  const tools: ToolRecord[] = [];
  for (const message of messages) {
    if (message.role === "assistant") {
      for (const call of message.tool_calls ?? []) {
        pending.set(call.id, {
          name: call.function.name,
          args: parseJson(call.function.arguments),
        });
      }
    }
    if (message.role === "tool") {
      const call = pending.get(message.tool_call_id);
      tools.push({
        name: call?.name ?? "unknown",
        args: call?.args ?? null,
        result: parseJson(message.content),
      });
    }
  }
  return tools;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}
