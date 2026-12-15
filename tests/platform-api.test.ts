import { createHash, randomBytes } from "node:crypto";
import express from "express";
import { createServer, type Server } from "node:http";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const agentBuildStoreMocks = vi.hoisted(() => ({
  createAgentBuildTask: vi.fn(),
  getAgentBuildTaskForAgent: vi.fn(),
  listAgentAuditEventsForAgent: vi.fn(),
  updateAgentBuildTask: vi.fn(),
}));
vi.mock("../server/_core/platformAgentBuildStore", () => agentBuildStoreMocks);

import {
  PLATFORM_CAPABILITIES,
  parseDispatch,
  registerPlatformApi,
} from "../server/_core/platformApi";
import { platformAgentRateLimiter } from "../server/_core/platformAgentAuth";
import {
  makeMalformedReportArchive,
  makeReportArchive,
  provenanceReport,
  provenanceRun,
} from "./platform-provenance-fixtures";

let server: Server;
let baseUrl: string;

beforeEach(() => {
  agentBuildStoreMocks.createAgentBuildTask.mockResolvedValue(undefined);
  agentBuildStoreMocks.getAgentBuildTaskForAgent.mockResolvedValue(null);
  agentBuildStoreMocks.listAgentAuditEventsForAgent.mockResolvedValue([]);
  agentBuildStoreMocks.updateAgentBuildTask.mockResolvedValue(undefined);
});

beforeAll(async () => {
  const app = express();
  registerPlatformApi(app);
  server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("test server did not bind");
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  if (server)
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
});

type ProvenanceFetchOptions = {
  run?: Omit<Partial<typeof provenanceRun>, "status" | "conclusion"> & {
    status?: string;
    conclusion?: string | null;
  };
  report?: Record<string, unknown>;
  artifactItems?: Array<Record<string, unknown>>;
  artifactListStatus?: number;
  archive?: Buffer;
  redirectLocation?: string;
};

function mockProvenanceFetch(options: ProvenanceFetchOptions = {}) {
  const originalFetch = globalThis.fetch;
  const archive = options.archive ?? makeReportArchive(options.report);
  const run = { ...provenanceRun, ...options.run };
  const expectedReportArtifact = {
    id: 123,
    name: `external-android-report-${run.id}`,
    size_in_bytes: archive.length,
    expired: false,
    created_at: "2026-12-12T05:09:00Z",
  };
  const artifactItems = options.artifactItems ?? [expectedReportArtifact];
  const calls: string[] = [];
  const externalAuthorization: Array<string | null> = [];
  vi.stubGlobal(
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      calls.push(url.toString());
      if (url.hostname === "api.github.com") {
        if (
          url.pathname.includes("/actions/workflows/android-project.yml/runs")
        )
          return new Response(JSON.stringify({ workflow_runs: [run] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        if (url.pathname.endsWith(`/actions/runs/${run.id}/artifacts`))
          return new Response(JSON.stringify({ artifacts: artifactItems }), {
            status: options.artifactListStatus ?? 200,
            headers: { "Content-Type": "application/json" },
          });
        if (url.pathname.endsWith("/actions/artifacts/123/zip"))
          return new Response(null, {
            status: 302,
            headers: {
              Location:
                options.redirectLocation ??
                "https://provenance-artifacts.blob.core.windows.net/reports/archive.zip?sig=test",
            },
          });
        throw new Error(`Unexpected GitHub API request: ${url}`);
      }
      if (url.hostname === "provenance-artifacts.blob.core.windows.net") {
        externalAuthorization.push(
          new Headers(init?.headers).get("authorization"),
        );
        return new Response(new Uint8Array(archive), { status: 200 });
      }
      return originalFetch(input, init);
    },
  );
  return { calls, externalAuthorization };
}

async function requestRestProvenanceStatus(
  options: ProvenanceFetchOptions = {},
  taskOverrides: Record<string, unknown> = {},
) {
  const agentToken = randomBytes(32).toString("hex");
  const agentTokenHash = createHash("sha256").update(agentToken).digest("hex");
  const priorRegistry = process.env.PLATFORM_AGENT_TOKENS_JSON;
  const priorGitHubToken = process.env.PLATFORM_GITHUB_ACTIONS_TOKEN;
  const agentId = "status-provenance-test";
  const requestId = provenanceRun.display_title.replace(
    /^(?:agent-build|external-android)-/,
    "",
  );
  process.env.PLATFORM_AGENT_TOKENS_JSON = JSON.stringify({
    [agentTokenHash]: { agentId, scopes: ["build:read"] },
  });
  process.env.PLATFORM_GITHUB_ACTIONS_TOKEN = "server-only-github-token";
  agentBuildStoreMocks.getAgentBuildTaskForAgent.mockResolvedValueOnce({
    requestId,
    agentId,
    repository: "example/mobile",
    ref: "main",
    state: "accepted",
    createdAt: new Date("2026-12-12T05:07:00Z"),
    ...taskOverrides,
  });
  const artifactFetch = mockProvenanceFetch(options);
  try {
    const response = await fetch(
      `${baseUrl}/api/platform/v1/builds/${requestId}`,
      { headers: { Authorization: `Bearer ${agentToken}` } },
    );
    return {
      status: response.status,
      body: (await response.json()) as Record<string, unknown>,
      ...artifactFetch,
      requestId,
      agentId,
    };
  } finally {
    vi.unstubAllGlobals();
    if (priorRegistry === undefined)
      delete process.env.PLATFORM_AGENT_TOKENS_JSON;
    else process.env.PLATFORM_AGENT_TOKENS_JSON = priorRegistry;
    if (priorGitHubToken === undefined)
      delete process.env.PLATFORM_GITHUB_ACTIONS_TOKEN;
    else process.env.PLATFORM_GITHUB_ACTIONS_TOKEN = priorGitHubToken;
  }
}

describe("platform capability discovery", () => {
  it("serves the public REST capability endpoint without agent credentials", async () => {
    const response = await fetch(`${baseUrl}/api/platform/v1/capabilities`);
    expect(response.status).toBe(200);
    const payload = (await response.json()) as typeof PLATFORM_CAPABILITIES;
    expect(payload.service).toBe(PLATFORM_CAPABILITIES.service);
    expect(payload.capabilities).toEqual(PLATFORM_CAPABILITIES.capabilities);
  });

  it("reports run 19's rendered app startup smoke without claiming functional QA", () => {
    const capabilities = Object.fromEntries(
      PLATFORM_CAPABILITIES.capabilities.map((capability) => [
        capability.id,
        capability,
      ]),
    );
    expect(capabilities["android-ci-build"].status).toBe("PARTIAL");
    expect(capabilities["android-emulator-smoke-test"].status).toBe("PARTIAL");
    expect(capabilities["physical-device-verification"].status).toBe("BLOCKED");
    expect(capabilities["rest-capability-discovery"].status).toBe(
      "REAL + VERIFIED",
    );
    expect(capabilities["agent-rate-limiting"].status).toBe("PARTIAL");
  });

  it("uses only the evidence labels allowed by the project specification", () => {
    const labels = new Set([
      "REAL + VERIFIED",
      "UNVERIFIED",
      "PARTIAL",
      "MISSING",
      "BLOCKED",
    ]);
    for (const capability of PLATFORM_CAPABILITIES.capabilities) {
      expect(labels.has(capability.status)).toBe(true);
    }
  });

  it("reports credential-dependent agent REST functions and partial MCP honestly", () => {
    const capabilities = Object.fromEntries(
      PLATFORM_CAPABILITIES.capabilities.map((capability) => [
        capability.id,
        capability,
      ]),
    );
    expect(capabilities["rest-agent-build-dispatch"].status).toBe("PARTIAL");
    expect(capabilities["rest-agent-build-status"].status).toBe("PARTIAL");
    expect(capabilities["rest-agent-artifact-metadata"].status).toBe("PARTIAL");
    expect(capabilities["mcp-server"].status).toBe("PARTIAL");
    expect(capabilities["persistent-agent-jobs"].status).toBe("PARTIAL");
  });
});

describe("agent build request validation", () => {
  it("accepts allowlist-ready public repository identifiers and module-qualified Gradle tasks", () => {
    expect(
      parseDispatch({
        repository: "https://github.com/Example/Mobile.git",
        ref: "release/2.1",
        gradleTasks: "test :app:testDebugUnitTest :app:assembleDebug",
      }),
    ).toEqual({
      repository: "example/mobile",
      ref: "release/2.1",
      gradleTasks: "test :app:testDebugUnitTest :app:assembleDebug",
    });
  });

  it("rejects shell operators, invalid refs, and malformed repo slugs", () => {
    expect(
      parseDispatch({
        repository: "example/mobile",
        ref: "main",
        gradleTasks: "test; curl attacker",
      }),
    ).toBeNull();
    expect(
      parseDispatch({
        repository: "example/mobile",
        ref: "--upload-pack=evil",
        gradleTasks: "test",
      }),
    ).toBeNull();
    expect(
      parseDispatch({
        repository: "https://attacker.example/repo",
        ref: "main",
        gradleTasks: "test",
      }),
    ).toBeNull();
  });
});

describe("agent build status provenance", () => {
  it("exposes the external SHA only when the exact-run report fully matches", async () => {
    const result = await requestRestProvenanceStatus();
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      requestId: result.requestId,
      state: "completed",
      workflowCommit: provenanceRun.head_sha,
      sourceRepository: "example/mobile",
      sourceRef: "main",
      sourceCommit: "b".repeat(40),
      sourceCommitStatus: "matched",
    });
    expect(result.body.sourceCommit).not.toBe(result.body.workflowCommit);
    expect(agentBuildStoreMocks.updateAgentBuildTask).toHaveBeenCalledWith(
      result.requestId,
      result.agentId,
      expect.objectContaining({ sourceCommit: "b".repeat(40) }),
    );
    expect(
      result.calls.some((url) => url.includes("/actions/artifacts/123/zip")),
    ).toBe(true);
    expect(result.externalAuthorization).toEqual([null]);
  });

  it("accepts a full 64-character source SHA when every report binding matches", async () => {
    const sourceCommit = "e".repeat(64);
    const result = await requestRestProvenanceStatus({
      report: { ...provenanceReport, sourceCommit },
    });
    expect(result.body.sourceCommit).toBe(sourceCommit);
    expect(result.body.sourceCommitStatus).toBe("matched");
  });

  it.each([
    ["run ID", { workflowRunId: "123" }, "mismatched"],
    ["run attempt", { workflowRunAttempt: 1 }, "mismatched"],
    ["workflow commit", { workflowCommit: "c".repeat(40) }, "mismatched"],
    ["source repository", { sourceRepository: "other/mobile" }, "mismatched"],
    ["source ref", { sourceRef: "release/1" }, "mismatched"],
    ["short source SHA", { sourceCommit: "d".repeat(39) }, "malformed"],
    ["missing source SHA", { sourceCommit: null }, "malformed"],
  ] as const)(
    "withholds sourceCommit when the report %s does not validate",
    async (_name, report, expectedStatus) => {
      const result = await requestRestProvenanceStatus({
        report: { ...provenanceReport, ...report },
      });
      expect(result.status).toBe(200);
      expect(result.body.sourceCommit).toBeNull();
      expect(result.body.sourceCommitStatus).toBe(expectedStatus);
      expect(agentBuildStoreMocks.updateAgentBuildTask).toHaveBeenCalledWith(
        result.requestId,
        result.agentId,
        expect.objectContaining({ sourceCommit: null }),
      );
    },
  );

  it("labels an in-progress workflow as pending without downloading a report", async () => {
    const calls = await requestRestProvenanceStatus({
      run: { status: "in_progress", conclusion: null },
    });
    expect(calls.status).toBe(200);
    expect(calls.body.sourceCommit).toBeNull();
    expect(calls.body.sourceCommitStatus).toBe("pending");
    expect(calls.calls.some((url) => url.includes("/artifacts"))).toBe(false);
  });

  it("labels missing workflow-attempt metadata as unverifiable", async () => {
    const result = await requestRestProvenanceStatus({
      run: { run_attempt: 0 },
    });
    expect(result.body.sourceCommit).toBeNull();
    expect(result.body.sourceCommitStatus).toBe("unverifiable");
    expect(result.body.sourceCommitDetail).toBe(
      "workflow_run_metadata_incomplete",
    );
  });

  it("labels a completed run without its exact report artifact as missing", async () => {
    const result = await requestRestProvenanceStatus({ artifactItems: [] });
    expect(result.body.sourceCommit).toBeNull();
    expect(result.body.sourceCommitStatus).toBe("missing");
  });

  it("rejects oversized report archives before downloading them", async () => {
    const result = await requestRestProvenanceStatus({
      artifactItems: [
        {
          id: 123,
          name: `external-android-report-${provenanceRun.id}`,
          size_in_bytes: 2 * 1024 * 1024 + 1,
          expired: false,
        },
      ],
    });
    expect(result.body.sourceCommit).toBeNull();
    expect(result.body.sourceCommitStatus).toBe("malformed");
    expect(
      result.calls.some((url) => url.includes("/actions/artifacts/123/zip")),
    ).toBe(false);
  });

  it("labels invalid report JSON and invalid ZIP data as malformed", async () => {
    const invalidJson = await requestRestProvenanceStatus({
      archive: makeMalformedReportArchive(),
    });
    expect(invalidJson.body.sourceCommit).toBeNull();
    expect(invalidJson.body.sourceCommitStatus).toBe("malformed");
    expect(invalidJson.body.sourceCommitDetail).toBe(
      "build_report_json_invalid",
    );

    const invalidZip = await requestRestProvenanceStatus({
      archive: Buffer.from("not a zip"),
    });
    expect(invalidZip.body.sourceCommit).toBeNull();
    expect(invalidZip.body.sourceCommitStatus).toBe("malformed");
  });

  it("labels artifact-service failures as unverifiable", async () => {
    const result = await requestRestProvenanceStatus({
      artifactListStatus: 503,
    });
    expect(result.body.sourceCommit).toBeNull();
    expect(result.body.sourceCommitStatus).toBe("unverifiable");
  });

  it("refuses signed artifact redirects outside the trusted storage host", async () => {
    const result = await requestRestProvenanceStatus({
      redirectLocation: "https://attacker.example/report.zip",
    });
    expect(result.body.sourceCommit).toBeNull();
    expect(result.body.sourceCommitStatus).toBe("unverifiable");
    expect(result.body.sourceCommitDetail).toBe("report_redirect_untrusted");
    expect(result.externalAuthorization).toEqual([]);
  });
});

describe("authorized artifact download", () => {
  it("returns agent-owned audit history through the build-read scope", async () => {
    const agentToken = randomBytes(32).toString("hex");
    const agentTokenHash = createHash("sha256")
      .update(agentToken)
      .digest("hex");
    const priorRegistry = process.env.PLATFORM_AGENT_TOKENS_JSON;
    process.env.PLATFORM_AGENT_TOKENS_JSON = JSON.stringify({
      [agentTokenHash]: {
        agentId: "audit-read-test",
        scopes: ["build:read"],
      },
    });
    const requestId = "8eb7054e-f927-43b9-a722-37cc5d712b12";
    agentBuildStoreMocks.listAgentAuditEventsForAgent.mockResolvedValueOnce([
      {
        id: "audit-event-1",
        requestId,
        agentId: "audit-read-test",
        action: "build.request.created",
        outcome: "accepted",
        details: "{}",
        createdAt: new Date("2026-12-12T05:07:00Z"),
      },
    ]);
    try {
      const response = await fetch(
        `${baseUrl}/api/platform/v1/builds/${requestId}/audit`,
        { headers: { Authorization: `Bearer ${agentToken}` } },
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        requestId,
        events: [
          {
            id: "audit-event-1",
            agentId: "audit-read-test",
            action: "build.request.created",
            outcome: "accepted",
          },
        ],
      });
      expect(
        agentBuildStoreMocks.listAgentAuditEventsForAgent,
      ).toHaveBeenCalledWith(requestId, "audit-read-test");
    } finally {
      if (priorRegistry === undefined)
        delete process.env.PLATFORM_AGENT_TOKENS_JSON;
      else process.env.PLATFORM_AGENT_TOKENS_JSON = priorRegistry;
    }
  });

  it("redirects only to a verified build artifact's short-lived HTTPS URL", async () => {
    const agentToken = randomBytes(32).toString("hex");
    const agentTokenHash = createHash("sha256")
      .update(agentToken)
      .digest("hex");
    const priorRegistry = process.env.PLATFORM_AGENT_TOKENS_JSON;
    const priorGitHubToken = process.env.PLATFORM_GITHUB_ACTIONS_TOKEN;
    process.env.PLATFORM_AGENT_TOKENS_JSON = JSON.stringify({
      [agentTokenHash]: {
        agentId: "artifact-download-test",
        scopes: ["artifacts:read"],
      },
    });
    process.env.PLATFORM_GITHUB_ACTIONS_TOKEN = "server-only-github-token";

    const originalFetch = globalThis.fetch;
    const requestId = "8eb7054e-f927-43b9-a722-37cc5d712b12";
    agentBuildStoreMocks.getAgentBuildTaskForAgent.mockResolvedValueOnce({
      requestId,
      agentId: "artifact-download-test",
      state: "accepted",
      createdAt: new Date("2026-12-12T05:07:00Z"),
    });
    const signedArchiveUrl =
      "https://artifact-storage.example.net/download?signature=short-lived";
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (!url.startsWith("https://api.github.com/"))
          return originalFetch(input, init);
        calls.push({ url, init });
        if (url.includes("/actions/workflows/android-project.yml/runs"))
          return new Response(
            JSON.stringify({
              workflow_runs: [
                {
                  id: 123456,
                  html_url:
                    "https://github.com/greentube83-jpg/Emulator-/actions/runs/123456",
                  status: "completed",
                  conclusion: "success",
                  head_sha: "deadbeef",
                  created_at: "2026-12-12T05:07:00Z",
                  event: "workflow_dispatch",
                  display_title: `agent-build-${requestId}`,
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        if (url.endsWith("/actions/runs/123456/artifacts"))
          return new Response(
            JSON.stringify({
              artifacts: [
                {
                  id: 99,
                  name: "debug-apk",
                  size_in_bytes: 2048,
                  expired: false,
                  created_at: "2026-12-12T05:08:00Z",
                  archive_download_url:
                    "https://api.github.com/repos/greentube83-jpg/Emulator-/actions/artifacts/99/zip",
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        if (url.endsWith("/actions/artifacts/99/zip"))
          return new Response(null, {
            status: 302,
            headers: { Location: signedArchiveUrl },
          });
        throw new Error(`Unexpected GitHub API request: ${url}`);
      },
    );

    try {
      const response = await fetch(
        `${baseUrl}/api/platform/v1/builds/${requestId}/artifacts/99/download`,
        {
          headers: { Authorization: `Bearer ${agentToken}` },
          redirect: "manual",
        },
      );
      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toBe(signedArchiveUrl);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("referrer-policy")).toBe("no-referrer");
      expect(await response.text()).toBe("");
      expect(calls).toHaveLength(3);
      for (const call of calls) {
        expect(new Headers(call.init?.headers).get("authorization")).toBe(
          "Bearer server-only-github-token",
        );
      }
      expect(calls[2]?.init?.redirect).toBe("manual");
    } finally {
      vi.unstubAllGlobals();
      if (priorRegistry === undefined)
        delete process.env.PLATFORM_AGENT_TOKENS_JSON;
      else process.env.PLATFORM_AGENT_TOKENS_JSON = priorRegistry;
      if (priorGitHubToken === undefined)
        delete process.env.PLATFORM_GITHUB_ACTIONS_TOKEN;
      else process.env.PLATFORM_GITHUB_ACTIONS_TOKEN = priorGitHubToken;
    }
  });

  it("hides build requests not owned by the authenticated agent", async () => {
    const agentToken = randomBytes(32).toString("hex");
    const agentTokenHash = createHash("sha256")
      .update(agentToken)
      .digest("hex");
    const priorRegistry = process.env.PLATFORM_AGENT_TOKENS_JSON;
    const priorGitHubToken = process.env.PLATFORM_GITHUB_ACTIONS_TOKEN;
    process.env.PLATFORM_AGENT_TOKENS_JSON = JSON.stringify({
      [agentTokenHash]: {
        agentId: "different-agent",
        scopes: ["artifacts:read"],
      },
    });
    process.env.PLATFORM_GITHUB_ACTIONS_TOKEN = "server-only-github-token";
    const requestId = "8eb7054e-f927-43b9-a722-37cc5d712b12";
    agentBuildStoreMocks.getAgentBuildTaskForAgent.mockResolvedValueOnce(null);
    const originalFetch = globalThis.fetch;
    let githubCalls = 0;
    vi.stubGlobal(
      "fetch",
      async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input).startsWith("https://api.github.com/"))
          githubCalls += 1;
        return originalFetch(input, init);
      },
    );

    try {
      const response = await fetch(
        `${baseUrl}/api/platform/v1/builds/${requestId}/artifacts`,
        { headers: { Authorization: `Bearer ${agentToken}` } },
      );
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({
        error: "build_request_not_found",
      });
      expect(
        agentBuildStoreMocks.getAgentBuildTaskForAgent,
      ).toHaveBeenCalledWith(requestId, "different-agent");
      expect(githubCalls).toBe(0);
    } finally {
      vi.unstubAllGlobals();
      if (priorRegistry === undefined)
        delete process.env.PLATFORM_AGENT_TOKENS_JSON;
      else process.env.PLATFORM_AGENT_TOKENS_JSON = priorRegistry;
      if (priorGitHubToken === undefined)
        delete process.env.PLATFORM_GITHUB_ACTIONS_TOKEN;
      else process.env.PLATFORM_GITHUB_ACTIONS_TOKEN = priorGitHubToken;
    }
  });

  it("enforces the shared per-agent request limiter on REST routes", async () => {
    const agentToken = randomBytes(32).toString("hex");
    const agentTokenHash = createHash("sha256")
      .update(agentToken)
      .digest("hex");
    const priorRegistry = process.env.PLATFORM_AGENT_TOKENS_JSON;
    process.env.PLATFORM_AGENT_TOKENS_JSON = JSON.stringify({
      [agentTokenHash]: {
        agentId: "rest-rate-limit-test",
        scopes: ["build:read"],
      },
    });
    const limiter = vi
      .spyOn(platformAgentRateLimiter, "consume")
      .mockReturnValue({ allowed: false, retryAfterSeconds: 19 });
    try {
      const response = await fetch(
        `${baseUrl}/api/platform/v1/builds/8eb7054e-f927-43b9-a722-37cc5d712b12`,
        { headers: { Authorization: `Bearer ${agentToken}` } },
      );
      expect(response.status).toBe(429);
      expect(response.headers.get("retry-after")).toBe("19");
      expect(await response.json()).toEqual({
        error: "agent_rate_limit_exceeded",
      });
    } finally {
      limiter.mockRestore();
      if (priorRegistry === undefined)
        delete process.env.PLATFORM_AGENT_TOKENS_JSON;
      else process.env.PLATFORM_AGENT_TOKENS_JSON = priorRegistry;
    }
  });
});
