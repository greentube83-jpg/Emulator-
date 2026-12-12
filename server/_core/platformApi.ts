import { randomUUID } from "node:crypto";
import type { Express, Request, Response } from "express";
import { requireAgentScope } from "./platformAgentAuth";

const PLATFORM_REPOSITORY = "greentube83-jpg/Emulator-";
const WORKFLOW_FILE = "android-apk.yml";
const GENERIC_WORKFLOW_FILE = "android-project.yml";
const GITHUB_API = "https://api.github.com";

export const PLATFORM_CAPABILITIES = {
  apiVersion: "v1",
  service: "Emulator- Android Engineering Platform",
  capabilities: [
    {
      id: "android-ci-build",
      status: "partial",
      description:
        "GitHub Actions builds the platform debug APK. The latest hosted emulator run failed to boot; see the workflow run for current evidence.",
    },
    {
      id: "android-emulator-smoke-test",
      status: "blocked",
      description:
        "The APK built, but the most recent hosted emulator timed out during boot before install/launch. Do not treat this capability as currently verified.",
    },
    {
      id: "rest-capability-discovery",
      status: "implemented",
      description: "Public machine-readable capability discovery is available.",
    },
    {
      id: "rest-agent-build-dispatch",
      status: "conditional",
      description:
        "Scoped bearer authentication and workflow dispatch are implemented; operation requires configured hashed agent tokens, a repository allowlist, and a server-side GitHub Actions token.",
    },
    {
      id: "rest-agent-build-status",
      status: "conditional",
      description:
        "Agent-scoped workflow status lookup is implemented and requires agent credentials plus server-side GitHub read access.",
    },
    {
      id: "rest-agent-artifact-metadata",
      status: "conditional",
      description:
        "Build artifact metadata lookup is available; downloading artifact contents through this API is not implemented.",
    },
    {
      id: "mcp-server",
      status: "partial",
      description:
        "Authenticated stateless Streamable HTTP MCP exposes capability discovery and, for build:read agents, latest-build status. Build dispatch, artifact download, logs, and runtime interaction are not MCP tools yet.",
    },
    {
      id: "persistent-agent-jobs",
      status: "partial",
      description:
        "GitHub Actions retains the dispatched workflow execution; no platform-owned durable job database, cancellation, webhook, or coordination service exists.",
    },
    {
      id: "interactive-runtime-testing",
      status: "not-implemented",
      description:
        "No remote touch, screen streaming, comprehensive UI automation, or regression exploration is available.",
    },
    {
      id: "release-signing-and-publishing",
      status: "not-implemented",
      description:
        "No signing credentials, release approval flow, or publication integration is configured.",
    },
    {
      id: "physical-device-verification",
      status: "not-implemented",
      description:
        "Hosted emulator runs do not verify Samsung Galaxy S24 hardware.",
    },
  ],
} as const;

type WorkflowRun = {
  id: number;
  html_url: string;
  status: string;
  conclusion: string | null;
  head_sha: string;
  created_at: string;
  event: string;
  display_title?: string;
};

type RunPayload = { workflow_runs?: WorkflowRun[] };
type ArtifactPayload = {
  artifacts?: Array<{
    id: number;
    name: string;
    size_in_bytes: number;
    expired: boolean;
    created_at: string;
    archive_download_url: string;
  }>;
};
type DispatchBody = {
  repository?: unknown;
  ref?: unknown;
  gradleTasks?: unknown;
};

function githubHeaders(token: string) {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "emulator-android-engineering-platform",
  };
}

function allowedRepositories(): Set<string> {
  return new Set(
    (process.env.PLATFORM_ALLOWED_REPOSITORIES ?? "")
      .split(",")
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function parseDispatch(
  body: DispatchBody,
): { repository: string; ref: string; gradleTasks: string } | null {
  if (
    typeof body.repository !== "string" ||
    typeof body.ref !== "string" ||
    typeof body.gradleTasks !== "string"
  )
    return null;
  const repository = body.repository
    .trim()
    .replace(/^https:\/\/github\.com\//i, "")
    .replace(/\.git$/i, "")
    .toLowerCase();
  if (!/^[a-z0-9_.-]{1,39}\/[a-z0-9_.-]{1,100}$/.test(repository)) return null;
  const ref = body.ref.trim();
  if (
    !/^[A-Za-z0-9_./-]{1,200}$/.test(ref) ||
    ref.startsWith("-") ||
    ref.includes("..") ||
    ref.includes("//")
  )
    return null;
  const gradleTasks = body.gradleTasks.trim();
  const tasks = gradleTasks.split(/\s+/);
  if (
    !gradleTasks ||
    gradleTasks.length > 500 ||
    tasks.length > 30 ||
    tasks.some((task) => !/^:?[A-Za-z0-9_.:-]+$/.test(task))
  )
    return null;
  return { repository, ref, gradleTasks: tasks.join(" ") };
}

async function githubJson<T>(
  path: string,
  token: string,
): Promise<{ ok: boolean; status: number; data?: T }> {
  const response = await fetch(`${GITHUB_API}${path}`, {
    headers: githubHeaders(token),
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) return { ok: false, status: response.status };
  return {
    ok: true,
    status: response.status,
    data: (await response.json()) as T,
  };
}

async function findAgentRun(
  requestId: string,
  token: string,
): Promise<WorkflowRun | null> {
  const result = await githubJson<RunPayload>(
    `/repos/${PLATFORM_REPOSITORY}/actions/workflows/${GENERIC_WORKFLOW_FILE}/runs?event=workflow_dispatch&branch=main&per_page=100`,
    token,
  );
  if (!result.ok) return null;
  return (
    result.data?.workflow_runs?.find(
      (run) => run.display_title === `agent-build-${requestId}`,
    ) ?? null
  );
}

function failConfiguration(res: Response, variable: string) {
  res.status(503).json({
    error: "agent_build_control_not_configured",
    requiredConfiguration: variable,
  });
}

export function registerPlatformApi(app: Express) {
  app.get("/api/platform/v1/capabilities", (_req, res) => {
    res.setHeader("Cache-Control", "public, max-age=60");
    res.json(PLATFORM_CAPABILITIES);
  });

  app.get("/api/platform/v1/builds/latest", async (_req, res) => {
    try {
      const url = `${GITHUB_API}/repos/${PLATFORM_REPOSITORY}/actions/workflows/${WORKFLOW_FILE}/runs?branch=main&per_page=1`;
      const response = await fetch(url, {
        headers: {
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "emulator-android-engineering-platform",
        },
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) {
        res.status(502).json({ error: "github_status_unavailable" });
        return;
      }
      const payload = (await response.json()) as RunPayload;
      const run = payload.workflow_runs?.[0];
      res.setHeader("Cache-Control", "public, max-age=15");
      res.json({
        run: run
          ? {
              id: run.id,
              url: run.html_url,
              status: run.status,
              conclusion: run.conclusion,
              commitSha: run.head_sha,
              createdAt: run.created_at,
              trigger: run.event,
            }
          : null,
      });
    } catch {
      res.status(503).json({ error: "github_status_unavailable" });
    }
  });

  app.post(
    "/api/platform/v1/builds",
    requireAgentScope("build:dispatch"),
    async (req: Request<unknown, unknown, DispatchBody>, res) => {
      const token = process.env.PLATFORM_GITHUB_ACTIONS_TOKEN;
      if (!token)
        return failConfiguration(res, "PLATFORM_GITHUB_ACTIONS_TOKEN");
      const allowlist = allowedRepositories();
      if (!allowlist.size)
        return failConfiguration(res, "PLATFORM_ALLOWED_REPOSITORIES");
      const input = parseDispatch(req.body ?? {});
      if (!input) {
        res.status(400).json({
          error: "invalid_build_request",
          expected: {
            repository: "owner/repository",
            ref: "branch-or-tag",
            gradleTasks: "space-separated Gradle task names",
          },
        });
        return;
      }
      if (!allowlist.has(input.repository)) {
        res.status(403).json({ error: "repository_not_allowed" });
        return;
      }
      const requestId = randomUUID();
      try {
        const response = await fetch(
          `${GITHUB_API}/repos/${PLATFORM_REPOSITORY}/actions/workflows/${GENERIC_WORKFLOW_FILE}/dispatches`,
          {
            method: "POST",
            headers: {
              ...githubHeaders(token),
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              ref: "main",
              inputs: {
                repository: `https://github.com/${input.repository}`,
                ref: input.ref,
                gradle_tasks: input.gradleTasks,
                emulator_smoke: "false",
                request_id: requestId,
              },
            }),
            signal: AbortSignal.timeout(12_000),
          },
        );
        if (response.status !== 204) {
          res
            .status(
              response.status === 401 || response.status === 403 ? 502 : 502,
            )
            .json({
              error: "github_workflow_dispatch_failed",
              upstreamStatus: response.status,
            });
          return;
        }
        res.status(202).json({
          requestId,
          state: "dispatch_accepted",
          statusUrl: `/api/platform/v1/builds/${requestId}`,
          limitation:
            "This workflow runs configured Gradle tasks only; generic emulator installation and UI testing are not implemented.",
        });
      } catch {
        res.status(503).json({ error: "github_workflow_dispatch_unavailable" });
      }
    },
  );

  app.get(
    "/api/platform/v1/builds/:requestId",
    requireAgentScope("build:read"),
    async (req, res) => {
      if (!/^[0-9a-f-]{36}$/i.test(req.params.requestId)) {
        res.status(400).json({ error: "invalid_request_id" });
        return;
      }
      const token = process.env.PLATFORM_GITHUB_ACTIONS_TOKEN;
      if (!token)
        return failConfiguration(res, "PLATFORM_GITHUB_ACTIONS_TOKEN");
      try {
        const run = await findAgentRun(req.params.requestId, token);
        if (!run) {
          res.status(404).json({
            error: "build_run_not_found_or_not_yet_visible",
            requestId: req.params.requestId,
          });
          return;
        }
        res.json({
          requestId: req.params.requestId,
          runId: run.id,
          url: run.html_url,
          status: run.status,
          conclusion: run.conclusion,
          sourceCommit: run.head_sha,
          createdAt: run.created_at,
          trigger: run.event,
        });
      } catch {
        res.status(503).json({ error: "github_status_unavailable" });
      }
    },
  );

  app.get(
    "/api/platform/v1/builds/:requestId/artifacts",
    requireAgentScope("artifacts:read"),
    async (req, res) => {
      if (!/^[0-9a-f-]{36}$/i.test(req.params.requestId)) {
        res.status(400).json({ error: "invalid_request_id" });
        return;
      }
      const token = process.env.PLATFORM_GITHUB_ACTIONS_TOKEN;
      if (!token)
        return failConfiguration(res, "PLATFORM_GITHUB_ACTIONS_TOKEN");
      try {
        const run = await findAgentRun(req.params.requestId, token);
        if (!run) {
          res.status(404).json({
            error: "build_run_not_found",
            requestId: req.params.requestId,
          });
          return;
        }
        const result = await githubJson<ArtifactPayload>(
          `/repos/${PLATFORM_REPOSITORY}/actions/runs/${run.id}/artifacts`,
          token,
        );
        if (!result.ok) {
          res.status(502).json({
            error: "github_artifact_metadata_unavailable",
            upstreamStatus: result.status,
          });
          return;
        }
        res.json({
          requestId: req.params.requestId,
          runId: run.id,
          artifacts: (result.data?.artifacts ?? []).map(
            ({ id, name, size_in_bytes, expired, created_at }) => ({
              id,
              name,
              sizeBytes: size_in_bytes,
              expired,
              createdAt: created_at,
            }),
          ),
          download:
            "Artifact byte proxy/download is not implemented; use the linked GitHub run with appropriately authorized GitHub access.",
        });
      } catch {
        res.status(503).json({ error: "github_artifact_metadata_unavailable" });
      }
    },
  );
}
