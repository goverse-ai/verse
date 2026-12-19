import { approval, clip, failed, type PackBody, rejected } from "@verse/security";
import type { HostContext, LooseCall, ToolPack } from "@verse/shared";
import { asRecord, oneOf, requiredString } from "./parse.js";

const OPERATIONS = ["open", "snapshot", "click", "type", "close"] as const;
const APPROVAL = new Set(["open", "click", "type"]);

type BrowserHandle = import("playwright").Browser;
type PageHandle = import("playwright").Page;

type BrowserCall =
  | { operation: "open"; url: string }
  | { operation: "snapshot" }
  | { operation: "click"; selector: string }
  | { operation: "type"; selector: string; text: string }
  | { operation: "close" };

let browser: BrowserHandle | null = null;
let page: PageHandle | null = null;

export const browserPack: ToolPack = {
  slug: "browser",
  contractVersion: 1,
  tools: [
    {
      type: "function",
      function: {
        name: "browser",
        description:
          "Control a visible Chromium window. operation is open, snapshot, click, type, or close. open takes an http or https url. click and type take a selector. type replaces the field text. open, click, and type wait for a person. snapshot and close do not.",
        parameters: {
          type: "object",
          properties: {
            operation: { type: "string", enum: [...OPERATIONS] },
            url: { type: "string" },
            selector: { type: "string" },
            text: { type: "string" },
          },
          required: ["operation"],
        },
      },
    },
  ],
  read: () => ({ specialist: "browser", contractVersion: 1 }),
  needsStrongModel: (call) => APPROVAL.has(operationName(call)),
  parseCall: (_name, raw) => {
    const parsed = parseBrowser(raw);
    if (!parsed.ok) return parsed;
    return { ok: true, call: { name: "browser", input: parsed.call }, repos: [] };
  },
  runCall: (call, ctx) => runBrowser(call, ctx),
};

function operationName(call: LooseCall): string {
  const input = asRecord(call.input);
  return typeof input?.operation === "string" ? input.operation : "";
}

function parseBrowser(
  raw: unknown,
): { ok: true; call: BrowserCall } | { ok: false; error: string } {
  const input = asRecord(raw);
  if (!input) return { ok: false, error: "Tool arguments must be an object." };
  const operation = oneOf(input.operation, OPERATIONS, "browser operation");
  if (!operation.ok) return operation;
  if (operation.value === "snapshot" || operation.value === "close") {
    return { ok: true, call: { operation: operation.value } };
  }
  if (operation.value === "open") {
    const url = requiredString(input, "url");
    if (!url.ok) return url;
    if (!httpUrl(url.value)) return { ok: false, error: "url must be http or https." };
    return { ok: true, call: { operation: "open", url: url.value } };
  }
  const selector = requiredString(input, "selector");
  if (!selector.ok) return selector;
  if (selector.value.length > 300) return { ok: false, error: "selector is too long." };
  if (operation.value === "click")
    return { ok: true, call: { operation: "click", selector: selector.value } };
  const text = input.text;
  if (typeof text !== "string") return { ok: false, error: "text is required." };
  if (text.length > 2_000) return { ok: false, error: "text is too long." };
  return { ok: true, call: { operation: "type", selector: selector.value, text } };
}

function httpUrl(value: string): boolean {
  if (value.length > 2_000) return false;
  try {
    const url = new URL(value);
    if (url.username || url.password) return false;
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export async function runBrowser(call: LooseCall, ctx: HostContext): Promise<PackBody> {
  const parsed = parseBrowser(call.input);
  if (!parsed.ok) return rejected(parsed.error);
  if (APPROVAL.has(parsed.call.operation) && !ctx.personApproved) {
    return approval(`${parsed.call.operation} waits for Approve. The model cannot approve it.`);
  }
  if (ctx.evalSession && parsed.call.operation !== "snapshot") {
    return rejected("eval: command was not executed.");
  }
  try {
    if (parsed.call.operation === "close") return await closeBrowser();
    if (parsed.call.operation === "snapshot") return await snapshot();
    if (parsed.call.operation === "open") return await openPage(parsed.call.url);
    if (parsed.call.operation === "click") return await clickSelector(parsed.call.selector);
    return await typeSelector(parsed.call.selector, parsed.call.text);
  } catch (error) {
    return failed(error instanceof Error ? error.message : "The browser tool failed.");
  }
}

async function openPage(url: string): Promise<PackBody> {
  const current = await pageFor();
  await current.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
  return { ok: true, summary: "opened", url: current.url(), title: await current.title() };
}

async function snapshot(): Promise<PackBody> {
  if (!page || page.isClosed()) return rejected("No browser page is open.");
  const text = clip(await page.locator("body").innerText({ timeout: 10_000 }), 8_000);
  return {
    ok: true,
    summary: "snapshot",
    url: page.url(),
    title: await page.title(),
    text: text.text,
    truncated: text.truncated,
  };
}

async function clickSelector(selector: string): Promise<PackBody> {
  const current = await requirePage();
  await current.locator(selector).click({ timeout: 10_000 });
  return { ok: true, summary: "clicked", url: current.url(), selector };
}

async function typeSelector(selector: string, text: string): Promise<PackBody> {
  const current = await requirePage();
  await current.locator(selector).fill(text, { timeout: 10_000 });
  return { ok: true, summary: "typed", url: current.url(), selector };
}

async function requirePage(): Promise<PageHandle> {
  if (!page || page.isClosed()) throw new Error("No browser page is open.");
  return page;
}

async function pageFor(): Promise<PageHandle> {
  if (browser && page && !page.isClosed()) return page;
  const { chromium } = await import("playwright");
  browser = await chromium.launch({ headless: false });
  page = await browser.newPage();
  page.setDefaultTimeout(15_000);
  return page;
}

export async function closeBrowser(): Promise<PackBody> {
  const current = browser;
  browser = null;
  page = null;
  if (current) await current.close().catch(() => undefined);
  return { ok: true, summary: "closed" };
}
