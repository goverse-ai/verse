export type PackBody = {
  ok: boolean;
  summary: string;
  detail?: string;
  path?: string;
  truncated?: boolean;
  [key: string]: unknown;
};

export function rejected(detail: string, extra: Record<string, unknown> = {}): PackBody {
  return { ok: false, summary: "rejected", detail, ...extra };
}

export function failed(detail: string): PackBody {
  return { ok: false, summary: "failed", detail };
}

export function approval(detail: string): PackBody {
  return {
    ok: false,
    summary: "approval_required",
    detail,
  };
}

export function clip(text: string, max: number): { text: string; truncated: boolean } {
  if (text.length <= max) return { text, truncated: false };
  return { text: text.slice(0, max), truncated: true };
}

export function isApproval(body: unknown): boolean {
  return summaryOf(body) === "approval_required";
}

export function isToolError(body: unknown): boolean {
  if (!body || typeof body !== "object") return true;
  const record = body as { ok?: unknown };
  if (record.ok !== false) return false;
  const summary = summaryOf(body);
  return summary !== "rejected" && summary !== "approval_required" && summary !== "denied";
}

export function deniedBody(): { ok: false; summary: "denied"; detail: string } {
  return {
    ok: false,
    summary: "denied",
    detail: "The person denied this action.",
  };
}

function summaryOf(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const summary = (body as { summary?: unknown }).summary;
  return typeof summary === "string" ? summary : "";
}
