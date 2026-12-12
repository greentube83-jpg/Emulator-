import { createHash, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  authenticateAgent,
  parseAgentRegistry,
} from "../server/_core/platformAgentAuth";

describe("platform agent credential verification", () => {
  const token = randomBytes(32).toString("hex");
  const hash = createHash("sha256").update(token).digest("hex");
  const registry = parseAgentRegistry(
    JSON.stringify({
      [hash]: { agentId: "ci-agent", scopes: ["build:dispatch", "build:read"] },
    }),
  );

  it("authenticates a valid bearer token without storing its plaintext in the registry", () => {
    expect(registry).not.toBeNull();
    expect(authenticateAgent(`Bearer ${token}`, registry)).toEqual({
      agentId: "ci-agent",
      scopes: ["build:dispatch", "build:read"],
    });
  });

  it("rejects invalid credentials and non-bearer authorization", () => {
    expect(authenticateAgent(`Bearer ${"a".repeat(64)}`, registry)).toBeNull();
    expect(authenticateAgent(token, registry)).toBeNull();
    expect(authenticateAgent(undefined, registry)).toBeNull();
  });

  it("fails closed for missing or malformed configuration and unknown scopes", () => {
    expect(parseAgentRegistry(undefined)).toBeNull();
    expect(parseAgentRegistry("not-json")).toBeNull();
    expect(
      parseAgentRegistry(
        JSON.stringify({ [hash]: { agentId: "ci-agent", scopes: ["admin"] } }),
      ),
    ).toBeNull();
  });
});
