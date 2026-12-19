import { describe, expect, it } from "vitest";
import { AGENT_PACKAGE_VERSION, parseManifest } from "./agents.js";

const valid = {
  slug: "git",
  version: AGENT_PACKAGE_VERSION,
  name: "git",
  model: "auto",
  packs: ["git"],
  instructions: "bot/instructions.md",
  skills: ["bot/skills/version-control.md"],
  context: [],
};

describe("parseManifest", () => {
  it("accepts a valid git manifest", () => {
    expect(parseManifest(valid).slug).toBe("git");
    expect(parseManifest(valid).version).toBe(AGENT_PACKAGE_VERSION);
    expect(parseManifest(valid).description).toBe("");
  });

  it("keeps a description when the manifest names one", () => {
    expect(parseManifest({ ...valid, description: "Version control" }).description).toBe(
      "Version control",
    );
  });

  it("refuses an unknown package version", () => {
    expect(() => parseManifest({ ...valid, version: 99 })).toThrow(/package version/);
  });

  it("refuses an unknown pack", () => {
    expect(() => parseManifest({ ...valid, packs: ["mail"] })).toThrow(/unknown pack/);
  });
});
