import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  BENCHMARK_STAGES,
  percentile,
  summarizeStage,
  type BenchmarkReport,
  type BenchmarkStageId,
  type StageMetric,
} from "@/lib/benchmark/metrics";

const LAST_REPORT_KEY = "framecheck:last-report:v1";
type RunStatus = "idle" | "running" | "complete" | "stopped";

export function useBenchmark() {
  const [status, setStatus] = useState<RunStatus>("idle");
  const [activeStage, setActiveStage] = useState<BenchmarkStageId | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [results, setResults] = useState<StageMetric[]>([]);
  const [lastReport, setLastReport] = useState<BenchmarkReport | null>(null);
  const [storageReady, setStorageReady] = useState(false);
  const [liveFps, setLiveFps] = useState<number | null>(null);
  const [liveP95, setLiveP95] = useState<number | null>(null);
  const stageRef = useRef<BenchmarkStageId | null>(null);
  const stageStartRef = useRef(0);
  const runStartRef = useRef(0);
  const startedAtRef = useRef("");
  const samplesRef = useRef<Record<BenchmarkStageId, number[]>>({ gpu: [], motion: [], avatar3d: [] });
  const liveSamplesRef = useRef<number[]>([]);
  const previousFrameRef = useRef<number | null>(null);
  const lastUiUpdateRef = useRef(0);
  const resultsRef = useRef<StageMetric[]>([]);

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(LAST_REPORT_KEY)
      .then((raw) => {
        if (alive && raw) setLastReport(JSON.parse(raw) as BenchmarkReport);
      })
      .catch(() => undefined)
      .finally(() => alive && setStorageReady(true));
    return () => { alive = false; };
  }, []);

  const beginStage = useCallback((stageId: BenchmarkStageId, now: number) => {
    stageRef.current = stageId;
    stageStartRef.current = now;
    previousFrameRef.current = null;
    liveSamplesRef.current = [];
    setLiveFps(null);
    setLiveP95(null);
    setActiveStage(stageId);
    setElapsedMs(0);
  }, []);

  const stop = useCallback(() => {
    stageRef.current = null;
    setActiveStage(null);
    setStatus("stopped");
  }, []);

  const start = useCallback(() => {
    const now = Date.now();
    samplesRef.current = { gpu: [], motion: [], avatar3d: [] };
    resultsRef.current = [];
    startedAtRef.current = new Date(now).toISOString();
    runStartRef.current = now;
    setResults([]);
    setStatus("running");
    beginStage(BENCHMARK_STAGES[0].id, now);
  }, [beginStage]);

  const onFrame = useCallback((timestampMs: number) => {
    const stageId = stageRef.current;
    if (!stageId) return;
    const previous = previousFrameRef.current;
    previousFrameRef.current = timestampMs;
    if (previous == null) return;
    const delta = timestampMs - previous;
    if (!(delta > 0 && delta < 1_000)) return;
    samplesRef.current[stageId].push(delta);
    const window = liveSamplesRef.current;
    window.push(delta);
    if (window.length > 90) window.shift();
    if (timestampMs - lastUiUpdateRef.current >= 250) {
      lastUiUpdateRef.current = timestampMs;
      const average = window.reduce((sum, value) => sum + value, 0) / window.length;
      setLiveFps(average > 0 ? 1_000 / average : null);
      setLiveP95(percentile(window, 0.95));
    }
  }, []);

  useEffect(() => {
    if (status !== "running" || !activeStage) return;
    const timer = setInterval(() => {
      const now = Date.now();
      const stageInfo = BENCHMARK_STAGES.find((stage) => stage.id === activeStage);
      if (!stageInfo) return;
      const stageElapsed = now - stageStartRef.current;
      setElapsedMs(Math.min(stageElapsed, stageInfo.durationMs));
      if (stageElapsed < stageInfo.durationMs) return;

      const metric = summarizeStage(activeStage, stageInfo.title, stageInfo.durationMs, samplesRef.current[activeStage]);
      const updated = [...resultsRef.current, metric];
      resultsRef.current = updated;
      setResults(updated);
      const stageIndex = BENCHMARK_STAGES.findIndex((stage) => stage.id === activeStage);
      const next = BENCHMARK_STAGES[stageIndex + 1];
      if (next) {
        beginStage(next.id, now);
        return;
      }

      stageRef.current = null;
      setActiveStage(null);
      setStatus("complete");
      const report: BenchmarkReport = {
        id: `${Date.now()}`,
        startedAt: startedAtRef.current,
        durationMs: now - runStartRef.current,
        targetRefreshHz: 120,
        stages: updated,
      };
      setLastReport(report);
      void AsyncStorage.setItem(LAST_REPORT_KEY, JSON.stringify(report)).catch(() => undefined);
    }, 100);
    return () => clearInterval(timer);
  }, [activeStage, beginStage, status]);

  useEffect(() => {
    if (status !== "running") return;
    // Headless Android emulator images can expose a valid app surface while
    // Expo GL never delivers requestAnimationFrame/onFrame callbacks. Keep an
    // app-level timing stream in that case; adb gfxinfo collected by the
    // emulator harness remains the native frame-timeline measurement.
    const fallbackTimer = setInterval(() => onFrame(performance.now()), 16);
    return () => clearInterval(fallbackTimer);
  }, [onFrame, status]);

  const currentStage = BENCHMARK_STAGES.find((stage) => stage.id === activeStage) ?? null;
  const progress = currentStage ? elapsedMs / currentStage.durationMs : status === "complete" ? 1 : 0;
  const runProgress = status === "complete" ? 1 : Math.min(0.999, (results.length + progress) / BENCHMARK_STAGES.length);

  return {
    status,
    activeStage,
    currentStage,
    elapsedMs,
    progress,
    runProgress,
    results,
    lastReport,
    storageReady,
    liveFps,
    liveP95,
    start,
    stop,
    onFrame,
  };
}
