import { describe, expect, it } from "vitest";
import cases from "./cases.json" with { type: "json" };
import { approval, isApproval, isToolError, rejected } from "./index.js";

describe("security approval helpers", () => {
  it("marks a rejected body", () => {
    expect(rejected("no")).toEqual({ ok: false, summary: "rejected", detail: "no" });
  });

  it("marks an approval body", () => {
    const body = approval("wait");
    expect(body.summary).toBe("approval_required");
    expect(isApproval(body)).toBe(true);
    expect(isToolError(body)).toBe(false);
  });

  for (const item of cases) {
    it(item.name, () => {
      expect(isApproval(item.body)).toBe(item.isApproval);
      expect(isToolError(item.body)).toBe(item.isToolError);
    });
  }
});
