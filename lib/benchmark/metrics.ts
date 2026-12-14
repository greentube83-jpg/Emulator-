export const TARGET_REFRESH_HZ = 120;
export const TARGET_FRAME_BUDGET_MS = 1000 / TARGET_REFRESH_HZ;

export type BenchmarkStageId = "gpu" | "motion" | "avatar3d";

export const BENCHMARK_STAGES: ReadonlyArray<{
  id: BenchmarkStageId;
  title: string;
  shortTitle: string;
  description: string;
  durationMs: number;
}> = [
  {
    id: "gpu",
    title: "GPU / render load",
    shortTitle: "GPU LOAD",
    description: "Animated full-screen shader and fill-rate workload",
    durationMs: 5_000,
  },
  {
    id: "motion",
    title: "Animation smoothness",
    shortTitle: "MOTION",
    description: "Continuous high-frequency visual motion workload",
    durationMs: 5_000,
  },
  {
    id: "avatar3d",
    title: "3D avatar scene",
    shortTitle: "3D / AVATAR",
    description: "Perspective texture and rotating geometry workload",
    durationMs: 5_000,
  },
];

export type StageMetric = {
  stageId: BenchmarkStageId;
  title: string;
  durationMs: number;
  frames: number;
  averageFps: number | null;
  averageFrameMs: number | null;
  p95FrameMs: number | null;
  slowFramePercent: number | null;
  budgetMs: number;
};

export type BenchmarkReport = {
  id: string;
  startedAt: string;
  durationMs: number;
  targetRefreshHz: number;
  stages: StageMetric[];
};

export function isMeasuredReport(value: unknown): value is BenchmarkReport {
  if (!value || typeof value !== "object") return false;
  const report = value as Partial<BenchmarkReport>;
  return typeof report.id === "string" && typeof report.startedAt === "string" &&
    typeof report.durationMs === "number" && typeof report.targetRefreshHz === "number" &&
    Array.isArray(report.stages) && report.stages.length === BENCHMARK_STAGES.length &&
    BENCHMARK_STAGES.every((stage, index) => {
      const metric = report.stages?.[index];
      return metric?.stageId === stage.id && Number.isFinite(metric.frames) && metric.frames > 0;
    });
}

export function percentile(values: number[], quantile: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].filter(Number.isFinite).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(quantile * sorted.length) - 1));
  return sorted[index];
}

export function summarizeStage(
  stageId: BenchmarkStageId,
  title: string,
  durationMs: number,
  frameDeltas: number[],
  budgetMs = TARGET_FRAME_BUDGET_MS,
): StageMetric {
  const valid = frameDeltas.filter((delta) => Number.isFinite(delta) && delta > 0 && delta < 1_000);
  if (valid.length === 0) {
    return {
      stageId,
      title,
      durationMs,
      frames: 0,
      averageFps: null,
      averageFrameMs: null,
      p95FrameMs: null,
      slowFramePercent: null,
      budgetMs,
    };
  }

  const totalFrameMs = valid.reduce((total, value) => total + value, 0);
  const averageFrameMs = totalFrameMs / valid.length;
  const averageFps = 1_000 / averageFrameMs;
  const slowFrames = valid.filter((value) => value > budgetMs).length;

  return {
    stageId,
    title,
    durationMs,
    frames: valid.length,
    averageFps,
    averageFrameMs,
    p95FrameMs: percentile(valid, 0.95),
    slowFramePercent: (slowFrames / valid.length) * 100,
    budgetMs,
  };
}

export function formatMetric(value: number | null | undefined, decimals = 1): string {
  return value == null || !Number.isFinite(value) ? "—" : value.toFixed(decimals);
}
