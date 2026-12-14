import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  BENCHMARK_STAGES,
  isMeasuredReport,
  percentile,
  summarizeStage,
  type BenchmarkReport,
  type BenchmarkStageId,
  type StageMetric,
} from "@/lib/benchmark/metrics";

const LAST_REPORT_KEY = "framecheck:last-report:v1";
type RunStatus = "idle" | "running" | "complete" | "stopped" | "error";
type SaveStatus = "idle" | "saving" | "saved" | "error";

export function useBenchmark() {
  const [status, setStatus] = useState<RunStatus>("idle");
  const [activeStage, setActiveStage] = useState<BenchmarkStageId | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [results, setResults] = useState<StageMetric[]>([]);
  const [lastReport, setLastReport] = useState<BenchmarkReport | null>(null);
  const [storageReady, setStorageReady] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [error, setError] = useState<string | null>(null);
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
  const runIdRef = useRef(0);

  useEffect(() => {
    let alive = true;
    let attempt = 0;
    // The persisted report is reloaded asynchronously after process restart.
    // Every failure mode is logged (visible as ReactNativeJS in logcat) and
    // transient native read failures are retried a bounded number of times;
    // a silent swallow here made a restart check fail with no diagnosis.
    const load = () => {
      attempt += 1;
      AsyncStorage.getItem(LAST_REPORT_KEY)
        .then((raw) => {
          if (!alive) return;
          if (raw) {
            try {
              const report: unknown = JSON.parse(raw);
              if (isMeasuredReport(report)) {
                setLastReport(report);
                return;
              }
              console.warn("[benchmark] persisted report did not pass validation");
            } catch {
              console.warn("[benchmark] persisted report was not valid JSON");
            }
          } else {
            console.warn("[benchmark] no persisted report found (attempt " + attempt + ")");
          }
          if (attempt < 3) setTimeout(load, 1500);
        })
        .catch((error: unknown) => {
          if (!alive) return;
          console.warn("[benchmark] failed to read persisted report", error);
          if (attempt < 3) setTimeout(load, 1500);
        })
        .finally(() => {
          if (alive) setStorageReady(true);
        });
    };
    load();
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

  const fail = useCallback((message: string) => {
    if (!stageRef.current) return;
    stageRef.current = null;
    setActiveStage(null);
    setError(message);
    setStatus("error");
  }, []);

  const stop = useCallback(() => {
    stageRef.current = null;
    setActiveStage(null);
    setStatus("stopped");
  }, []);

  const start = useCallback(() => {
    const now = Date.now();
    runIdRef.current += 1;
    samplesRef.current = { gpu: [], motion: [], avatar3d: [] };
    resultsRef.current = [];
    startedAtRef.current = new Date(now).toISOString();
    runStartRef.current = now;
    lastUiUpdateRef.current = 0;
    setError(null);
    setSaveStatus("idle");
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
      if (metric.frames === 0) {
        fail(`No frame intervals were captured for ${stageInfo.title}.`);
        return;
      }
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
      setSaveStatus("saving");
      const currentRun = runIdRef.current;
      const report: BenchmarkReport = {
        id: `${Date.now()}`,
        startedAt: startedAtRef.current,
        durationMs: now - runStartRef.current,
        targetRefreshHz: 120,
        stages: updated,
      };
      setLastReport(report);
      void (async () => {
        try {
          const payload = JSON.stringify(report);
          await AsyncStorage.setItem(LAST_REPORT_KEY, payload);
          // Read the report back so "SAVED LOCALLY" means the data is
          // durably readable, not just that the write promise resolved.
          const stored = await AsyncStorage.getItem(LAST_REPORT_KEY);
          if (stored !== payload) {
            throw new Error("persisted report read-back did not match");
          }
          if (runIdRef.current === currentRun) setSaveStatus("saved");
        } catch (error) {
          console.warn("[benchmark] failed to persist report", error);
          if (runIdRef.current === currentRun) setSaveStatus("error");
        }
      })();
    }, 100);
    return () => clearInterval(timer);
  }, [activeStage, beginStage, fail, status]);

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
    saveStatus,
    error,
    liveFps,
    liveP95,
    start,
    stop,
    fail,
    onFrame,
  };
}
