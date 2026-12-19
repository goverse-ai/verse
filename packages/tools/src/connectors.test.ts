import { describe, expect, it } from "vitest";
import { connectorPublic, parseConnector } from "./connectors.js";

const valid = {
  slug: "echo",
  version: 1,
  name: "Echo",
  transport: "stdio",
  command: "node",
  args: ["server.mjs"],
  env: ["ECHO_TOKEN"],
};

describe("parseConnector", () => {
  it("accepts a stdio connector", () => {
    const parsed = parseConnector(valid, "/tmp/echo", "echo");
    expect(parsed.slug).toBe("echo");
    expect(parsed.env).toEqual(["ECHO_TOKEN"]);
  });

  it("refuses an unknown version", () => {
    expect(() => parseConnector({ ...valid, version: 9 }, "/tmp/echo", "echo")).toThrow(
      /connector version/,
    );
  });

  it("refuses a secret value in env", () => {
    expect(() => parseConnector({ ...valid, env: ["not a name"] }, "/tmp/echo", "echo")).toThrow(
      /environment name/,
    );
  });

  it("never puts a secret value on the public record", () => {
    const parsed = parseConnector(valid, "/tmp/echo", "echo");
    const payload = connectorPublic(parsed, false, { ECHO_TOKEN: "super-secret-value" });
    expect(JSON.stringify(payload)).not.toContain("super-secret-value");
    expect(payload.missing).toEqual([]);
    expect(payload.env).toEqual(["ECHO_TOKEN"]);
  });
});
