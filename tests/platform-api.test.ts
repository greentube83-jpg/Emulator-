import { describe, expect, it } from "vitest";

import {
  parseDispatch,
  PLATFORM_CAPABILITIES,
} from "../server/_core/platformApi";

describe("platform capability discovery", () => {
  it("does not claim a verified emulator pass while the latest hosted run is blocked", () => {
    const capabilities = Object.fromEntries(
      PLATFORM_CAPABILITIES.capabilities.map((capability) => [
        capability.id,
        capability,
      ]),
    );
    expect(capabilities["android-ci-build"].status).toBe("partial");
    expect(capabilities["android-emulator-smoke-test"].status).toBe("blocked");
    expect(capabilities["physical-device-verification"].status).toBe(
      "not-implemented",
    );
  });

  it("distinguishes credential-dependent agent REST functions from unimplemented MCP", () => {
    const capabilities = Object.fromEntries(
      PLATFORM_CAPABILITIES.capabilities.map((capability) => [
        capability.id,
        capability,
      ]),
    );
    expect(capabilities["rest-agent-build-dispatch"].status).toBe(
      "conditional",
    );
    expect(capabilities["rest-agent-build-status"].status).toBe("conditional");
    expect(capabilities["rest-agent-artifact-metadata"].status).toBe(
      "conditional",
    );
    expect(capabilities["mcp-server"].status).toBe("not-implemented");
    expect(capabilities["persistent-agent-jobs"].status).toBe("partial");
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
