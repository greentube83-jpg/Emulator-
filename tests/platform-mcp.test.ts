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
  updateAgentBuildTask: vi.fn(),
}));
vi.mock("../server/_core/platformAgentBuildStore", () => agentBuildStoreMocks);
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { platformAgentRateLimiter } from "../server/_core/platformAgentAuth";
import { registerPlatformMcp } from "../server/_core/platformMcp";
import {
  makeReportArchive,
  provenanceReport,
} from "./platform-provenance-fixtures";

const token = randomBytes(32).toString("hex");
const tokenHash = createHash("sha256").update(token).digest("hex");
const limitedToken = randomBytes(32).toString("hex");
const limitedTokenHash = createHash("sha256")
  .update(limitedToken)
  .digest("hex");
const dispatcherToken = randomBytes(32).toString("hex");
const dispatcherTokenHash = createHash("sha256")
  .update(dispatcherToken)
  .digest("hex");
const fullAccessToken = randomBytes(32).toString("hex");
const fullAccessTokenHash = createHash("sha256")
  .update(fullAccessToken)
  .digest("hex");
let server: Server;
let baseUrl: string;

beforeEach(() => {
  agentBuildStoreMocks.createAgentBuildTask.mockResolvedValue(undefined);
  agentBuildStoreMocks.getAgentBuildTaskForAgent.mockResolvedValue(null);
  agentBuildStoreMocks.updateAgentBuildTask.mockResolvedValue(undefined);
});

beforeAll(async () => {
  process.env.PLATFORM_AGENT_TOKENS_JSON = JSON.stringify({
    [tokenHash]: { agentId: "mcp-test", scopes: ["build:read"] },
    [limitedTokenHash]: {
      agentId: "mcp-limited-test",
      scopes: ["artifacts:read"],
    },
    [dispatcherTokenHash]: {
      agentId: "mcp-dispatch-test",
      scopes: ["build:dispatch"],
    },
    [fullAccessTokenHash]: {
      agentId: "mcp-full-read-test",
      scopes: ["build:read", "artifacts:read"],
    },
  });
  const app = express();
  app.use(express.json());
  registerPlatformMcp(app);
  server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("test server did not bind");
  baseUrl = `http://127.0.0.1:${address.port}/api/platform/v1/mcp`;
});

afterAll(async () => {
  delete process.env.PLATFORM_AGENT_TOKENS_JSON;
  if (server)
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
});

describe("authenticated platform MCP endpoint", () => {
  it("rejects callers without a bearer credential", async () => {
    const response = await fetch(baseUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", method: "tools/list", id: 1 }),
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: "invalid_agent_credentials",
    });
  });

  it("enforces the shared per-agent request limiter on MCP", async () => {
    const limiter = vi
      .spyOn(platformAgentRateLimiter, "consume")
      .mockReturnValue({ allowed: false, retryAfterSeconds: 17 });
    try {
      const response = await fetch(baseUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ jsonrpc: "2.0", method: "tools/list", id: 2 }),
      });
      expect(response.status).toBe(429);
      expect(response.headers.get("retry-after")).toBe("17");
      expect(await response.json()).toEqual({
        error: "agent_rate_limit_exceeded",
      });
    } finally {
      limiter.mockRestore();
    }
  });

  it("speaks Streamable HTTP and filters tools by token scope", async () => {
    const transport = new StreamableHTTPClientTransport(new URL(baseUrl), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    });
    const client = new Client({ name: "platform-mcp-test", version: "1.0.0" });
    try {
      await client.connect(transport);
      const tools = await client.listTools();
      const names = tools.tools.map((tool) => tool.name);
      expect(names).toContain("platform_capabilities");
      expect(names).toContain("platform_latest_build");
      expect(names).toContain("platform_build_status");
      expect(names).not.toContain("platform_build_artifacts");
      expect(names).not.toContain("platform_dispatch_build");

      const result = await client.callTool({
        name: "platform_capabilities",
        arguments: {},
      });
      expect(result.isError).not.toBe(true);
      expect(JSON.stringify(result)).toContain("mcp-server");
      expect(JSON.stringify(result)).toContain("android-emulator-smoke-test");
    } finally {
      await client.close();
    }

    const limitedTransport = new StreamableHTTPClientTransport(
      new URL(baseUrl),
      {
        requestInit: { headers: { Authorization: `Bearer ${limitedToken}` } },
      },
    );
    const limitedClient = new Client({
      name: "platform-mcp-limited-test",
      version: "1.0.0",
    });
    try {
      await limitedClient.connect(limitedTransport);
      const limitedTools = await limitedClient.listTools();
      expect(limitedTools.tools.map((tool) => tool.name)).toEqual([
        "platform_capabilities",
        "platform_build_artifacts",
      ]);
    } finally {
      await limitedClient.close();
    }
  });

  it("labels the latest platform workflow SHA as workflowCommit", async () => {
    const originalFetch = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input).includes("/actions/workflows/android-apk.yml/runs"))
          return new Response(
            JSON.stringify({
              workflow_runs: [
                {
                  id: 98765,
                  html_url:
                    "https://github.com/greentube83-jpg/Emulator-/actions/runs/98765",
                  status: "completed",
                  conclusion: "success",
                  head_sha: "c".repeat(40),
                  created_at: "2026-12-12T05:00:00Z",
                  event: "push",
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        return originalFetch(input, init);
      },
    );
    const transport = new StreamableHTTPClientTransport(new URL(baseUrl), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    });
    const client = new Client({
      name: "platform-mcp-latest-build-test",
      version: "1.0.0",
    });
    try {
      await client.connect(transport);
      const result = await client.callTool({
        name: "platform_latest_build",
        arguments: {},
      });
      const text = result.content.find((item) => item.type === "text");
      if (!text || text.type !== "text")
        throw new Error("MCP latest-build tool returned no text result");
      const payload = JSON.parse(text.text);
      expect(result.isError).not.toBe(true);
      expect(payload.run.workflowCommit).toBe("c".repeat(40));
      expect(payload.run.sourceCommit).toBeUndefined();
    } finally {
      await client.close();
      vi.unstubAllGlobals();
    }
  });

  it("dispatches only through the allowlisted GitHub workflow and reports acceptance honestly", async () => {
    const priorToken = process.env.PLATFORM_GITHUB_ACTIONS_TOKEN;
    const priorAllowlist = process.env.PLATFORM_ALLOWED_REPOSITORIES;
    process.env.PLATFORM_GITHUB_ACTIONS_TOKEN = "test-server-token";
    process.env.PLATFORM_ALLOWED_REPOSITORIES = "example/mobile";
    const originalFetch = globalThis.fetch;
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith("https://api.github.com/")) {
          calls.push({ url, init });
          return new Response(null, { status: 204 });
        }
        return originalFetch(input, init);
      },
    );

    const transport = new StreamableHTTPClientTransport(new URL(baseUrl), {
      requestInit: { headers: { Authorization: `Bearer ${dispatcherToken}` } },
    });
    const client = new Client({
      name: "platform-mcp-dispatch-test",
      version: "1.0.0",
    });
    try {
      await client.connect(transport);
      const tools = await client.listTools();
      const names = tools.tools.map((tool) => tool.name);
      expect(names).toContain("platform_dispatch_build");
      expect(names).not.toContain("platform_build_status");
      expect(names).not.toContain("platform_build_artifacts");
      const result = await client.callTool({
        name: "platform_dispatch_build",
        arguments: {
          repository: "example/mobile",
          ref: "main",
          gradleTasks: "test assembleDebug",
        },
      });
      const content = result.content.find((item) => item.type === "text");
      if (!content || content.type !== "text")
        throw new Error("MCP tool returned no text result");
      const payload = JSON.parse(content.text);
      expect(result.isError).not.toBe(true);
      expect(payload.state).toBe("dispatch_accepted");
      expect(payload.limitation).toContain("UI testing are not implemented");
      expect(calls).toHaveLength(1);
      expect(calls[0]?.url).toContain("android-project.yml/dispatches");
      expect(calls[0]?.init?.method).toBe("POST");
      const requestBody = JSON.parse(String(calls[0]?.init?.body));
      expect(agentBuildStoreMocks.createAgentBuildTask).toHaveBeenCalledWith(
        expect.objectContaining({
          requestId: payload.requestId,
          agentId: "mcp-dispatch-test",
          repository: "example/mobile",
          ref: "main",
        }),
      );
      expect(agentBuildStoreMocks.updateAgentBuildTask).toHaveBeenCalledWith(
        payload.requestId,
        "mcp-dispatch-test",
        { state: "accepted" },
      );
      expect(requestBody.inputs).toMatchObject({
        repository: "https://github.com/example/mobile",
        ref: "main",
        gradle_tasks: "test assembleDebug",
      });
      expect(requestBody.inputs.request_id).toBe(payload.requestId);
    } finally {
      await client.close();
      vi.unstubAllGlobals();
      if (priorToken === undefined)
        delete process.env.PLATFORM_GITHUB_ACTIONS_TOKEN;
      else process.env.PLATFORM_GITHUB_ACTIONS_TOKEN = priorToken;
      if (priorAllowlist === undefined)
        delete process.env.PLATFORM_ALLOWED_REPOSITORIES;
      else process.env.PLATFORM_ALLOWED_REPOSITORIES = priorAllowlist;
    }
  });

  it("returns exact status and artifact metadata from the matching GitHub run", async () => {
    const priorToken = process.env.PLATFORM_GITHUB_ACTIONS_TOKEN;
    process.env.PLATFORM_GITHUB_ACTIONS_TOKEN = "test-server-token";
    const originalFetch = globalThis.fetch;
    const requestId = "b2ecf347-11b4-4a79-895b-3ac1968e2222";
    let reportArchive = makeReportArchive({
      ...provenanceReport,
      workflowRunId: "7654321",
      sourceRepository: "example/mobile",
    });
    agentBuildStoreMocks.getAgentBuildTaskForAgent.mockResolvedValue({
      requestId,
      agentId: "mcp-full-read-test",
      repository: "example/mobile",
      ref: "main",
      state: "accepted",
      createdAt: new Date("2026-12-12T05:00:00Z"),
    });
    const calls: string[] = [];
    let upstreamFailure: number | null = null;
    vi.stubGlobal(
      "fetch",
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith("https://api.github.com/")) {
          calls.push(url);
          if (url.includes("/actions/workflows/android-project.yml/runs")) {
            if (upstreamFailure !== null)
              return new Response(null, { status: upstreamFailure });
            return new Response(
              JSON.stringify({
                workflow_runs: [
                  {
                    id: 7654321,
                    html_url:
                      "https://github.com/greentube83-jpg/Emulator-/actions/runs/7654321",
                    status: "completed",
                    conclusion: "success",
                    head_sha: "a".repeat(40),
                    created_at: "2026-12-12T05:00:00Z",
                    event: "workflow_dispatch",
                    display_title: `external-android-${requestId}`,
                    run_attempt: 2,
                  },
                ],
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            );
          }
          if (url.endsWith("/actions/runs/7654321/artifacts"))
            return new Response(
              JSON.stringify({
                artifacts: [
                  {
                    id: 98,
                    name: "external-android-report-7654321",
                    size_in_bytes: reportArchive.length,
                    expired: false,
                    created_at: "2026-12-12T05:01:00Z",
                    archive_download_url:
                      "https://api.github.com/repos/greentube83-jpg/Emulator-/actions/artifacts/98/zip",
                  },
                  {
                    id: 99,
                    name: "debug-apk",
                    size_in_bytes: 4096,
                    expired: false,
                    created_at: "2026-12-12T05:02:00Z",
                    archive_download_url:
                      "https://api.github.com/repos/example/mobile/actions/artifacts/99/zip",
                  },
                ],
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            );
          if (url.endsWith("/actions/artifacts/98/zip"))
            return new Response(null, {
              status: 302,
              headers: {
                Location:
                  "https://provenance-artifacts.blob.core.windows.net/reports/archive.zip?sig=test",
              },
            });
          throw new Error(`Unexpected GitHub API request: ${url}`);
        }
        if (
          url.startsWith("https://provenance-artifacts.blob.core.windows.net/")
        )
          return new Response(new Uint8Array(reportArchive), { status: 200 });
        return originalFetch(input, init);
      },
    );

    const transport = new StreamableHTTPClientTransport(new URL(baseUrl), {
      requestInit: { headers: { Authorization: `Bearer ${fullAccessToken}` } },
    });
    const client = new Client({
      name: "platform-mcp-status-test",
      version: "1.0.0",
    });
    try {
      await client.connect(transport);
      const status = await client.callTool({
        name: "platform_build_status",
        arguments: { requestId },
      });
      const statusText = status.content.find((item) => item.type === "text");
      if (!statusText || statusText.type !== "text")
        throw new Error("MCP status tool returned no text result");
      expect(status.isError).not.toBe(true);
      expect(JSON.parse(statusText.text)).toMatchObject({
        requestId,
        state: "completed",
        persistentStateUpdated: true,
        runId: 7654321,
        status: "completed",
        conclusion: "success",
        workflowCommit: "a".repeat(40),
        sourceRepository: "example/mobile",
        sourceRef: "main",
        sourceCommit: "b".repeat(40),
        sourceCommitStatus: "matched",
      });
      expect(
        agentBuildStoreMocks.getAgentBuildTaskForAgent,
      ).toHaveBeenCalledWith(requestId, "mcp-full-read-test");
      expect(agentBuildStoreMocks.updateAgentBuildTask).toHaveBeenCalledWith(
        requestId,
        "mcp-full-read-test",
        expect.objectContaining({
          state: "completed",
          githubRunId: "7654321",
          githubStatus: "completed",
          conclusion: "success",
          sourceCommit: "b".repeat(40),
        }),
      );

      const artifacts = await client.callTool({
        name: "platform_build_artifacts",
        arguments: { requestId },
      });
      const artifactText = artifacts.content.find(
        (item) => item.type === "text",
      );
      if (!artifactText || artifactText.type !== "text")
        throw new Error("MCP artifact tool returned no text result");
      const artifactPayload = JSON.parse(artifactText.text);
      expect(artifacts.isError).not.toBe(true);
      expect(artifactPayload.artifacts).toEqual([
        {
          id: 98,
          name: "external-android-report-7654321",
          sizeBytes: reportArchive.length,
          expired: false,
          createdAt: "2026-12-12T05:01:00Z",
          downloadPath: `/api/platform/v1/builds/${requestId}/artifacts/98/download`,
        },
        {
          id: 99,
          name: "debug-apk",
          sizeBytes: 4096,
          expired: false,
          createdAt: "2026-12-12T05:02:00Z",
          downloadPath: `/api/platform/v1/builds/${requestId}/artifacts/99/download`,
        },
      ]);
      expect(artifactPayload.download).toContain(
        "Follow a returned downloadPath",
      );

      reportArchive = makeReportArchive({
        ...provenanceReport,
        workflowRunId: "7654321",
        sourceRepository: "example/mobile",
        sourceRef: "release/other",
      });
      const mismatched = await client.callTool({
        name: "platform_build_status",
        arguments: { requestId },
      });
      const mismatchedText = mismatched.content.find(
        (item) => item.type === "text",
      );
      if (!mismatchedText || mismatchedText.type !== "text")
        throw new Error("MCP status tool returned no mismatch result");
      expect(mismatched.isError).not.toBe(true);
      expect(JSON.parse(mismatchedText.text)).toMatchObject({
        workflowCommit: "a".repeat(40),
        sourceRepository: "example/mobile",
        sourceRef: "main",
        sourceCommit: null,
        sourceCommitStatus: "mismatched",
      });
      expect(
        agentBuildStoreMocks.updateAgentBuildTask,
      ).toHaveBeenLastCalledWith(
        requestId,
        "mcp-full-read-test",
        expect.objectContaining({ sourceCommit: null }),
      );

      upstreamFailure = 503;
      const unavailable = await client.callTool({
        name: "platform_build_status",
        arguments: { requestId },
      });
      const unavailableText = unavailable.content.find(
        (item) => item.type === "text",
      );
      if (!unavailableText || unavailableText.type !== "text")
        throw new Error("MCP error tool returned no text result");
      expect(unavailable.isError).toBe(true);
      expect(JSON.parse(unavailableText.text)).toEqual({
        error: "github_status_unavailable",
        upstreamStatus: 503,
      });
      expect(calls).toHaveLength(9);
    } finally {
      await client.close();
      vi.unstubAllGlobals();
      if (priorToken === undefined)
        delete process.env.PLATFORM_GITHUB_ACTIONS_TOKEN;
      else process.env.PLATFORM_GITHUB_ACTIONS_TOKEN = priorToken;
    }
  });
});
