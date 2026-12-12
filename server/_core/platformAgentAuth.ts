import { createHash, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

export type AgentScope = "build:dispatch" | "build:read" | "artifacts:read";
export type AgentIdentity = { agentId: string; scopes: AgentScope[] };
type Registry = Map<string, AgentIdentity>;

type RateBucket = { startedAt: number; count: number };

export class FixedWindowAgentRateLimiter {
  private readonly buckets = new Map<string, RateBucket>();

  constructor(
    private readonly limit: number,
    private readonly windowMs = 60_000,
    private readonly maxAgents = 10_000,
  ) {
    if (!Number.isSafeInteger(limit) || limit < 1)
      throw new Error("rate limit must be a positive integer");
    if (!Number.isSafeInteger(windowMs) || windowMs < 1)
      throw new Error("rate-limit window must be a positive integer");
    if (!Number.isSafeInteger(maxAgents) || maxAgents < 1)
      throw new Error("rate-limit key bound must be a positive integer");
  }

  consume(
    agentId: string,
    now = Date.now(),
  ): {
    allowed: boolean;
    retryAfterSeconds: number;
  } {
    const current = this.buckets.get(agentId);
    if (
      current &&
      now >= current.startedAt &&
      now - current.startedAt < this.windowMs
    ) {
      if (current.count >= this.limit)
        return {
          allowed: false,
          retryAfterSeconds: Math.max(
            1,
            Math.ceil((current.startedAt + this.windowMs - now) / 1000),
          ),
        };
      current.count += 1;
      return { allowed: true, retryAfterSeconds: 0 };
    }

    if (!current && this.buckets.size >= this.maxAgents) {
      for (const [key, bucket] of this.buckets) {
        if (now < bucket.startedAt || now - bucket.startedAt >= this.windowMs)
          this.buckets.delete(key);
      }
      if (this.buckets.size >= this.maxAgents)
        return {
          allowed: false,
          retryAfterSeconds: Math.ceil(this.windowMs / 1000),
        };
    }
    this.buckets.set(agentId, { startedAt: now, count: 1 });
    return { allowed: true, retryAfterSeconds: 0 };
  }
}

const configuredRateLimit = Number(
  process.env.PLATFORM_AGENT_REQUESTS_PER_MINUTE ?? "120",
);
export const platformAgentRateLimiter = new FixedWindowAgentRateLimiter(
  Number.isSafeInteger(configuredRateLimit) && configuredRateLimit > 0
    ? configuredRateLimit
    : 120,
);

const KNOWN_SCOPES = new Set<AgentScope>([
  "build:dispatch",
  "build:read",
  "artifacts:read",
]);

export function parseAgentRegistry(raw: string | undefined): Registry | null {
  if (!raw) return null;
  try {
    const input: unknown = JSON.parse(raw);
    if (!input || typeof input !== "object" || Array.isArray(input))
      return null;
    const registry: Registry = new Map();
    for (const [hash, value] of Object.entries(input)) {
      if (
        !/^[a-f0-9]{64}$/i.test(hash) ||
        !value ||
        typeof value !== "object" ||
        Array.isArray(value)
      )
        return null;
      const record = value as { agentId?: unknown; scopes?: unknown };
      if (
        typeof record.agentId !== "string" ||
        !/^[A-Za-z0-9._-]{1,80}$/.test(record.agentId)
      )
        return null;
      if (
        !Array.isArray(record.scopes) ||
        record.scopes.length === 0 ||
        record.scopes.some(
          (scope) =>
            typeof scope !== "string" || !KNOWN_SCOPES.has(scope as AgentScope),
        )
      )
        return null;
      registry.set(hash.toLowerCase(), {
        agentId: record.agentId,
        scopes: [...new Set(record.scopes as AgentScope[])],
      });
    }
    return registry.size ? registry : null;
  } catch {
    return null;
  }
}

export function authenticateAgent(
  authorization: string | undefined,
  registry: Registry | null,
): AgentIdentity | null {
  if (!registry || !authorization?.startsWith("Bearer ")) return null;
  const token = authorization.slice(7);
  if (token.length < 32 || token.length > 512 || /\s/.test(token)) return null;
  const digest = createHash("sha256").update(token, "utf8").digest();
  let match: AgentIdentity | null = null;
  for (const [configuredHash, identity] of registry) {
    const expected = Buffer.from(configuredHash, "hex");
    if (expected.length === digest.length && timingSafeEqual(digest, expected))
      match = identity;
  }
  return match;
}

export function requireAgentScope(scope: AgentScope) {
  return (req: Request, res: Response, next: NextFunction) => {
    const registry = parseAgentRegistry(process.env.PLATFORM_AGENT_TOKENS_JSON);
    if (!registry) {
      res.status(503).json({ error: "agent_auth_not_configured" });
      return;
    }
    const identity = authenticateAgent(req.header("authorization"), registry);
    if (!identity) {
      res.status(401).json({ error: "invalid_agent_credentials" });
      return;
    }
    if (!identity.scopes.includes(scope)) {
      res
        .status(403)
        .json({ error: "agent_scope_required", requiredScope: scope });
      return;
    }
    const rate = platformAgentRateLimiter.consume(identity.agentId);
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfterSeconds));
      res.status(429).json({ error: "agent_rate_limit_exceeded" });
      return;
    }
    res.locals.agent = identity;
    next();
  };
}
