import { describe, expect, it } from "vitest";

import { isGalaxyS24Base, S24_REFERENCE_NOTICE, S24_REFERENCE_PROFILE } from "../lib/benchmark/s24-profile";

describe("Galaxy S24 reference profile", () => {
  it("records the requested display and 120 Hz benchmark target", () => {
    expect(S24_REFERENCE_PROFILE.display).toMatchObject({
      sizeInches: 6.2,
      technology: "Dynamic LTPO AMOLED 2X",
      resolution: "1080 × 2340 (FHD+)",
      refreshRate: "Adaptive 1–120 Hz",
      peakBrightnessNits: 2600,
      hdr: "HDR10+",
    });
  });

  it("records the specified international processor, memory, and battery", () => {
    expect(S24_REFERENCE_PROFILE.chipset).toMatchObject({
      name: "Exynos 2400 (4 nm)",
      cpu: "10-core CPU",
      gpu: "Xclipse 940",
      regionNote: "Australia / international variant",
    });
    expect(S24_REFERENCE_PROFILE.ramGb).toBe(8);
    expect(S24_REFERENCE_PROFILE.batteryMah).toBe(4000);
  });

  it("records camera and OS-support targets while disclosing no hardware emulation", () => {
    expect(S24_REFERENCE_PROFILE.rearCameras).toEqual([
      "50 MP main",
      "12 MP ultra-wide",
      "10 MP telephoto · 3× optical",
    ]);
    expect(S24_REFERENCE_PROFILE.osUpdates).toBe("Up to 7 years");
    expect(S24_REFERENCE_NOTICE).toContain("does not emulate Samsung hardware");
    expect(S24_REFERENCE_NOTICE).toContain("measured on the device running FrameCheck");
  });

  it("matches the base S24 without misidentifying the S24+ or Ultra", () => {
    expect(isGalaxyS24Base("Samsung", "Galaxy S24", "SM-S921U")).toBe(true);
    expect(isGalaxyS24Base("Samsung", "Galaxy S24+", "SM-S926U")).toBe(false);
    expect(isGalaxyS24Base("Samsung", "Galaxy S24 Ultra", "SM-S928U")).toBe(false);
    expect(isGalaxyS24Base("Google", "Galaxy S24", "SM-S921U")).toBe(false);
  });
});
