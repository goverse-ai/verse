export function asRecord(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  return raw as Record<string, unknown>;
}

export function requiredString(
  input: Record<string, unknown>,
  key: string,
): { ok: true; value: string } | { ok: false; error: string } {
  const value = input[key];
  if (typeof value !== "string" || value.trim() === "") {
    return { ok: false, error: `${key} is required.` };
  }
  return { ok: true, value: value.trim() };
}

export function optionalBoolean(
  input: Record<string, unknown>,
  key: string,
): { ok: true; value: boolean } | { ok: false; error: string } {
  const value = input[key];
  if (value === undefined) return { ok: true, value: false };
  if (typeof value !== "boolean") return { ok: false, error: `${key} must be a boolean.` };
  return { ok: true, value };
}

export function optionalInteger(
  input: Record<string, unknown>,
  key: string,
  fallback: number,
  max: number,
): { ok: true; value: number } | { ok: false; error: string } {
  const value = input[key];
  if (value === undefined) return { ok: true, value: fallback };
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
    return { ok: false, error: `${key} must be a positive integer.` };
  }
  return { ok: true, value: Math.min(value, max) };
}

export function oneOf(
  value: unknown,
  allowed: readonly string[],
  label: string,
): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof value !== "string" || !allowed.includes(value)) {
    return { ok: false, error: `${label} is not allowed.` };
  }
  return { ok: true, value };
}
