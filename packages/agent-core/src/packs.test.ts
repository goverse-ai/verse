import type { ToolPack } from "@verse/shared";
import { describe, expect, it } from "vitest";
import cases from "./packs.cases.json" with { type: "json" };
import { mountPacks } from "./packs.js";

function pack(slug: string, contractVersion: number, tool = slug): ToolPack {
  return {
    slug,
    contractVersion,
    tools: [
      {
        type: "function",
        function: { name: tool, description: tool, parameters: { type: "object" } },
      },
    ],
    read: () => ({ specialist: slug, contractVersion }),
    needsStrongModel: () => false,
    parseCall: () => ({ ok: false, error: "unused" }),
    runCall: async () => ({ ok: true, summary: "ok" }),
  };
}

describe("mountPacks", () => {
  for (const item of cases) {
    it(item.name, () => {
      const mounted = mountPacks(
        item.packs.map((entry) => pack(entry.slug, entry.contractVersion)),
      );
      if ("refused" in item && item.refused) {
        expect(mounted.refused).toBe(item.refused);
        expect(mounted.packs).toEqual([]);
        return;
      }
      if ("refusedIncludes" in item && item.refusedIncludes) {
        expect(mounted.packs).toEqual([]);
        expect(mounted.refused).toMatch(new RegExp(item.refusedIncludes));
        return;
      }
      expect(mounted.refused).toBeNull();
      expect(mounted.packs).toEqual(item.mounted);
    });
  }
});
