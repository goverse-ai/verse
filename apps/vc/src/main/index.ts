import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  composeSkillPrompt,
  type LoopEvent,
  loadAgent,
  mountPacks,
  runTurn,
  type SkillRecord,
  skillIndex,
  skillPack,
} from "@verse/agent-core";
import { gitPack } from "@verse/git";
import { openSession, type SessionRecord, saveSession } from "@verse/memory";
import { missingKeyMessage, modelChoice, modelLabel, providerApiKey } from "@verse/providers";
import { app, BrowserWindow, ipcMain, Menu } from "electron";

const appRoot = join(dirname(fileURLToPath(import.meta.url)), "../..");
const envFile = join(appRoot, "../../agents/git/.env.local");

const pending = new Map<string, (decision: "approve" | "deny") => void>();
let session: SessionRecord | null = null;
let busy = false;
let systemPrompt = "";
let gitSkills: SkillRecord[] = [];
let abort: AbortController | null = null;

function emit(event: LoopEvent): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send("agent:event", event);
  }
}

async function loadLocalEnv(): Promise<void> {
  let text = "";
  try {
    text = await readFile(envFile, "utf8");
  } catch {
    return;
  }
  for (const line of text.split(/\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    if (
      key !== "OPENROUTER_API_KEY" &&
      key !== "OPENAI_API_KEY" &&
      key !== "VERSE_PROVIDER" &&
      key !== "VC_MODEL"
    ) {
      continue;
    }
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

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1100,
    height: 760,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: "#161815",
    title: "git",
    webPreferences: {
      preload: join(dirname(fileURLToPath(import.meta.url)), "../preload/index.mjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void win.loadFile(join(dirname(fileURLToPath(import.meta.url)), "../renderer/index.html"));
  }
  win.removeMenu();
  win.once("ready-to-show", () => {
    win.show();
    win.focus();
  });
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  await loadLocalEnv();
  const loaded = await loadAgent(
    join(appRoot, "../../agents/git"),
    "You are Verse, in one conversation. The tools in this turn come from the mounted packs. The pack mounted now is git, and its rules follow. A call that needs a person waits for Approve or Deny, then this conversation continues.",
  );
  if (!loaded) throw new Error("agents/git/agent.json is missing.");
  gitSkills = loaded.skills;
  systemPrompt = [loaded.prompt, skillIndex(loaded.skills)]
    .filter((part) => part.length > 0)
    .join("\n\n");
  const choice = () => modelChoice();
  const packs = () => [gitPack(), skillPack(() => gitSkills)];

  session = await openSession(app.getPath("userData"), { agentId: "git", channelId: "desktop" });

  ipcMain.handle("agent:info", () => {
    const mounted = mountPacks(packs());
    return {
      name: "git",
      model: modelLabel(choice()),
      tools: mounted.tools.length,
      packs: mounted.packs.map((pack) => pack.slug),
      refused: mounted.refused,
      skipped: mounted.skipped,
      agentId: "git",
      sessionId: session?.sessionId ?? null,
      channelId: session?.channelId ?? "desktop",
      agents: [{ slug: "git", name: "git" }],
    };
  });

  ipcMain.handle("agent:history", () => ({
    agentId: session?.agentId ?? "git",
    sessionId: session?.sessionId ?? "",
    channelId: session?.channelId ?? "desktop",
    messages: session?.messages ?? [],
  }));

  ipcMain.handle("agent:stop", () => {
    abort?.abort();
    for (const [callId, resolve] of pending) {
      pending.delete(callId);
      resolve("deny");
    }
    return { ok: true };
  });

  ipcMain.handle("agent:decide", (_event, callId: unknown, decision: unknown) => {
    if (typeof callId !== "string") return { ok: false };
    const resolve = pending.get(callId);
    if (!resolve) return { ok: false };
    pending.delete(callId);
    resolve(decision === "approve" ? "approve" : "deny");
    return { ok: true };
  });

  ipcMain.handle("agent:send", async (_event, message: unknown) => {
    if (busy) return { ok: false, message: "A turn is already running." };
    if (typeof message !== "string" || message.trim() === "") {
      return { ok: false, message: "empty" };
    }
    const missing = missingKeyMessage();
    const apiKey = missing ? "" : providerApiKey();
    if (!apiKey) {
      emit({
        type: "error",
        turnId: "local",
        message: missing ?? "Set OPENROUTER_API_KEY in agents/git/.env.local.",
      });
      return { ok: true };
    }
    if (!session) return { ok: false, message: "No session is open." };
    busy = true;
    abort = new AbortController();
    const current = session;
    try {
      await runTurn({
        system: await composeSkillPrompt(systemPrompt, message.trim(), gitSkills),
        messages: current.messages,
        userText: message.trim(),
        stateRoot: app.getPath("userData"),
        choice: choice(),
        apiKey,
        emit,
        packs: packs(),
        signal: abort.signal,
        conversationId: current.sessionId,
        agentId: current.agentId,
        channelId: current.channelId,
        decide: (callId) =>
          new Promise((resolve) => {
            pending.set(callId, resolve);
          }),
      });
      return { ok: true };
    } finally {
      await saveSession(app.getPath("userData"), current).catch(() => undefined);
      abort = null;
      busy = false;
    }
  });

  createWindow();
});

app.on("window-all-closed", () => {
  app.quit();
});
