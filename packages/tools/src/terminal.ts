import { approval, clip, failed, type PackBody, rejected } from "@verse/security";
import type { HostContext, LooseCall, ToolPack } from "@verse/shared";
import { asRecord, oneOf, requiredString } from "./parse.js";
import { guardedPath, PathRejected } from "./paths.js";
import { runPowerShell, shellEnv } from "./shell.js";

const TIMEOUT_MS = 20_000;

export const terminalPack: ToolPack = {
  slug: "terminal",
  contractVersion: 1,
  tools: [
    {
      type: "function",
      function: {
        name: "terminal",
        description:
          "Run one PowerShell command. operation is run. command is the script. cwd is an absolute path under an allowed root. Every run waits for a person, then stops after 20 seconds. Use the git pack for repositories.",
        parameters: {
          type: "object",
          properties: {
            operation: { type: "string", enum: ["run"] },
            command: { type: "string" },
            cwd: { type: "string" },
          },
          required: ["operation"],
        },
      },
    },
  ],
  read: () => ({ specialist: "terminal", contractVersion: 1 }),
  needsStrongModel: () => true,
  parseCall: (_name, raw) => {
    const parsed = parseTerminal(raw);
    if (!parsed.ok) return parsed;
    return { ok: true, call: { name: "terminal", input: parsed.call }, repos: [] };
  },
  runCall: (call, ctx) => runTerminal(call, ctx),
};

function parseTerminal(
  raw: unknown,
):
  | { ok: true; call: { operation: "run"; command: string; cwd: string } }
  | { ok: false; error: string } {
  const input = asRecord(raw);
  if (!input) return { ok: false, error: "Tool arguments must be an object." };
  const operation = oneOf(input.operation, ["run"], "terminal operation");
  if (!operation.ok) return operation;
  const command = requiredString(input, "command");
  if (!command.ok) return command;
  if (command.value.length > 8_000 || command.value.includes("\0")) {
    return { ok: false, error: "command is not allowed." };
  }
  const cwd = requiredString(input, "cwd");
  if (!cwd.ok) return cwd;
  return { ok: true, call: { operation: "run", command: command.value, cwd: cwd.value } };
}

export async function runTerminal(call: LooseCall, ctx: HostContext): Promise<PackBody> {
  const parsed = parseTerminal(call.input);
  if (!parsed.ok) return rejected(parsed.error);
  let cwd = "";
  try {
    cwd = await guardedPath(parsed.call.cwd);
  } catch (error) {
    if (error instanceof PathRejected) return rejected(error.message);
    return failed(error instanceof Error ? error.message : "The terminal tool failed.");
  }
  if (!ctx.personApproved) {
    return approval("terminal run waits for Approve. The model cannot approve it.");
  }
  if (ctx.evalSession) return rejected("eval: command was not executed.");
  const result = await runPowerShell(parsed.call.command, shellEnv(), TIMEOUT_MS, cwd);
  if (result.code === 124) return failed(result.stderr || "The command timed out.");
  const stdout = clip(result.stdout, 12_000);
  const stderr = clip(result.stderr, 4_000);
  if (result.code !== 0 && !result.stdout && result.stderr.startsWith("PowerShell failed")) {
    return failed(stderr.text || "PowerShell failed.");
  }
  return {
    ok: true,
    summary: "exit",
    code: result.code,
    cwd,
    stdout: stdout.text,
    stderr: stderr.text,
    truncated: stdout.truncated || stderr.truncated,
  };
}
