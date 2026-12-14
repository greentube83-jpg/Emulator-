import { describe, expect, it } from "vitest";

import { BENCHMARK_STAGES, isMeasuredReport, percentile, summarizeStage, TARGET_FRAME_BUDGET_MS } from "../lib/benchmark/metrics";

describe("benchmark metrics", () => {
  it("calculates average FPS and p95 frame time from observed intervals", () => {
    const metric = summarizeStage("gpu", "GPU / render load", 5_000, [8, 8.2, 8.4, 16.7]);
    expect(metric.frames).toBe(4);
    expect(metric.averageFrameMs).toBeCloseTo(10.325, 3);
    expect(metric.averageFps).toBeCloseTo(96.852, 2);
    expect(metric.p95FrameMs).toBe(16.7);
  });

  it("marks intervals above the S24-class 120 Hz frame budget as slow", () => {
    const metric = summarizeStage("motion", "Animation smoothness", 5_000, [8.1, 8.4, 16.8]);
    expect(metric.budgetMs).toBeCloseTo(8.333, 2);
    expect(metric.slowFramePercent).toBeCloseTo(66.667, 2);
    expect(TARGET_FRAME_BUDGET_MS).toBeCloseTo(8.333, 2);
  });

  it("ignores invalid and implausibly long frame gaps", () => {
    const metric = summarizeStage("avatar3d", "3D avatar scene", 5_000, [0, -3, Number.NaN, 17, 1_400]);
    expect(metric.frames).toBe(1);
    expect(metric.averageFps).toBeCloseTo(1000 / 17, 4);
  });

  it("returns explicit unavailable values when no frame samples exist", () => {
    const metric = summarizeStage("gpu", "GPU / render load", 5_000, []);
    expect(metric.frames).toBe(0);
    expect(metric.averageFps).toBeNull();
    expect(metric.slowFramePercent).toBeNull();
  });

  it("rejects unmeasured reports and accepts a complete measured report", () => {
    const stages = BENCHMARK_STAGES.map((stage) => summarizeStage(stage.id, stage.title, stage.durationMs, [8, 9]));
    const report = { id: "1", startedAt: "2026-12-13", durationMs: 15000, targetRefreshHz: 120, stages };
    expect(isMeasuredReport(report)).toBe(true);
    expect(isMeasuredReport({ ...report, stages: stages.map((stage) => ({ ...stage, frames: 0 })) })).toBe(false);
    expect(isMeasuredReport({ ...report, stages: stages.slice(1) })).toBe(false);
    expect(isMeasuredReport(null)).toBe(false);
  });

  it("returns null for an empty percentile and a sorted p95 for samples", () => {
    expect(percentile([], 0.95)).toBeNull();
    expect(percentile([3, 1, 4, 2], 0.95)).toBe(4);
  });
});
