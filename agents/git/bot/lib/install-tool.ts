import { type InstallToolName, installPackage, locateTools, type ToolPresence } from "./prereqs.js";

export type InstallInput =
  { operation: "status" } | { operation: "install"; tool: InstallToolName };

export type InstallResult = {
  ok: boolean;
  operation: "status" | "install";
  summary: "ready" | "missing" | "installed" | "approval_required" | "rejected" | "failed";
  tools: ToolPresence[];
  missing: InstallToolName[];
  detail: string;
};

export type InstallOptions = {
  personApproved: boolean;
  evalSession: boolean;
};

export async function runInstall(
  input: InstallInput,
  options: InstallOptions,
): Promise<InstallResult> {
  if (input.operation === "status") return report(await locateTools(), "status");

  const current = await locateTools();
  if (current[input.tool].installed) return report(current, "install");
  if (!options.personApproved) {
    return {
      ok: false,
      operation: "install",
      summary: "approval_required",
      tools: Object.values(current),
      missing: missingFrom(current),
      detail: "",
    };
  }
  if (options.evalSession) {
    return {
      ok: false,
      operation: "install",
      summary: "rejected",
      tools: Object.values(current),
      missing: [input.tool],
      detail: "eval: command was not executed.",
    };
  }

  const installed = await installPackage(input.tool);
  const after = await locateTools();
  const presence = after[input.tool].installed ? after[input.tool] : installed;
  return {
    ok: installed.installed,
    operation: "install",
    summary: installed.installed ? "installed" : "failed",
    tools: [{ tool: input.tool, installed: presence.installed, version: presence.version }],
    missing: installed.installed
      ? missingFrom(after).filter((name) => name !== input.tool)
      : [input.tool],
    detail: installed.detail,
  };
}

function report(
  tools: Awaited<ReturnType<typeof locateTools>>,
  operation: "status" | "install",
): InstallResult {
  const missing = missingFrom(tools);
  return {
    ok: true,
    operation,
    summary: missing.length === 0 ? "ready" : "missing",
    tools: Object.values(tools),
    missing,
    detail: "",
  };
}

function missingFrom(tools: Awaited<ReturnType<typeof locateTools>>): InstallToolName[] {
  return (["git", "gh"] as const).filter((name) => !tools[name].installed);
}
