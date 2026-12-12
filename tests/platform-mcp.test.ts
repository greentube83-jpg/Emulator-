import { createHash, randomBytes } from "node:crypto";
import express from "express";
import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { registerPlatformMcp } from "../server/_core/platformMcp";

const token = randomBytes(32).toString("hex");
const tokenHash = createHash("sha256").update(token).digest("hex");
const limitedToken = randomBytes(32).toString("hex");
const limitedTokenHash = createHash("sha256")
  .update(limitedToken)
  .digest("hex");
let server: Server;
let baseUrl: string;

beforeAll(async () => {
  process.env.PLATFORM_AGENT_TOKENS_JSON = JSON.stringify({
    [tokenHash]: { agentId: "mcp-test", scopes: ["build:read"] },
    [limitedTokenHash]: {
      agentId: "mcp-limited-test",
      scopes: ["artifacts:read"],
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
      ]);
    } finally {
      await limitedClient.close();
    }
  });
});
