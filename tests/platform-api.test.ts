import express from "express";
import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  PLATFORM_CAPABILITIES,
  parseDispatch,
  registerPlatformApi,
} from "../server/_core/platformApi";

let server: Server;
let baseUrl: string;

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

describe("platform capability discovery", () => {
  it("serves the public REST capability endpoint without agent credentials", async () => {
    const response = await fetch(`${baseUrl}/api/platform/v1/capabilities`);
    expect(response.status).toBe(200);
    const payload = (await response.json()) as typeof PLATFORM_CAPABILITIES;
    expect(payload.service).toBe(PLATFORM_CAPABILITIES.service);
    expect(payload.capabilities).toEqual(PLATFORM_CAPABILITIES.capabilities);
  });

  it("does not claim a verified emulator pass while the latest hosted run is blocked", () => {
    const capabilities = Object.fromEntries(
      PLATFORM_CAPABILITIES.capabilities.map((capability) => [
        capability.id,
        capability,
      ]),
    );
    expect(capabilities["android-ci-build"].status).toBe("PARTIAL");
    expect(capabilities["android-emulator-smoke-test"].status).toBe("BLOCKED");
    expect(capabilities["physical-device-verification"].status).toBe("BLOCKED");
    expect(capabilities["rest-capability-discovery"].status).toBe(
      "REAL + VERIFIED",
    );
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
