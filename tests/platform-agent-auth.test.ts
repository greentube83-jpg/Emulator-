import { createHash, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  authenticateAgent,
  FixedWindowAgentRateLimiter,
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

describe("agent request rate limiting", () => {
  it("limits each identity independently and resets on a new fixed window", () => {
    const limiter = new FixedWindowAgentRateLimiter(2, 1000, 2);
    expect(limiter.consume("agent-a", 0)).toEqual({
      allowed: true,
      retryAfterSeconds: 0,
    });
    expect(limiter.consume("agent-a", 100)).toEqual({
      allowed: true,
      retryAfterSeconds: 0,
    });
    expect(limiter.consume("agent-a", 200)).toEqual({
      allowed: false,
      retryAfterSeconds: 1,
    });
    expect(limiter.consume("agent-b", 200).allowed).toBe(true);
    expect(limiter.consume("agent-a", 1000).allowed).toBe(true);
  });

  it("bounds tracked identities and reclaims expired windows", () => {
    const limiter = new FixedWindowAgentRateLimiter(1, 1000, 1);
    expect(limiter.consume("agent-a", 0).allowed).toBe(true);
    expect(limiter.consume("agent-b", 100).allowed).toBe(false);
    expect(limiter.consume("agent-b", 1000).allowed).toBe(true);
  });
});
