import { createHash, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

export type AgentScope = "build:dispatch" | "build:read" | "artifacts:read";
export type AgentIdentity = { agentId: string; scopes: AgentScope[] };
type Registry = Map<string, AgentIdentity>;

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
    res.locals.agent = identity;
    next();
  };
}
