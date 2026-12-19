import path from "node:path";

export const DEFAULT_ROOT = "C:\\Users\\minhq\\Documents\\Tech";

export function allowedRoots(): string[] {
  const extra = (process.env.VC_ALLOWED_ROOTS ?? "")
    .split(";")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  const resolved = [DEFAULT_ROOT, ...extra].map((entry) => path.resolve(entry));
  const seen = new Set<string>();
  const roots: string[] = [];
  for (const root of resolved) {
    const key = root.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    roots.push(root);
  }
  return roots;
}

export function resolveInsideRoots(target: string): string {
  const resolved = path.resolve(target);
  const roots = allowedRoots();
  const allowed = roots.some((root) => isInside(root, resolved));
  if (!allowed) {
    throw new Error(`Path is outside the allowed roots (${roots.join("; ")}): ${resolved}`);
  }
  return resolved;
}

function isInside(root: string, target: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(target));
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}
