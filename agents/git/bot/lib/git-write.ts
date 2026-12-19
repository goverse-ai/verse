import path from "node:path";
import {
  headRejected,
  indexHasChanges,
  localBranchExists,
  publishReady,
  pullDiverged,
  readHead,
} from "./inspect.js";
import {
  assertCloneDestination,
  assertGithubRemote,
  assertRef,
  assertRemoteName,
  type CommandResult,
  requiresApproval,
  resolveInsideRoots,
  resolveRepoFile,
  runArgv,
} from "./policy.js";

export type GitWriteInput =
  | { operation: "clone"; url: string; destination: string }
  | { operation: "fetch"; repo: string }
  | { operation: "pull"; repo: string }
  | { operation: "checkout"; repo: string; branch: string; track?: string }
  | { operation: "create_branch"; repo: string; branch: string; base?: string }
  | { operation: "add"; repo: string; files: string[] }
  | { operation: "commit"; repo: string; message: string; confirmDefaultBranch?: boolean }
  | { operation: "push"; repo: string; remote?: string; confirmDefaultBranch?: boolean }
  | { operation: "open_pr"; repo: string; title: string; body: string; base?: string };

export type GitWriteOptions = {
  personApproved: boolean;
  evalSession: boolean;
};

export async function runGitWrite(
  input: GitWriteInput,
  options: GitWriteOptions,
): Promise<CommandResult> {
  if (input.operation === "clone") {
    const url = assertGithubRemote(input.url);
    const destination = assertCloneDestination(input.destination);
    if (options.evalSession) return evalSkipped("clone", destination);
    const parent = resolveInsideRoots(path.dirname(destination));
    const result = await runArgv("clone", "git", ["clone", "--", url, destination], parent);
    return { ...result, repo: destination };
  }

  const repo = resolveInsideRoots(input.repo);

  if (requiresApproval(input)) {
    const blocked = await publishReady(
      input.operation,
      repo,
      input.operation === "push" && input.confirmDefaultBranch === true,
    );
    if (blocked) return blocked;
    if (!options.personApproved) {
      return {
        ok: false,
        operation: input.operation,
        summary: "approval_required",
        stdout: "",
        stderr: "",
        repo,
      };
    }
    if (options.evalSession) return evalSkipped(input.operation, repo);
  }

  if (options.evalSession && (input.operation === "push" || input.operation === "open_pr")) {
    return evalSkipped(input.operation, repo);
  }

  if (input.operation === "fetch") {
    if (options.evalSession) return evalSkipped("fetch", repo);
    return { ...(await runArgv("fetch", "git", ["fetch"], repo)), repo };
  }
  if (input.operation === "pull") {
    if (options.evalSession) return evalSkipped("pull", repo);
    const result = await runArgv("pull", "git", ["pull", "--ff-only"], repo);
    if (!result.ok && pullDiverged(result)) {
      return { ...result, summary: "rejected", state: "diverged", repo };
    }
    return { ...result, repo };
  }
  if (input.operation === "checkout") {
    const branch = assertRef(input.branch, "Branch");
    if (input.track) assertRef(input.track, "Tracking start");
    if (options.evalSession) return evalSkipped("checkout", repo);
    if (input.track) {
      const track = assertRef(input.track, "Tracking start");
      if (await localBranchExists(repo, branch)) {
        return {
          ...(await runArgv("checkout", "git", ["switch", "--", branch], repo)),
          repo,
        };
      }
      return {
        ...(await runArgv("checkout", "git", ["switch", "-c", branch, "--track", track], repo)),
        repo,
      };
    }
    return {
      ...(await runArgv("checkout", "git", ["switch", "--", branch], repo)),
      repo,
    };
  }
  if (input.operation === "create_branch") {
    const branch = assertRef(input.branch, "Branch");
    if (options.evalSession) return evalSkipped("create_branch", repo);
    const args = ["switch", "-c", branch];
    if (input.base) args.push(assertRef(input.base, "Base"));
    return { ...(await runArgv("create_branch", "git", args, repo)), repo };
  }
  if (input.operation === "add") {
    if (options.evalSession) return evalSkipped("add", repo);
    const files = input.files.map((file) => resolveRepoFile(repo, file));
    const relative = files.map((file) => {
      const fromRepo = path.relative(repo, file);
      return fromRepo === "" ? "." : fromRepo;
    });
    return {
      ...(await runArgv("add", "git", ["add", "--", ...relative], repo)),
      repo,
    };
  }
  if (input.operation === "commit") {
    const head = await readHead(repo);
    if ("ok" in head) return head;
    const blocked = headRejected("commit", repo, head, input.confirmDefaultBranch === true, true);
    if (blocked) return blocked;
    const staged = await indexHasChanges(repo);
    if (typeof staged !== "boolean") return staged;
    if (!staged) {
      return {
        ok: false,
        operation: "commit",
        summary: "rejected",
        stdout: "",
        stderr: "Nothing is staged.",
        repo,
        branch: head.branch,
      };
    }
    if (options.evalSession) return evalSkipped("commit", repo);
    return {
      ...(await runArgv("commit", "git", ["commit", "-m", input.message], repo)),
      repo,
    };
  }
  if (input.operation === "push") {
    const remote = assertRemoteName(input.remote ?? "origin");
    return {
      ...(await runArgv("push", "git", ["push", "-u", remote, "HEAD"], repo)),
      repo,
    };
  }

  const args = ["pr", "create", "--title", input.title, "--body", input.body];
  if (input.base) args.push("--base", assertRef(input.base, "Base branch"));
  return { ...(await runArgv("open_pr", "gh", args, repo)), repo };
}

function evalSkipped(operation: string, repo: string): CommandResult {
  return {
    ok: false,
    operation,
    summary: "rejected",
    stdout: "",
    stderr: "eval: command was not executed.",
    repo,
  };
}
