import type { LogRecord } from "@verse/shared";
import { describe, expect, it } from "vitest";
import { createLogger } from "./logger.js";

describe("createLogger", () => {
  it("writes a correlated record and redacts fields", async () => {
    const records: LogRecord[] = [];
    const log = createLogger({
      component: "turn",
      minLevel: "debug",
      sink: (record) => {
        records.push(record);
      },
    }).child({ turnId: "ses_turn1", conversationId: "ses_chat1" });
    log.info("model finished", { authorization: "Bearer secret-token", model: "test" });
    await Promise.resolve();
    expect(records).toHaveLength(1);
    expect(records[0]?.turnId).toBe("ses_turn1");
    expect(records[0]?.fields?.authorization).toBe("[redacted]");
    expect(records[0]?.fields?.model).toBe("test");
  });

  it("keeps the bound agent id", async () => {
    const records: LogRecord[] = [];
    const log = createLogger({
      component: "gateway",
      sink: (record) => {
        records.push(record);
      },
    }).child({ agentId: "notes" });
    log.info("request");
    await Promise.resolve();
    expect(records[0]?.agentId).toBe("notes");
  });
});
