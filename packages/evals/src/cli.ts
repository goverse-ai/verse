import path from "node:path";
import { fileURLToPath } from "node:url";
import { missingKeyMessage } from "@verse/providers";
import { loadEvalEnv } from "./env.js";
import { loadCases } from "./load.js";
import { runCase, writeReport } from "./run.js";

const treeRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

await loadEvalEnv(treeRoot);
const missing = missingKeyMessage();
if (missing) {
  console.error(missing);
  process.exit(1);
}

const cases = await loadCases(treeRoot);
const fixtureRoot = path.join(treeRoot, ".eval-fixture");
const reports = [];
let failed = false;

for (const item of cases) {
  const report = await runCase(treeRoot, item, fixtureRoot);
  reports.push(report);
  const mark = report.codeOk && report.labelOk ? "ok" : "failed";
  console.log(`${mark} ${item.id}`);
  for (const grade of report.grades) {
    if (!grade.ok) console.error(`  ${grade.name}: ${grade.detail}`);
  }
  for (const judge of report.judges) {
    console.log(`  judge ${judge.id}: ${judge.verdict} (${judge.reason})`);
  }
  if (!report.codeOk || !report.labelOk) failed = true;
}

const file = await writeReport(treeRoot, reports);
console.log(`report ${file}`);
process.exit(failed ? 1 : 0);
