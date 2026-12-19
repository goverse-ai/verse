import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { EvalCase } from "./types.js";

export async function loadCases(treeRoot: string): Promise<EvalCase[]> {
  const dir = path.join(treeRoot, "evals", "cases");
  const names = (await readdir(dir)).filter((name) => name.endsWith(".json")).sort();
  const cases: EvalCase[] = [];
  for (const name of names) {
    const raw = JSON.parse(await readFile(path.join(dir, name), "utf8")) as EvalCase;
    cases.push(raw);
  }
  return cases;
}

export async function loadLabel(
  treeRoot: string,
  caseId: string,
  judgeId: string,
): Promise<"pass" | "fail" | null> {
  try {
    const raw = JSON.parse(
      await readFile(path.join(treeRoot, "evals", "labels", `${caseId}.${judgeId}.json`), "utf8"),
    ) as { verdict?: unknown };
    return raw.verdict === "pass" || raw.verdict === "fail" ? raw.verdict : null;
  } catch {
    return null;
  }
}
