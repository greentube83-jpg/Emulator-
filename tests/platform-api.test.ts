import { describe, expect, it } from "vitest";

import { PLATFORM_CAPABILITIES } from "../server/_core/platformApi";

describe("platform capability discovery", () => {
  it("advertises the working emulator CI and its evidence limitation", () => {
    const capabilities = Object.fromEntries(
      PLATFORM_CAPABILITIES.capabilities.map((capability) => [capability.id, capability]),
    );
    expect(capabilities["android-ci-build"].status).toBe("implemented");
    expect(capabilities["android-emulator-smoke-test"].status).toBe("implemented-in-ci");
    expect(capabilities["physical-device-verification"].status).toBe("not-implemented");
  });

  it("does not claim agent control or MCP exists before those components are built", () => {
    const capabilities = Object.fromEntries(
      PLATFORM_CAPABILITIES.capabilities.map((capability) => [capability.id, capability]),
    );
    expect(capabilities["rest-build-control"].status).toBe("read-only-partial");
    expect(capabilities["mcp-server"].status).toBe("not-implemented");
    expect(capabilities["persistent-agent-jobs"].status).toBe("not-implemented");
  });
});
