import type { Express, Request, Response } from "express";
import { NodeStreamableHTTPServerTransport } from "@modelcontextprotocol/node";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod/v4";
import {
  authenticateAgent,
  parseAgentRegistry,
  platformAgentRateLimiter,
} from "./platformAgentAuth";
import {
  dispatchAgentBuild,
  getAgentBuildAudit,
  getAgentBuildArtifacts,
  getAgentBuildStatus,
  PLATFORM_CAPABILITIES,
} from "./platformApi";

const REPOSITORY = "greentube83-jpg/Emulator-";
const WORKFLOW_FILE = "android-apk.yml";

type LatestRun = {
  id: number;
  html_url: string;
  status: string;
  conclusion: string | null;
  head_sha: string;
  created_at: string;
  event: string;
};

async function latestBuild() {
  const response = await fetch(
    `https://api.github.com/repos/${REPOSITORY}/actions/workflows/${WORKFLOW_FILE}/runs?branch=main&per_page=1`,
    {
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "emulator-android-engineering-platform",
      },
      signal: AbortSignal.timeout(8_000),
    },
  );
  if (!response.ok)
    throw new Error(`GitHub Actions status returned ${response.status}`);
  const payload = (await response.json()) as { workflow_runs?: LatestRun[] };
  const run = payload.workflow_runs?.[0] ?? null;
  return run
    ? {
        runId: run.id,
        url: run.html_url,
        status: run.status,
        conclusion: run.conclusion,
        workflowCommit: run.head_sha,
        createdAt: run.created_at,
        trigger: run.event,
        evidenceBoundary:
          "A successful Android Emulator smoke test is not physical-device verification.",
      }
    : null;
}

function jsonToolResult(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value) }] };
}

function apiToolResult(status: number, body: Record<string, unknown>) {
  return {
    ...jsonToolResult(body),
    ...(status >= 400 ? { isError: true } : {}),
  };
}

function rejectUnauthenticated(req: Request, res: Response): boolean {
  const registry = parseAgentRegistry(process.env.PLATFORM_AGENT_TOKENS_JSON);
  if (!registry) {
    res.status(503).json({ error: "agent_auth_not_configured" });
    return true;
  }
  const identity = authenticateAgent(req.header("authorization"), registry);
  if (!identity) {
    res.status(401).json({ error: "invalid_agent_credentials" });
    return true;
  }
  const rate = platformAgentRateLimiter.consume(identity.agentId);
  if (!rate.allowed) {
    res.setHeader("Retry-After", String(rate.retryAfterSeconds));
    res.status(429).json({ error: "agent_rate_limit_exceeded" });
    return true;
  }
  res.locals.agent = identity;
  return false;
}

export function registerPlatformMcp(app: Express) {
  app.post("/api/platform/v1/mcp", async (req, res) => {
    if (rejectUnauthenticated(req, res)) return;
    if (JSON.stringify(req.body ?? {}).length > 1_000_000) {
      res.status(413).json({ error: "mcp_request_too_large" });
      return;
    }

    const identity = res.locals.agent as { agentId: string; scopes: string[] };
    const server = new McpServer({
      name: "emulator-android-engineering-platform",
      version: "1.0.0",
    });

    server.registerTool(
      "platform_capabilities",
      {
        description:
          "Discover platform capabilities using only REAL + VERIFIED, UNVERIFIED, PARTIAL, MISSING, or BLOCKED statuses. Statuses describe observed behavior and do not imply unverified tests passed.",
        inputSchema: z.object({}),
      },
      async () => jsonToolResult(PLATFORM_CAPABILITIES),
    );

    if (identity.scopes.includes("build:dispatch")) {
      server.registerTool(
        "platform_dispatch_build",
        {
          description:
            "Dispatch an allowlisted Gradle build through GitHub Actions. Acceptance means only that GitHub accepted the request; it does not mean the build or runtime tests passed.",
          inputSchema: z.object({
            repository: z.string(),
            ref: z.string(),
            gradleTasks: z.string(),
          }),
        },
        async ({ repository, ref, gradleTasks }) => {
          const result = await dispatchAgentBuild(
            {
              repository,
              ref,
              gradleTasks,
            },
            identity.agentId,
          );
          return apiToolResult(result.status, result.body);
        },
      );
    }

    if (identity.scopes.includes("build:read")) {
      server.registerTool(
        "platform_build_status",
        {
          description:
            "Look up the exact GitHub Actions build associated with a previously returned requestId. An unknown/not-yet-visible run returns an explicit error rather than a fabricated queued result.",
          inputSchema: z.object({ requestId: z.string().uuid() }),
        },
        async ({ requestId }) => {
          const result = await getAgentBuildStatus(requestId, identity.agentId);
          return apiToolResult(result.status, result.body);
        },
      );

      server.registerTool(
        "platform_latest_build",
        {
          description:
            "Read the latest main-branch Android CI run, workflowCommit, and conclusion for this platform repository. A run is not a pass unless its conclusion is success; emulator success is not physical-device verification.",
          inputSchema: z.object({}),
        },
        async () => {
          try {
            return jsonToolResult({ run: await latestBuild() });
          } catch {
            return jsonToolResult({ error: "github_status_unavailable" });
          }
        },
      );

      server.registerTool(
        "platform_build_audit",
        {
          description:
            "Read append-only, agent-owned lifecycle audit events for a build request. Audit history records platform-observed actions; it does not prove that a build, emulator, release, or physical-device test passed.",
          inputSchema: z.object({ requestId: z.string().uuid() }),
        },
        async ({ requestId }) => {
          const result = await getAgentBuildAudit(requestId, identity.agentId);
          return apiToolResult(result.status, result.body);
        },
      );
    }

    if (identity.scopes.includes("artifacts:read")) {
      server.registerTool(
        "platform_build_artifacts",
        {
          description:
            "Read artifact metadata for the exact build request, including an authenticated relative REST downloadPath. Call that path with the same artifacts:read bearer token; this MCP response does not stream artifact bytes.",
          inputSchema: z.object({ requestId: z.string().uuid() }),
        },
        async ({ requestId }) => {
          const result = await getAgentBuildArtifacts(
            requestId,
            identity.agentId,
          );
          return apiToolResult(result.status, result.body);
        },
      );
    }

    const transport = new NodeStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch {
      if (!res.headersSent)
        res.status(500).json({ error: "mcp_request_failed" });
    }
  });
}
