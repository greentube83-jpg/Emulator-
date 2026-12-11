export const S24_REFERENCE_PROFILE = {
  name: "Samsung Galaxy S24",
  display: {
    sizeInches: 6.2,
    technology: "Dynamic LTPO AMOLED 2X",
    resolution: "1080 × 2340 (FHD+)",
    refreshRate: "Adaptive 1–120 Hz",
    peakBrightnessNits: 2600,
    hdr: "HDR10+",
  },
  chipset: {
    name: "Exynos 2400 (4 nm)",
    cpu: "10-core CPU",
    gpu: "Xclipse 940",
    regionNote: "Australia / international variant",
  },
  ramGb: 8,
  batteryMah: 4000,
  rearCameras: [
    "50 MP main",
    "12 MP ultra-wide",
    "10 MP telephoto · 3× optical",
  ],
  osUpdates: "Up to 7 years",
} as const;

export const S24_REFERENCE_NOTICE =
  "Reference specifications only. FrameCheck does not emulate Samsung hardware or alter this phone's display, CPU/GPU, memory, battery, cameras, or Android update support. Results are measured on the device running FrameCheck.";

export function isGalaxyS24Base(manufacturer: string, modelName: string, modelId: string): boolean {
  if (!/samsung/i.test(manufacturer)) return false;
  return /^galaxy\s*s24$/i.test(modelName.trim()) || /sm-s921/i.test(modelId);
}
