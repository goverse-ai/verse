import path from "node:path";
import { describe, expect, it } from "vitest";
import { allowedRoots, DEFAULT_ROOT, resolveInsideRoots } from "./roots.js";

describe("allowed roots", () => {
  it("keeps the default root and rejects a path outside it", () => {
    expect(allowedRoots().map((root) => root.toLowerCase())).toContain(
      path.resolve(DEFAULT_ROOT).toLowerCase(),
    );
    expect(() => resolveInsideRoots("C:\\Windows\\win.ini")).toThrow(/outside the allowed roots/);
  });
});
