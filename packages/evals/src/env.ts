import { readFile } from "node:fs/promises";
import path from "node:path";

const KEYS = new Set([
  "OPENROUTER_API_KEY",
  "OPENAI_API_KEY",
  "VERSE_PROVIDER",
  "VC_MODEL",
  "VERSE_JUDGE_MODEL",
]);

export async function loadEvalEnv(treeRoot: string): Promise<void> {
  for (const file of [
    path.join(treeRoot, "apps/gateway/.env.local"),
    path.join(treeRoot, "agents/git/.env.local"),
  ]) {
    let text = "";
    try {
      text = await readFile(file, "utf8");
    } catch {
      continue;
    }
    for (const line of text.split(/\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq < 1) continue;
      const key = trimmed.slice(0, eq).trim();
      if (!KEYS.has(key) || process.env[key]) continue;
      let value = trimmed.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      process.env[key] = value;
    }
  }
}
