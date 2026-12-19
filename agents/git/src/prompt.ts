import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadAgent, skillIndex } from "@verse/agent-core";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const GIT_LEAD =
  "You are Verse, in one conversation. The tools in this turn come from the mounted packs. The pack mounted now is git, and its rules follow. A call that needs a person waits for Approve or Deny, then this conversation continues.";

export async function loadSystemPrompt(lead = GIT_LEAD): Promise<string> {
  const loaded = await loadAgent(root, lead);
  if (!loaded) throw new Error("agents/git/agent.json is missing.");
  const catalog = skillIndex(loaded.skills);
  return [loaded.prompt, catalog].filter((part) => part.length > 0).join("\n\n");
}
