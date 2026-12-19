import { describe, expect, it } from "vitest";
import { containsSecret, redactJson, redactText, redactValue } from "./redact.js";

describe("redact", () => {
  it("strips bearer tokens and api key assignments", () => {
    const text = redactText("Authorization Bearer abcdefghijk and OPENAI_API_KEY=sk-secretvalue");
    expect(text).not.toContain("abcdefghijk");
    expect(text).not.toContain("sk-secretvalue");
    expect(text).toContain("[redacted]");
  });

  it("redacts secret object keys", () => {
    const value = redactValue({
      authorization: "Bearer secret-token",
      apiKey: "sk-live-secret",
      tool: "git_read",
    }) as Record<string, unknown>;
    expect(value.authorization).toBe("[redacted]");
    expect(value.apiKey).toBe("[redacted]");
    expect(value.tool).toBe("git_read");
  });

  it("clips long debug payloads", () => {
    const text = redactJson({ body: "x".repeat(5000) });
    expect(text.length).toBeLessThan(4100);
    expect(containsSecret("OPENROUTER_API_KEY=abcd")).toBe(true);
  });

  it("drops undefined debug fields", () => {
    expect(redactJson({ content: "pong", tool_calls: undefined })).toBe('{"content":"pong"}');
  });
});
