import { describe, expect, it } from "vitest";
import { shellEnv } from "./shell.js";

describe("shellEnv", () => {
  it("strips model keys from the child environment", () => {
    const previousOpenRouter = process.env.OPENROUTER_API_KEY;
    const previousOpenAI = process.env.OPENAI_API_KEY;
    process.env.OPENROUTER_API_KEY = "or-secret";
    process.env.OPENAI_API_KEY = "oa-secret";
    try {
      const env = shellEnv();
      expect(env.OPENROUTER_API_KEY).toBeUndefined();
      expect(env.OPENAI_API_KEY).toBeUndefined();
    } finally {
      restore("OPENROUTER_API_KEY", previousOpenRouter);
      restore("OPENAI_API_KEY", previousOpenAI);
    }
  });
});

function restore(key: string, value: string | undefined): void {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}
