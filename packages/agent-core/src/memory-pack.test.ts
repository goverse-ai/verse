import type { JournalRecord } from "@verse/shared";
import { describe, expect, it } from "vitest";
import { memoryPack } from "./memory-pack.js";

const rows: JournalRecord[] = [
  {
    sessionId: "ses_git",
    agentId: "git",
    userMessage: "status",
    result: "clean",
    toolNames: ["git_read"],
    status: "completed",
  },
  {
    sessionId: "ses_notes",
    agentId: "notes",
    userMessage: "keep a note",
    result: "kept",
    toolNames: ["memory"],
    status: "completed",
  },
];

describe("memoryPack", () => {
  it("returns only the active agent's journal rows", async () => {
    const pack = memoryPack({
      agentId: () => "notes",
      listJournal: async () => rows,
    });
    const parsed = pack.parseCall("memory", { operation: "recall" });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const body = (await pack.runCall(parsed.call, {
      stateRoot: process.cwd(),
      personApproved: false,
    })) as { records: { userMessage: string }[]; summary: string };
    expect(body.summary).toBe("recalled");
    expect(body.records.map((row) => row.userMessage)).toEqual(["keep a note"]);
  });
});
