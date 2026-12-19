import { mkdir } from "node:fs/promises";
import path from "node:path";
import { approval, clip, failed, type PackBody, rejected } from "@verse/security";
import type { HostContext, LooseCall, ToolPack } from "@verse/shared";
import { asRecord, oneOf, requiredString, runPowerShell, shellEnv } from "@verse/tools";

const OPERATIONS = ["windows", "screenshot", "focus", "click", "type"] as const;
const APPROVAL = new Set(["screenshot", "focus", "click", "type"]);
const TIMEOUT_MS = 20_000;

type DesktopCall =
  | { operation: "windows" }
  | { operation: "screenshot" }
  | { operation: "focus"; title: string }
  | { operation: "click"; x: number; y: number }
  | { operation: "type"; text: string };

const LIST_SCRIPT = `
$rows = @(Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle } | Select-Object -First 40 Id, ProcessName, MainWindowTitle)
if ($rows.Count -eq 0) { Write-Output "[]"; exit 0 }
$rows | ConvertTo-Json -Compress
`;

const FOCUS_SCRIPT = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class VerseFocus {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, IntPtr ProcessId);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
}
"@
$title = $env:VERSE_TITLE
$procs = @(Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle.Trim() -eq $title })
if ($procs.Count -ne 1) { Write-Output ("count=" + $procs.Count); exit 2 }
$hwnd = $procs[0].MainWindowHandle
$fg = [VerseFocus]::GetForegroundWindow()
$fgThread = [VerseFocus]::GetWindowThreadProcessId($fg, [IntPtr]::Zero)
$cur = [VerseFocus]::GetCurrentThreadId()
[VerseFocus]::AttachThreadInput($cur, $fgThread, $true) | Out-Null
[VerseFocus]::ShowWindow($hwnd, 9) | Out-Null
[VerseFocus]::SetForegroundWindow($hwnd) | Out-Null
[VerseFocus]::AttachThreadInput($cur, $fgThread, $false) | Out-Null
Write-Output $procs[0].MainWindowTitle
`;

const CLICK_SCRIPT = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class VerseClick {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, int extra);
}
"@
$x = [int]$env:VERSE_X
$y = [int]$env:VERSE_Y
[VerseClick]::SetCursorPos($x, $y) | Out-Null
[VerseClick]::mouse_event(2, 0, 0, 0, 0)
[VerseClick]::mouse_event(4, 0, 0, 0, 0)
Write-Output "$x,$y"
`;

const TYPE_SCRIPT = `
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.SendKeys]::SendWait($env:VERSE_TEXT)
Write-Output "typed"
`;

const SHOT_SCRIPT = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
$bmp.Save($env:VERSE_SHOT, [System.Drawing.Imaging.ImageFormat]::Png)
Write-Output ("{0}x{1}" -f $bounds.Width, $bounds.Height)
$g.Dispose()
$bmp.Dispose()
`;

export const desktopPack: ToolPack = {
  slug: "desktop",
  contractVersion: 1,
  tools: [
    {
      type: "function",
      function: {
        name: "desktop",
        description:
          "Control this Windows desktop. operation is windows, screenshot, focus, click, or type. windows lists visible window titles. focus takes one exact title from that list. click takes integer x and y. type sends keystrokes to the focused window. screenshot, focus, click, and type wait for a person.",
        parameters: {
          type: "object",
          properties: {
            operation: { type: "string", enum: [...OPERATIONS] },
            title: { type: "string" },
            x: { type: "integer" },
            y: { type: "integer" },
            text: { type: "string" },
          },
          required: ["operation"],
        },
      },
    },
  ],
  read: () => ({ specialist: "desktop", contractVersion: 1 }),
  needsStrongModel: (call) => APPROVAL.has(operationName(call)),
  parseCall: (_name, raw) => {
    const parsed = parseDesktop(raw);
    if (!parsed.ok) return parsed;
    return { ok: true, call: { name: "desktop", input: parsed.call }, repos: [] };
  },
  runCall: (call, ctx) => runDesktop(call, ctx),
};

function operationName(call: LooseCall): string {
  const input = asRecord(call.input);
  return typeof input?.operation === "string" ? input.operation : "";
}

function parseDesktop(
  raw: unknown,
): { ok: true; call: DesktopCall } | { ok: false; error: string } {
  const input = asRecord(raw);
  if (!input) return { ok: false, error: "Tool arguments must be an object." };
  const operation = oneOf(input.operation, OPERATIONS, "desktop operation");
  if (!operation.ok) return operation;
  if (operation.value === "windows" || operation.value === "screenshot") {
    return { ok: true, call: { operation: operation.value } };
  }
  if (operation.value === "focus") {
    const title = requiredString(input, "title");
    if (!title.ok) return title;
    if (title.value.length > 300) return { ok: false, error: "title is too long." };
    return { ok: true, call: { operation: "focus", title: title.value } };
  }
  if (operation.value === "click") {
    const x = coordinate(input.x, "x");
    if (!x.ok) return x;
    const y = coordinate(input.y, "y");
    if (!y.ok) return y;
    return { ok: true, call: { operation: "click", x: x.value, y: y.value } };
  }
  const text = requiredString(input, "text");
  if (!text.ok) return text;
  if (text.value.length > 500) return { ok: false, error: "text is too long." };
  return { ok: true, call: { operation: "type", text: text.value } };
}

function coordinate(
  value: unknown,
  label: string,
): { ok: true; value: number } | { ok: false; error: string } {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 20_000) {
    return { ok: false, error: `${label} must be an integer from 0 to 20000.` };
  }
  return { ok: true, value };
}

export async function runDesktop(call: LooseCall, ctx: HostContext): Promise<PackBody> {
  const parsed = parseDesktop(call.input);
  if (!parsed.ok) return rejected(parsed.error);
  if (process.platform !== "win32") return rejected("Desktop control is available on Windows.");
  if (APPROVAL.has(parsed.call.operation) && !ctx.personApproved) {
    return approval(`${parsed.call.operation} waits for Approve. The model cannot approve it.`);
  }
  if (ctx.evalSession && parsed.call.operation !== "windows") {
    return rejected("eval: command was not executed.");
  }
  if (parsed.call.operation === "windows") return listWindows();
  if (parsed.call.operation === "screenshot") return shoot(ctx.stateRoot);
  if (parsed.call.operation === "focus") return focusTitle(parsed.call.title);
  if (parsed.call.operation === "click") return clickAt(parsed.call.x, parsed.call.y);
  return typeText(parsed.call.text);
}

async function listWindows(): Promise<PackBody> {
  const result = await runPowerShell(LIST_SCRIPT, shellEnv(), TIMEOUT_MS);
  if (result.code !== 0)
    return failed(clip(result.stderr, 2_000).text || "Could not list windows.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(result.stdout.trim() || "[]") as unknown;
  } catch {
    return failed("Window list was not valid JSON.");
  }
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  const windows = rows.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const record = row as { Id?: unknown; ProcessName?: unknown; MainWindowTitle?: unknown };
    if (typeof record.MainWindowTitle !== "string" || !record.MainWindowTitle.trim()) return [];
    return [
      {
        id: typeof record.Id === "number" ? record.Id : 0,
        process: typeof record.ProcessName === "string" ? record.ProcessName : "",
        title: record.MainWindowTitle.trim(),
      },
    ];
  });
  return { ok: true, summary: "windows", windows };
}

async function shoot(stateRoot: string): Promise<PackBody> {
  if (!stateRoot) return rejected("Screenshot storage is not available.");
  const dir = path.join(stateRoot, "shots");
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `shot-${Date.now()}.png`);
  const result = await runPowerShell(SHOT_SCRIPT, shellEnv({ VERSE_SHOT: file }), TIMEOUT_MS);
  if (result.code !== 0) return failed(clip(result.stderr, 2_000).text || "Screenshot failed.");
  const match = /(\d+)x(\d+)/.exec(result.stdout);
  return {
    ok: true,
    summary: "screenshot",
    path: file,
    width: match ? Number(match[1]) : undefined,
    height: match ? Number(match[2]) : undefined,
    detail: "Saved on this machine, outside the filesystem roots.",
  };
}

async function focusTitle(title: string): Promise<PackBody> {
  const result = await runPowerShell(FOCUS_SCRIPT, shellEnv({ VERSE_TITLE: title }), TIMEOUT_MS);
  if (result.code === 2) {
    return rejected(`Focus needs exactly one window titled "${title}". ${result.stdout.trim()}`);
  }
  if (result.code !== 0) return failed(clip(result.stderr, 2_000).text || "Focus failed.");
  return { ok: true, summary: "focused", title: result.stdout.trim() || title };
}

async function clickAt(x: number, y: number): Promise<PackBody> {
  const result = await runPowerShell(
    CLICK_SCRIPT,
    shellEnv({ VERSE_X: String(x), VERSE_Y: String(y) }),
    TIMEOUT_MS,
  );
  if (result.code !== 0) return failed(clip(result.stderr, 2_000).text || "Click failed.");
  return { ok: true, summary: "clicked", x, y };
}

async function typeText(text: string): Promise<PackBody> {
  const keys = toSendKeys(text);
  const result = await runPowerShell(TYPE_SCRIPT, shellEnv({ VERSE_TEXT: keys }), TIMEOUT_MS);
  if (result.code !== 0) return failed(clip(result.stderr, 2_000).text || "Type failed.");
  return { ok: true, summary: "typed", characters: text.length };
}

function toSendKeys(text: string): string {
  const escaped = text.replace(/[+^%~(){}]/g, (ch) => `{${ch}}`);
  return escaped.replace(/\r\n/g, "{ENTER}").replace(/[\r\n]/g, "{ENTER}");
}
