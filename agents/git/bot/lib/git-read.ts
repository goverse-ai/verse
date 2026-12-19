import path from "node:path";
import { BRANCH_LIST_ARGS, parseBranchLine, parseStatusShort, resolveRepos } from "./inspect.js";
import { assertRef, type CommandResult, resolveInsideRoots, runArgv } from "./policy.js";

export type GitReadInput =
  | { operation: "status"; repo: string }
  | { operation: "diff"; repo: string; target?: string; staged?: boolean }
  | { operation: "log"; repo: string; max?: number }
  | { operation: "remotes"; repo: string }
  | { operation: "pr_status"; repo: string }
  | { operation: "branches"; repo: string }
  | { operation: "resolve"; query: string };

export async function runGitRead(input: GitReadInput): Promise<CommandResult> {
  if (input.operation === "resolve") return resolveRepos(input.query);

  const repo = resolveInsideRoots(input.repo);
  if (input.operation === "status") {
    const result = await runArgv("status", "git", ["status", "-sb"], repo);
    if (!result.ok) return { ...result, repo };
    const facts = parseStatusShort(result.stdout);
    return {
      ...result,
      repo,
      name: path.basename(repo),
      branch: facts.branch,
      upstream: facts.upstream,
      ahead: facts.ahead,
      behind: facts.behind,
      state: facts.state,
    };
  }
  if (input.operation === "diff") {
    const args = ["diff"];
    if (input.staged) args.push("--cached");
    if (input.target) args.push(assertRef(input.target, "Diff target"));
    args.push("--");
    return { ...(await runArgv("diff", "git", args, repo)), repo };
  }
  if (input.operation === "log") {
    const max = String(input.max ?? 20);
    return {
      ...(await runArgv("log", "git", ["log", "-n", max, "--oneline"], repo)),
      repo,
    };
  }
  if (input.operation === "remotes") {
    return { ...(await runArgv("remotes", "git", ["remote", "-v"], repo)), repo };
  }
  if (input.operation === "branches") {
    const listed = await runArgv("branches", "git", [...BRANCH_LIST_ARGS], repo);
    if (!listed.ok) return { ...listed, repo };
    const branches = listed.stdout
      .split(/\r?\n/)
      .map((line) => parseBranchLine(line))
      .filter((line) => line !== null);
    return { ...listed, repo, name: path.basename(repo), branches };
  }
  const branch = await runArgv("pr_status", "git", ["rev-parse", "--abbrev-ref", "HEAD"], repo);
  if (!branch.ok) return { ...branch, repo };
  const head = assertRef(branch.stdout.trim(), "Branch");
  const listed = await runArgv(
    "pr_status",
    "gh",
    ["pr", "list", "--head", head, "--json", "number,title,url,state", "--limit", "5"],
    repo,
  );
  return { ...listed, repo };
}
