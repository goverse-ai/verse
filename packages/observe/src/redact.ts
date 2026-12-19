const SECRET_KEY =
  /^(authorization|api[_-]?key|access[_-]?token|refresh[_-]?token|password|secret|cookie|set-cookie)$/i;
const SECRET_VALUE =
  /\b(sk-[A-Za-z0-9_-]{8,}|Bearer\s+[A-Za-z0-9._\-+=/]{8,}|OPENROUTER_API_KEY\s*[:=]\s*\S+|OPENAI_API_KEY\s*[:=]\s*\S+)\b/gi;

export const DEBUG_CLIP = 4000;

export function clipText(text: string, max = DEBUG_CLIP): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}…`;
}

export function redactText(text: string): string {
  return clipText(text.replace(SECRET_VALUE, "[redacted]"));
}

export function redactValue(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[clipped]";
  if (typeof value === "string") return redactText(value);
  if (typeof value === "number" || typeof value === "boolean" || value === null) return value;
  if (Array.isArray(value)) return value.slice(0, 40).map((item) => redactValue(item, depth + 1));
  if (value === undefined) return null;
  if (!value || typeof value !== "object") return String(value);
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (item === undefined) continue;
    if (SECRET_KEY.test(key) || /api[_-]?key/i.test(key)) {
      out[key] = "[redacted]";
      continue;
    }
    out[key] = redactValue(item, depth + 1);
  }
  return out;
}

export function redactJson(value: unknown): string {
  try {
    return redactText(JSON.stringify(redactValue(value)));
  } catch {
    return "[unserializable]";
  }
}

export function containsSecret(text: string): boolean {
  SECRET_VALUE.lastIndex = 0;
  return SECRET_VALUE.test(text) || /OPENROUTER_API_KEY|OPENAI_API_KEY/.test(text);
}
