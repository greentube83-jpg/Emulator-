import { randomUUID } from "node:crypto";
import type { Express, Request, Response } from "express";
import { requireAgentScope, type AgentIdentity } from "./platformAgentAuth";
import {
  createAgentBuildTask,
  getAgentBuildTaskForAgent,
  listAgentAuditEventsForAgent,
  updateAgentBuildTask,
  type AgentBuildTaskState,
} from "./platformAgentBuildStore";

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
      status: "PARTIAL",
      description:
        "GitHub Actions builds the platform debug APK; consult the exact run for current build and emulator evidence.",
    },
    {
      id: "android-emulator-smoke-test",
      status: "PARTIAL",
      description:
        "Run 19 booted the API 35 emulator, installed the self-contained APK, and retained a screenshot/UI hierarchy of the rendered FrameCheck interface with no detected startup error. This is startup smoke evidence only, not functional QA or physical-device verification.",
    },
    {
      id: "rest-capability-discovery",
      status: "REAL + VERIFIED",
      description: "Public machine-readable capability discovery is available.",
    },
    {
      id: "agent-rate-limiting",
      status: "PARTIAL",
      description:
        "Authenticated REST and MCP calls share a bounded per-process fixed-window per-agent limiter. It does not protect unauthenticated traffic, persist across restarts, or coordinate limits across replicas.",
    },
    {
      id: "rest-agent-build-dispatch",
      status: "PARTIAL",
      description:
        "Scoped bearer authentication and workflow dispatch are implemented; operation requires configured hashed agent tokens, a repository allowlist, and a server-side GitHub Actions token.",
    },
    {
      id: "rest-agent-build-status",
      status: "PARTIAL",
      description:
        "Agent-scoped workflow status lookup is implemented and requires agent credentials plus server-side GitHub read access.",
    },
    {
      id: "rest-agent-artifact-metadata",
      status: "PARTIAL",
      description:
        "Scoped artifact metadata and download-path lookup are implemented; the download endpoint validates run membership and redirects to a short-lived HTTPS GitHub archive URL. Live credentials are not configured here.",
    },
    {
      id: "mcp-server",
      status: "PARTIAL",
      description:
        "Authenticated stateless Streamable HTTP MCP exposes capability discovery, scope-gated GitHub build dispatch, exact request status, and artifact metadata with authorized REST download paths. MCP does not stream artifact bytes; logs, runtime interaction, and durable MCP sessions are not implemented.",
    },
    {
      id: "persistent-agent-jobs",
      status: "PARTIAL",
      description:
        "MySQL-backed, agent-owned build request records and append-only lifecycle audit events persist dispatch inputs and observed run metadata. GitHub Actions remains the executor; durable queues/workers, cancellation, webhook delivery, and agent coordination are not implemented.",
    },
    {
      id: "interactive-runtime-testing",
      status: "MISSING",
      description:
        "No remote touch, screen streaming, comprehensive UI automation, or regression exploration is available.",
    },
    {
      id: "release-signing-and-publishing",
      status: "PARTIAL",
      description:
        "An approval-gated signed APK/AAB workflow and optional GitHub Release publication are implemented, but protected secrets, environment reviewers, and a hosted release run are not configured here.",
    },
    {
      id: "physical-device-verification",
      status: "BLOCKED",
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
export type DispatchBody = {
  repository?: unknown;
  ref?: unknown;
  gradleTasks?: unknown;
};

export type PlatformApiResult = {
  status: number;
  body: Record<string, unknown>;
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
): Promise<{ run: WorkflowRun | null; errorStatus?: number }> {
  const result = await githubJson<RunPayload>(
    `/repos/${PLATFORM_REPOSITORY}/actions/workflows/${GENERIC_WORKFLOW_FILE}/runs?event=workflow_dispatch&branch=main&per_page=100`,
    token,
  );
  if (!result.ok) return { run: null, errorStatus: result.status };
  return {
    run:
      result.data?.workflow_runs?.find(
        (run) => run.display_title === `agent-build-${requestId}`,
      ) ?? null,
  };
}

function taskStateFromRun(run: WorkflowRun): AgentBuildTaskState {
  if (run.status !== "completed")
    return run.status === "in_progress" ? "running" : "accepted";
  if (run.conclusion === "success") return "completed";
  if (run.conclusion === "cancelled") return "cancelled";
  return "failed";
}

export async function dispatchAgentBuild(
  body: DispatchBody,
  agentId: string,
): Promise<PlatformApiResult> {
  const token = process.env.PLATFORM_GITHUB_ACTIONS_TOKEN;
  if (!token)
    return {
      status: 503,
      body: {
        error: "agent_build_control_not_configured",
        requiredConfiguration: "PLATFORM_GITHUB_ACTIONS_TOKEN",
      },
    };
  const allowlist = allowedRepositories();
  if (!allowlist.size)
    return {
      status: 503,
      body: {
        error: "agent_build_control_not_configured",
        requiredConfiguration: "PLATFORM_ALLOWED_REPOSITORIES",
      },
    };
  const input = parseDispatch(body);
  if (!input)
    return {
      status: 400,
      body: {
        error: "invalid_build_request",
        expected: {
          repository: "owner/repository",
          ref: "branch-or-tag",
          gradleTasks: "space-separated Gradle task names",
        },
      },
    };
  if (!allowlist.has(input.repository))
    return { status: 403, body: { error: "repository_not_allowed" } };

  const requestId = randomUUID();
  try {
    await createAgentBuildTask({
      requestId,
      agentId,
      repository: input.repository,
      ref: input.ref,
      gradleTasks: input.gradleTasks,
    });
  } catch {
    return {
      status: 503,
      body: { error: "agent_task_store_unavailable" },
    };
  }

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
      await updateAgentBuildTask(requestId, agentId, {
        state: "failed",
        failureReason: `GitHub workflow dispatch returned HTTP ${response.status}`,
      });
      return {
        status: 502,
        body: {
          error: "github_workflow_dispatch_failed",
          upstreamStatus: response.status,
          requestId,
        },
      };
    }
    await updateAgentBuildTask(requestId, agentId, { state: "accepted" });
    return {
      status: 202,
      body: {
        requestId,
        state: "dispatch_accepted",
        statusUrl: `/api/platform/v1/builds/${requestId}`,
        limitation:
          "This workflow runs configured Gradle tasks only; generic emulator installation and UI testing are not implemented.",
      },
    };
  } catch {
    try {
      await updateAgentBuildTask(requestId, agentId, {
        state: "dispatch_unknown",
        failureReason:
          "Dispatch or durable state update failed; query this requestId before retrying",
      });
    } catch {
      // The initial durable row remains available for later reconciliation.
    }
    return {
      status: 503,
      body: {
        error: "github_workflow_dispatch_unavailable",
        requestId,
        state: "dispatch_unknown",
      },
    };
  }
}

export async function getAgentBuildStatus(
  requestId: string,
  agentId: string,
): Promise<PlatformApiResult> {
  if (!/^[0-9a-f-]{36}$/i.test(requestId))
    return { status: 400, body: { error: "invalid_request_id" } };
  let task;
  try {
    task = await getAgentBuildTaskForAgent(requestId, agentId);
  } catch {
    return {
      status: 503,
      body: { error: "agent_task_store_unavailable" },
    };
  }
  if (!task) return { status: 404, body: { error: "build_request_not_found" } };

  const token = process.env.PLATFORM_GITHUB_ACTIONS_TOKEN;
  if (!token)
    return {
      status: 503,
      body: {
        error: "agent_build_control_not_configured",
        requiredConfiguration: "PLATFORM_GITHUB_ACTIONS_TOKEN",
      },
    };
  try {
    const lookup = await findAgentRun(requestId, token);
    if (lookup.errorStatus)
      return {
        status: 502,
        body: {
          error: "github_status_unavailable",
          upstreamStatus: lookup.errorStatus,
        },
      };
    const run = lookup.run;
    if (!run)
      return {
        status: 202,
        body: {
          requestId,
          state: task.state,
          runVisible: false,
          createdAt: task.createdAt,
        },
      };
    let persistentStateUpdated = true;
    try {
      await updateAgentBuildTask(requestId, agentId, {
        state: taskStateFromRun(run),
        githubRunId: String(run.id),
        githubStatus: run.status,
        conclusion: run.conclusion,
        sourceCommit: run.head_sha,
        runUrl: run.html_url,
        failureReason:
          run.conclusion && run.conclusion !== "success"
            ? `GitHub Actions concluded: ${run.conclusion}`
            : null,
      });
    } catch {
      persistentStateUpdated = false;
    }
    return {
      status: 200,
      body: {
        requestId,
        state: taskStateFromRun(run),
        persistentStateUpdated,
        runId: run.id,
        url: run.html_url,
        status: run.status,
        conclusion: run.conclusion,
        sourceCommit: run.head_sha,
        createdAt: run.created_at,
        trigger: run.event,
      },
    };
  } catch {
    return { status: 503, body: { error: "github_status_unavailable" } };
  }
}

export async function getAgentBuildAudit(
  requestId: string,
  agentId: string,
): Promise<PlatformApiResult> {
  if (!/^[0-9a-f-]{36}$/i.test(requestId))
    return { status: 400, body: { error: "invalid_request_id" } };
  try {
    const events = await listAgentAuditEventsForAgent(requestId, agentId);
    if (events.length === 0)
      return { status: 404, body: { error: "build_request_not_found" } };
    return {
      status: 200,
      body: {
        requestId,
        events,
        evidenceBoundary:
          "Audit events record platform-observed lifecycle actions; they do not by themselves prove a build, emulator, release, or physical-device test passed.",
      },
    };
  } catch {
    return { status: 503, body: { error: "agent_task_store_unavailable" } };
  }
}

export async function getAgentBuildArtifacts(
  requestId: string,
  agentId: string,
): Promise<PlatformApiResult> {
  if (!/^[0-9a-f-]{36}$/i.test(requestId))
    return { status: 400, body: { error: "invalid_request_id" } };
  let task;
  try {
    task = await getAgentBuildTaskForAgent(requestId, agentId);
  } catch {
    return {
      status: 503,
      body: { error: "agent_task_store_unavailable" },
    };
  }
  if (!task) return { status: 404, body: { error: "build_request_not_found" } };

  const token = process.env.PLATFORM_GITHUB_ACTIONS_TOKEN;
  if (!token)
    return {
      status: 503,
      body: {
        error: "agent_build_control_not_configured",
        requiredConfiguration: "PLATFORM_GITHUB_ACTIONS_TOKEN",
      },
    };
  try {
    const lookup = await findAgentRun(requestId, token);
    if (lookup.errorStatus)
      return {
        status: 502,
        body: {
          error: "github_status_unavailable",
          upstreamStatus: lookup.errorStatus,
        },
      };
    const run = lookup.run;
    if (!run)
      return {
        status: 404,
        body: { error: "build_run_not_found", requestId },
      };
    const result = await githubJson<ArtifactPayload>(
      `/repos/${PLATFORM_REPOSITORY}/actions/runs/${run.id}/artifacts`,
      token,
    );
    if (!result.ok)
      return {
        status: 502,
        body: {
          error: "github_artifact_metadata_unavailable",
          upstreamStatus: result.status,
        },
      };
    return {
      status: 200,
      body: {
        requestId,
        runId: run.id,
        artifacts: (result.data?.artifacts ?? []).map(
          ({ id, name, size_in_bytes, expired, created_at }) => ({
            id,
            name,
            sizeBytes: size_in_bytes,
            expired,
            createdAt: created_at,
            downloadPath: `/api/platform/v1/builds/${requestId}/artifacts/${id}/download`,
          }),
        ),
        download:
          "Follow a returned downloadPath with the same artifacts:read bearer token. The endpoint verifies run membership and redirects to GitHub's short-lived signed archive URL without storing or logging it.",
      },
    };
  } catch {
    return {
      status: 503,
      body: { error: "github_artifact_metadata_unavailable" },
    };
  }
}

export async function getAgentArtifactDownload(
  requestId: string,
  rawArtifactId: string,
  agentId: string,
): Promise<PlatformApiResult> {
  if (!/^[0-9a-f-]{36}$/i.test(requestId))
    return { status: 400, body: { error: "invalid_request_id" } };
  if (!/^[1-9][0-9]{0,15}$/.test(rawArtifactId))
    return { status: 400, body: { error: "invalid_artifact_id" } };
  const artifactId = Number(rawArtifactId);
  if (!Number.isSafeInteger(artifactId))
    return { status: 400, body: { error: "invalid_artifact_id" } };
  let task;
  try {
    task = await getAgentBuildTaskForAgent(requestId, agentId);
  } catch {
    return {
      status: 503,
      body: { error: "agent_task_store_unavailable" },
    };
  }
  if (!task) return { status: 404, body: { error: "build_request_not_found" } };

  const token = process.env.PLATFORM_GITHUB_ACTIONS_TOKEN;
  if (!token)
    return {
      status: 503,
      body: {
        error: "agent_build_control_not_configured",
        requiredConfiguration: "PLATFORM_GITHUB_ACTIONS_TOKEN",
      },
    };

  try {
    const lookup = await findAgentRun(requestId, token);
    if (lookup.errorStatus)
      return {
        status: 502,
        body: {
          error: "github_status_unavailable",
          upstreamStatus: lookup.errorStatus,
        },
      };
    if (!lookup.run)
      return {
        status: 404,
        body: { error: "build_run_not_found", requestId },
      };

    const listed = await githubJson<ArtifactPayload>(
      `/repos/${PLATFORM_REPOSITORY}/actions/runs/${lookup.run.id}/artifacts`,
      token,
    );
    if (!listed.ok)
      return {
        status: 502,
        body: {
          error: "github_artifact_metadata_unavailable",
          upstreamStatus: listed.status,
        },
      };
    const artifact = listed.data?.artifacts?.find(
      (candidate) => candidate.id === artifactId,
    );
    if (!artifact)
      return { status: 404, body: { error: "artifact_not_found_for_build" } };
    if (artifact.expired)
      return { status: 410, body: { error: "artifact_expired" } };

    const response = await fetch(
      `${GITHUB_API}/repos/${PLATFORM_REPOSITORY}/actions/artifacts/${artifactId}/zip`,
      {
        headers: githubHeaders(token),
        redirect: "manual",
        signal: AbortSignal.timeout(12_000),
      },
    );
    if (![301, 302, 303].includes(response.status))
      return {
        status: response.status === 404 ? 404 : 502,
        body: {
          error: "github_artifact_download_unavailable",
          upstreamStatus: response.status,
        },
      };
    const location = response.headers.get("location");
    if (!location)
      return {
        status: 502,
        body: { error: "github_artifact_redirect_missing" },
      };
    let target: URL;
    try {
      target = new URL(location);
    } catch {
      return {
        status: 502,
        body: { error: "github_artifact_redirect_invalid" },
      };
    }
    if (target.protocol !== "https:")
      return {
        status: 502,
        body: { error: "github_artifact_redirect_invalid" },
      };
    return { status: 302, body: { location: target.toString() } };
  } catch {
    return {
      status: 503,
      body: { error: "github_artifact_download_unavailable" },
    };
  }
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
      const identity = res.locals.agent as AgentIdentity;
      const result = await dispatchAgentBuild(req.body ?? {}, identity.agentId);
      res.status(result.status).json(result.body);
    },
  );

  app.get(
    "/api/platform/v1/builds/:requestId",
    requireAgentScope("build:read"),
    async (req, res) => {
      const identity = res.locals.agent as AgentIdentity;
      const result = await getAgentBuildStatus(
        req.params.requestId,
        identity.agentId,
      );
      res.status(result.status).json(result.body);
    },
  );

  app.get(
    "/api/platform/v1/builds/:requestId/artifacts",
    requireAgentScope("artifacts:read"),
    async (req, res) => {
      const identity = res.locals.agent as AgentIdentity;
      const result = await getAgentBuildArtifacts(
        req.params.requestId,
        identity.agentId,
      );
      res.status(result.status).json(result.body);
    },
  );

  app.get(
    "/api/platform/v1/builds/:requestId/audit",
    requireAgentScope("build:read"),
    async (req, res) => {
      const identity = res.locals.agent as AgentIdentity;
      const result = await getAgentBuildAudit(
        req.params.requestId,
        identity.agentId,
      );
      res.status(result.status).json(result.body);
    },
  );

  app.get(
    "/api/platform/v1/builds/:requestId/artifacts/:artifactId/download",
    requireAgentScope("artifacts:read"),
    async (req, res) => {
      const identity = res.locals.agent as AgentIdentity;
      const result = await getAgentArtifactDownload(
        req.params.requestId,
        req.params.artifactId,
        identity.agentId,
      );
      if (result.status === 302 && typeof result.body.location === "string") {
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("Referrer-Policy", "no-referrer");
        res.setHeader("Location", result.body.location);
        res.status(302).end();
        return;
      }
      res.status(result.status).json(result.body);
    },
  );
}
