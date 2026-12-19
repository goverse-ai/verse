import { readFile } from "node:fs/promises";
import { join } from "node:path";

const ALLOWED = new Set(["OPENROUTER_API_KEY", "OPENAI_API_KEY", "VERSE_PROVIDER", "VC_MODEL"]);
const ENV_NAME = /^[A-Z][A-Z0-9_]{0,63}$/;

export async function loadLocalEnv(
  gatewayRoot: string,
  treeRoot: string,
  extra: readonly string[] = [],
): Promise<void> {
  const allowed = new Set([...ALLOWED, ...extra.filter((name) => ENV_NAME.test(name))]);
  for (const file of [join(gatewayRoot, ".env.local"), join(treeRoot, "agents/git/.env.local")]) {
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
      if (!allowed.has(key)) continue;
      if (process.env[key]) continue;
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
