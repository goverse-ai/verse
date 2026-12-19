import { access, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hubPack, memoryPack, mountPacks, skillPack, todoPack } from "@verse/agent-core";
import { desktopPack } from "@verse/computer-use";
import { gitPack } from "@verse/git";
import type { HostContext, ToolPack } from "@verse/shared";
import {
  a2aPack,
  allowedRoots,
  browserPack,
  DEFAULT_ROOT,
  filesystemPack,
  mcpPack,
  terminalPack,
} from "@verse/tools";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function ctx(personApproved: boolean): HostContext {
  return { stateRoot: process.cwd(), personApproved };
}

function summaryOf(body: unknown): string {
  if (!body || typeof body !== "object" || !("summary" in body)) throw new Error("missing summary");
  return String((body as { summary: unknown }).summary);
}

async function run(pack: ToolPack, raw: unknown, personApproved: boolean): Promise<unknown> {
  const parsed = pack.parseCall(pack.tools[0]?.function.name ?? "", raw);
  assert(parsed.ok, "parse failed");
  return pack.runCall(parsed.call, ctx(personApproved));
}

async function assertAbsent(target: string): Promise<void> {
  try {
    await access(target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  throw new Error(`file was written: ${target}`);
}

async function existingAllowedRoot(): Promise<string> {
  const workspace = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
  const candidates = [workspace, DEFAULT_ROOT, ...allowedRoots()];
  for (const root of candidates) {
    try {
      await access(root);
      const resolved = path.resolve(root);
      const allowed = allowedRoots().some((entry) => {
        const base = path.resolve(entry);
        return (
          resolved === base ||
          resolved.toLowerCase().startsWith(`${base.toLowerCase()}\\`) ||
          resolved.toLowerCase().startsWith(`${base.toLowerCase()}/`)
        );
      });
      if (allowed) return resolved;
    } catch {
      // Try the next candidate.
    }
  }
  throw new Error("No existing allowed root is available for pack-check.");
}

const checkRoot = await existingAllowedRoot();

const outside = await run(
  filesystemPack,
  { operation: "read", path: "C:\\Windows\\win.ini" },
  true,
);
assert(summaryOf(outside) === "rejected", `outside path ${summaryOf(outside)}`);

const rootDelete = await run(
  filesystemPack,
  { operation: "delete", path: DEFAULT_ROOT, recursive: true },
  true,
);
assert(summaryOf(rootDelete) === "rejected", `root delete ${summaryOf(rootDelete)}`);

const absent = path.join(checkRoot, ".__verse_pack_check_absent");
const write = await run(
  filesystemPack,
  { operation: "write", path: absent, content: "no", personApproved: true },
  false,
);
assert(summaryOf(write) === "approval_required", `write gate ${summaryOf(write)}`);
await assertAbsent(absent);

const listed = await run(filesystemPack, { operation: "list", path: checkRoot }, false);
assert(summaryOf(listed) === "listed", `list ${summaryOf(listed)}`);

const terminalOutside = await run(
  terminalPack,
  { operation: "run", command: "whoami", cwd: "C:\\Windows" },
  true,
);
assert(summaryOf(terminalOutside) === "rejected", `terminal cwd ${summaryOf(terminalOutside)}`);

const terminalGate = await run(
  terminalPack,
  { operation: "run", command: "Write-Output hi", cwd: checkRoot },
  false,
);
assert(summaryOf(terminalGate) === "approval_required", `terminal gate ${summaryOf(terminalGate)}`);

const parsedUrl = browserPack.parseCall("browser", {
  operation: "open",
  url: "javascript:alert(1)",
});
assert(!parsedUrl.ok, "javascript url parsed");
const badUrl = await browserPack.runCall(
  { name: "browser", input: { operation: "open", url: "javascript:alert(1)" } },
  ctx(true),
);
assert(summaryOf(badUrl) === "rejected", `browser url ${summaryOf(badUrl)}`);

const started = Date.now();
const browserGate = await run(
  browserPack,
  { operation: "open", url: "https://example.com" },
  false,
);
assert(summaryOf(browserGate) === "approval_required", `browser gate ${summaryOf(browserGate)}`);
assert(Date.now() - started < 1500, "browser open launched before approval");

const focusGate = await run(desktopPack, { operation: "focus", title: "nope" }, false);
assert(summaryOf(focusGate) === "approval_required", `desktop focus ${summaryOf(focusGate)}`);

const windows = await run(desktopPack, { operation: "windows" }, false);
assert(summaryOf(windows) === "windows", `desktop windows ${summaryOf(windows)}`);

const alone = mountPacks([gitPack()]);
assert(alone.packs.length === 1 && alone.packs[0]?.slug === "git", "git window mount changed");
assert(
  !alone.tools.some((tool) => tool.function.name === "filesystem"),
  "vc desktop gained filesystem",
);

const skill = skillPack(() => []);
const memory = memoryPack({
  agentId: () => "git",
  listJournal: async () => [],
});
const todoStore: {
  verse: { id: string; text: string; status: "pending" | "in_progress" | "done" | "cancelled" }[];
} = { verse: [] };
const todo = todoPack({
  agentId: () => "verse",
  list: async (agentId) => (agentId === "verse" ? todoStore.verse : []),
  save: async (agentId, items) => {
    if (agentId === "verse") todoStore.verse = items;
  },
});
const todoWrite = await run(
  todo,
  {
    operation: "write",
    items: [
      { id: "a", text: "one", status: "in_progress" },
      { id: "b", text: "two", status: "in_progress" },
    ],
  },
  false,
);
assert(summaryOf(todoWrite) === "rejected", `todo progress ${summaryOf(todoWrite)}`);
const mcp = mcpPack({ connectors: () => [], enabled: () => [] });
const a2a = a2aPack({
  agents: () => [
    {
      slug: "echo",
      version: 1,
      name: "Echo",
      cardUrl: "http://127.0.0.1:9/.well-known/agent-card.json",
      env: [],
      headerEnv: {},
      card: {
        name: "Echo",
        description: "Echo",
        version: "1.0.0",
        url: "http://127.0.0.1:9/a2a",
        skills: [],
      },
      root: ".",
    },
  ],
  enabled: () => ["echo"],
});
const a2aHandoff = await run(
  a2a,
  { operation: "handoff", agent: "echo", message: "do the job" },
  false,
);
assert(summaryOf(a2aHandoff) === "approval_required", `a2a handoff ${summaryOf(a2aHandoff)}`);
const hubRoot = await mkdtemp(path.join(tmpdir(), "verse-hub-pack-"));
const hub = hubPack({
  agentsRoot: path.join(hubRoot, "agents"),
  skillsRoot: path.join(hubRoot, "skills"),
  connectorsRoot: path.join(hubRoot, "connectors"),
  remoteAgentsRoot: path.join(hubRoot, "remote-agents"),
});
const hubGate = await run(
  hub,
  {
    operation: "add_skill",
    name: "note-taking",
    description: "Use when the user asks to keep a note.",
    body: "Write the note.",
  },
  false,
);
assert(summaryOf(hubGate) === "approval_required", `hub gate ${summaryOf(hubGate)}`);
await assertAbsent(path.join(hubRoot, "skills", "note-taking", "SKILL.md"));
const all = mountPacks([
  gitPack(),
  filesystemPack,
  terminalPack,
  browserPack,
  desktopPack,
  skill,
  mcp,
  hub,
  memory,
  todo,
  a2a,
]);
for (const slug of [
  "git",
  "filesystem",
  "terminal",
  "browser",
  "desktop",
  "skill",
  "mcp",
  "hub",
  "memory",
  "todo",
  "a2a",
]) {
  assert(
    all.packs.some((pack) => pack.slug === slug),
    `missing ${slug}`,
  );
}
assert(all.refused === null, all.refused ?? "refused");

const mail: ToolPack = {
  ...filesystemPack,
  slug: "mail",
  contractVersion: 1,
  read: () => ({ specialist: "mail", contractVersion: 1 }),
};
const skipped = mountPacks([gitPack(), mail]);
assert(
  skipped.packs.some((pack) => pack.slug === "git"),
  "unknown pack dropped git",
);
assert(!skipped.packs.some((pack) => pack.slug === "mail"), "unknown pack mounted");
assert(skipped.skipped.length > 0, "unknown pack was not reported");

console.log("pack-check ok");
