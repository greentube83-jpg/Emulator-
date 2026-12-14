import * as Device from "expo-device";
import { StatusBar } from "expo-status-bar";
import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Dimensions,
  PixelRatio,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { GLBenchmarkView } from "@/components/benchmark/GLBenchmarkView";
import { useBenchmark } from "@/hooks/use-benchmark";
import {
  BENCHMARK_STAGES,
  formatMetric,
  TARGET_FRAME_BUDGET_MS,
  TARGET_REFRESH_HZ,
  type StageMetric,
} from "@/lib/benchmark/metrics";
import { isGalaxyS24Base, S24_REFERENCE_NOTICE, S24_REFERENCE_PROFILE } from "@/lib/benchmark/s24-profile";

const C = {
  bg: "#DCE8F0",
  surface: "#F7FAFC",
  surfaceAlt: "#EDF3F6",
  ink: "#152630",
  muted: "#647B87",
  line: "#C6D5DE",
  blue: "#326B8A",
  blueDark: "#244F68",
  mint: "#117D72",
  red: "#B94843",
  white: "#FFFFFF",
};

const S24_REFERENCE_ROWS = [
  {
    label: "DISPLAY",
    value: `${S24_REFERENCE_PROFILE.display.sizeInches}\" ${S24_REFERENCE_PROFILE.display.technology} · ${S24_REFERENCE_PROFILE.display.resolution} · ${S24_REFERENCE_PROFILE.display.refreshRate} · ${S24_REFERENCE_PROFILE.display.peakBrightnessNits.toLocaleString()} nit peak · ${S24_REFERENCE_PROFILE.display.hdr}`,
  },
  {
    label: "PROCESSOR / GPU",
    value: `${S24_REFERENCE_PROFILE.chipset.name} · ${S24_REFERENCE_PROFILE.chipset.cpu} · ${S24_REFERENCE_PROFILE.chipset.gpu} (${S24_REFERENCE_PROFILE.chipset.regionNote})`,
  },
  { label: "MEMORY / BATTERY", value: `${S24_REFERENCE_PROFILE.ramGb} GB RAM · ${S24_REFERENCE_PROFILE.batteryMah.toLocaleString()} mAh` },
  { label: "REAR CAMERAS", value: S24_REFERENCE_PROFILE.rearCameras.join(" · ") },
  { label: "OS SUPPORT", value: S24_REFERENCE_PROFILE.osUpdates },
];

function MetricCard({ label, value, unit, note }: { label: string; value: string; unit?: string; note?: string }) {
  return (
    <View style={styles.metricCard}>
      <Text style={styles.metricLabel}>{label}</Text>
      <View style={styles.metricValueRow}>
        <Text style={styles.metricValue}>{value}</Text>
        {unit ? <Text style={styles.metricUnit}>{unit}</Text> : null}
      </View>
      {note ? <Text style={styles.metricNote}>{note}</Text> : null}
    </View>
  );
}

function ResultRow({ metric }: { metric: StageMetric }) {
  const hasData = metric.frames > 0;
  return (
    <View
      accessible
      accessibilityLabel={`${metric.title}, ${metric.frames.toLocaleString()} frame intervals, ${hasData ? `${metric.durationMs / 1000} seconds` : "no samples"}`}
      testID={`benchmark-stage-${metric.stageId}`}
      style={styles.resultRow}
    >
      <View style={styles.resultLeft}>
        <View style={[styles.resultDot, { backgroundColor: hasData ? C.mint : C.red }]} />
        <View style={{ flex: 1 }}>
          <Text style={styles.resultTitle}>{metric.title}</Text>
          <Text style={styles.resultSub}>{metric.frames.toLocaleString()} frame intervals · {hasData ? `${metric.durationMs / 1000}s` : "no samples"}</Text>
        </View>
      </View>
      <View style={styles.resultNumbers}>
        <Text style={styles.resultFps}>{hasData ? formatMetric(metric.averageFps, 0) : "—"}<Text style={styles.resultFpsUnit}> fps</Text></Text>
        <Text style={styles.resultSub}>{hasData ? `${formatMetric(metric.p95FrameMs)} ms p95` : "measurement unavailable"}</Text>
      </View>
    </View>
  );
}

function readDeviceInfo() {
  const screen = Dimensions.get("screen");
  const density = PixelRatio.get();
  return {
    windowResolution: screen.width && screen.height ? `${Math.round(screen.width * density)} × ${Math.round(screen.height * density)}` : "—",
    manufacturer: Device.manufacturer || "Unknown maker",
    modelName: Device.modelName || "Unknown model",
    modelId: Device.modelId || "model ID unavailable",
    osVersion: Device.osVersion || "version unavailable",
    memory: Device.totalMemory ? `${(Device.totalMemory / 1024 ** 3).toFixed(1)} GB total` : "Not exposed by OS",
  };
}

const initialWebDeviceInfo = {
  windowResolution: "—",
  manufacturer: "Unknown maker",
  modelName: "Unknown model",
  modelId: "model ID unavailable",
  osVersion: "version unavailable",
  memory: "Not exposed by OS",
};

export default function DashboardScreen() {
  const bench = useBenchmark();
  const [renderer, setRenderer] = useState("Reading renderer…");
  const [glVersion, setGlVersion] = useState("—");
  // Web SSR and the browser have different dimensions/device data. Match the
  // initial markup, then read the actual browser values after hydration.
  const [deviceInfo, setDeviceInfo] = useState(() => Platform.OS === "web" ? initialWebDeviceInfo : readDeviceInfo());
  useEffect(() => {
    const update = () => setDeviceInfo(readDeviceInfo());
    update();
    const subscription = Dimensions.addEventListener("change", update);
    return () => subscription.remove();
  }, []);
  const { windowResolution, manufacturer, modelName, modelId, osVersion, memory } = deviceInfo;
  const isGalaxyS24 = isGalaxyS24Base(manufacturer, modelName, modelId);
  const deviceLabel = `${manufacturer} ${modelName}`;
  const runLabel = useMemo(() => {
    if (bench.status === "running") return `RUNNING · ${bench.currentStage?.shortTitle ?? "TEST"}`;
    if (bench.status === "complete") return "RUN COMPLETE";
    if (bench.status === "stopped") return "RUN STOPPED";
    if (bench.status === "error") return "RUN FAILED";
    return "READY TO MEASURE";
  }, [bench.currentStage?.shortTitle, bench.status]);

  const resultList = bench.results.length ? bench.results : bench.lastReport?.stages ?? [];
  const currentMetric = bench.results[bench.results.length - 1] ?? bench.lastReport?.stages[bench.lastReport.stages.length - 1] ?? null;
  const reportStatusLabel = bench.status === "complete" ? bench.saveStatus === "saved" ? "SAVED LOCALLY" : bench.saveStatus === "error" ? "SAVE FAILED" : "SAVING…" : bench.status === "running" ? "CAPTURING" : bench.status === "error" ? "RUN FAILED" : resultList.length ? "LAST REPORT" : "AWAITING RUN";

  return (
    <SafeAreaView style={styles.safe} edges={["top", "left", "right"]}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.page} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <View style={styles.brandLockup}>
            <View style={styles.brandMark}>
              <View style={styles.markOuter} />
              <View style={styles.markInner} />
              <View style={styles.markCore} />
            </View>
            <View>
              <Text style={styles.brand}>FRAMECHECK</Text>
              <Text style={styles.brandSub}>ANDROID VISUAL LAB</Text>
            </View>
          </View>
          <View style={styles.profileBadge}>
            <Text style={styles.profileBadgeTop}>TARGET PROFILE</Text>
            <Text style={styles.profileBadgeBottom}>S24 · 120 Hz</Text>
          </View>
        </View>

        <View style={styles.introRow}>
          <View style={{ flex: 1 }}>
            <Text testID="benchmark-screen-title" style={styles.eyebrow}>ON-DEVICE GRAPHICS TEST</Text>
            <Text style={styles.headline}>Measure what{`
`}this phone renders.</Text>
          </View>
          <View style={styles.s24Chip}>
            <Text style={styles.s24ChipMain}>{isGalaxyS24 ? "S24 MATCH" : "S24 PROFILE"}</Text>
            <Text style={styles.s24ChipSub}>{isGalaxyS24 ? "TARGET DEVICE" : "REFERENCE MODE"}</Text>
          </View>
        </View>

        {bench.status === "idle" || bench.status === "error" ? (
          <View style={styles.glPlaceholder}>
            <Text style={styles.placeholderKicker}>{bench.status === "error" ? "GRAPHICS RUN FAILED" : "GRAPHICS IDLE · SAFE STARTUP"}</Text>
            <Text style={styles.placeholderText}>{bench.status === "error" ? bench.error : "The OpenGL scene stays off until you start the benchmark."}</Text>
          </View>
        ) : (
          <GLBenchmarkView
            mode={bench.activeStage}
            onFrame={bench.onFrame}
            onRendererInfo={(name, version) => { setRenderer(name); setGlVersion(version); }}
            onError={(message) => { setRenderer("Unavailable"); setGlVersion("—"); bench.fail(message); }}
          />
        )}

        <View style={styles.quickStats}>
          <View style={styles.quickStat}>
            <Text style={styles.quickValue}>{bench.status === "running" ? formatMetric(bench.liveFps, 0) : TARGET_REFRESH_HZ}</Text>
            <Text style={styles.quickLabel}>{bench.status === "running" ? "LIVE FPS" : "HZ TARGET"}</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.quickStat}>
            <Text style={styles.quickValue}>{bench.status === "running" ? formatMetric(bench.liveP95) : formatMetric(TARGET_FRAME_BUDGET_MS, 2)}</Text>
            <Text style={styles.quickLabel}>{bench.status === "running" ? "P95 · MS" : "FRAME BUDGET · MS"}</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.quickStat}>
            <Text style={styles.quickValue}>{windowResolution}</Text>
            <Text style={styles.quickLabel}>WINDOW PIXELS*</Text>
          </View>
        </View>
        <Text style={styles.smallNote}>* App-window estimate from logical size × density; not a direct panel-mode readout.</Text>

        <View style={styles.runPanel}>
          <View style={styles.runPanelTop}>
            <View>
              <Text style={styles.panelEyebrow}>AUTOMATED SUITE · 15 SEC</Text>
              <Text testID="benchmark-run-status" accessibilityLabel={runLabel} style={styles.runTitle}>{runLabel}</Text>
            </View>
            {bench.status === "running" ? <ActivityIndicator color={C.blue} /> : <View style={[styles.statusMark, bench.status === "complete" && styles.statusMarkComplete]} />}
          </View>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${Math.round(bench.runProgress * 100)}%` }]} />
          </View>
          <View style={styles.stageTrack}>
            {BENCHMARK_STAGES.map((stage, index) => {
              const done = bench.results.some((result) => result.stageId === stage.id) || (bench.status === "complete" && bench.results.length > index);
              const active = bench.activeStage === stage.id;
              return (
                <View key={stage.id} style={styles.stageItem}>
                  <View style={[styles.stageNumber, done && styles.stageNumberDone, active && styles.stageNumberActive]}>
                    <Text style={[styles.stageNumberText, (done || active) && styles.stageNumberTextActive]}>{done ? "✓" : `0${index + 1}`}</Text>
                  </View>
                  <Text style={[styles.stageLabel, active && styles.stageLabelActive]}>{stage.shortTitle}</Text>
                </View>
              );
            })}
          </View>
          <View style={styles.buttonRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={bench.status === "running" ? "STOP RUN" : bench.status === "complete" ? "RUN AGAIN" : "START FULL SUITE"}
              testID="benchmark-run-button"
              onPress={bench.status === "running" ? bench.stop : bench.start}
              style={({ pressed }) => [styles.primaryButton, pressed && styles.buttonPressed, bench.status === "running" && styles.stopButton]}
            >
              <Text style={styles.primaryButtonText}>{bench.status === "running" ? "STOP RUN" : bench.status === "complete" ? "RUN AGAIN" : "START FULL SUITE"}</Text>
              <Text style={styles.buttonArrow}>{bench.status === "running" ? "×" : "↗"}</Text>
            </Pressable>
          </View>
          <Text style={styles.runHint}>{bench.status === "running" && bench.currentStage ? `${bench.currentStage.description} · ${Math.max(0, Math.ceil((bench.currentStage.durationMs - bench.elapsedMs) / 1000))}s remaining` : bench.status === "error" ? "No report was saved for this run. You can try again." : "3 repeatable passes · results saved on this device"}</Text>
        </View>

        <View style={styles.sectionHeader}>
          <View>
            <Text style={styles.panelEyebrow}>MEASURED OUTPUT</Text>
            <Text style={styles.sectionTitle}>{bench.status === "running" ? "Live performance" : "Latest run"}</Text>
          </View>
          <Text testID="benchmark-report-status" accessibilityLabel={reportStatusLabel} style={styles.statusText}>{reportStatusLabel}</Text>
        </View>
        <View style={styles.metricsGrid}>
          <MetricCard label="AVERAGE FPS" value={bench.status === "running" ? formatMetric(bench.liveFps, 0) : formatMetric(currentMetric?.averageFps, 0)} unit="fps" note="app frame intervals" />
          <MetricCard label="P95 FRAME TIME" value={bench.status === "running" ? formatMetric(bench.liveP95) : formatMetric(currentMetric?.p95FrameMs)} unit="ms" note="lower is smoother" />
          <MetricCard label="SLOW FRAMES" value={bench.status === "running" ? "LIVE" : currentMetric ? `${formatMetric(currentMetric.slowFramePercent, 0)}%` : "—"} note={`>${formatMetric(TARGET_FRAME_BUDGET_MS, 2)} ms budget`} />
        </View>

        <View style={styles.sectionHeader}>
          <View>
            <Text style={styles.panelEyebrow}>STAGE BREAKDOWN</Text>
            <Text style={styles.sectionTitle}>Three render passes</Text>
          </View>
          <Text style={styles.durationLabel}>5 SEC EACH</Text>
        </View>
        <View style={styles.resultsPanel}>
          {resultList.length ? resultList.map((metric) => <ResultRow key={metric.stageId} metric={metric} />) : BENCHMARK_STAGES.map((stage, index) => (
            <View key={stage.id} style={styles.previewStageRow}>
              <View style={styles.stageNumber}><Text style={styles.stageNumberText}>0{index + 1}</Text></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.resultTitle}>{stage.title}</Text>
                <Text style={styles.resultSub}>{stage.description}</Text>
              </View>
              <Text style={styles.pendingText}>{bench.activeStage === stage.id ? "LIVE" : "READY"}</Text>
            </View>
          ))}
          {bench.status === "stopped" ? <Text style={styles.stoppedNote}>Run stopped before all stages finished. Completed stages remain in the current session.</Text> : null}
          {bench.status === "error" ? <Text accessibilityRole="alert" style={styles.stoppedNote}>{bench.error}</Text> : null}
        </View>

        <View style={styles.sectionHeader}>
          <View>
            <Text style={styles.panelEyebrow}>DEVICE & RENDERER</Text>
            <Text style={styles.sectionTitle}>What is being measured</Text>
          </View>
          <View style={styles.readingDot} />
        </View>
        <View style={styles.devicePanel}>
          <View style={styles.deviceTop}>
            <View style={styles.deviceGlyph}><Text style={styles.deviceGlyphText}>▣</Text></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.deviceName}>{deviceLabel}</Text>
              <Text style={styles.deviceSub}>{modelId} · Android {osVersion}</Text>
            </View>
            <Text style={[styles.matchTag, isGalaxyS24 && styles.matchTagGood]}>{isGalaxyS24 ? "MATCH" : "DETECTED"}</Text>
          </View>
          <View style={styles.divider} />
          <View style={styles.deviceDetailRow}><Text style={styles.detailLabel}>GL RENDERER</Text><Text style={styles.detailValue} numberOfLines={1}>{renderer}</Text></View>
          <View style={styles.deviceDetailRow}><Text style={styles.detailLabel}>GL VERSION</Text><Text style={styles.detailValue} numberOfLines={1}>{glVersion}</Text></View>
          <View style={styles.deviceDetailRow}><Text style={styles.detailLabel}>MEMORY</Text><Text style={styles.detailValue}>{memory}</Text></View>
          <View style={styles.deviceDetailRow}><Text style={styles.detailLabel}>PROFILE</Text><Text style={styles.detailValue}>120 Hz ambition · 8.33 ms budget</Text></View>
        </View>

        <View style={styles.sectionHeader}>
          <View>
            <Text style={styles.panelEyebrow}>REFERENCE DEVICE</Text>
            <Text style={styles.sectionTitle}>{S24_REFERENCE_PROFILE.name} specifications</Text>
          </View>
          <Text style={styles.durationLabel}>TARGET ONLY</Text>
        </View>
        <View style={styles.referencePanel}>
          <View style={styles.referenceBadgeRow}>
            <Text style={styles.referenceBadge}>S24 REFERENCE PROFILE</Text>
            <Text style={styles.referenceTarget}>NOT EMULATED</Text>
          </View>
          {S24_REFERENCE_ROWS.map((row) => (
            <View key={row.label} style={styles.referenceSpecRow}>
              <Text style={styles.referenceLabel}>{row.label}</Text>
              <Text style={styles.referenceValue}>{row.value}</Text>
            </View>
          ))}
          <Text style={styles.referenceNotice}>{S24_REFERENCE_NOTICE}</Text>
        </View>

        <View style={styles.disclaimer}>
          <Text style={styles.disclaimerMark}>i</Text>
          <View style={{ flex: 1 }}>
            <Text style={styles.disclaimerTitle}>FrameCheck tests its own render path</Text>
            <Text style={styles.disclaimerText}>It does not launch or capture other apps, and Android does not expose vendor GPU counters here. Frame intervals are app-level estimates; compare phones at similar brightness, refresh mode, temperature, and power state. A Web Preview run is not a handset result.</Text>
          </View>
        </View>
        <Text style={styles.footer}>FRAMECHECK · VISUAL PERFORMANCE, MEASURED ON DEVICE</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  page: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 34, gap: 15 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 4 },
  brandLockup: { flexDirection: "row", alignItems: "center", gap: 10 },
  brandMark: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  markOuter: { position: "absolute", width: 31, height: 31, borderWidth: 2, borderColor: C.blue, borderRadius: 9, transform: [{ rotate: "-8deg" }] },
  markInner: { width: 15, height: 15, borderWidth: 2, borderColor: C.blue, borderRadius: 5, transform: [{ rotate: "24deg" }] },
  markCore: { position: "absolute", width: 5, height: 5, borderRadius: 2.5, backgroundColor: C.mint },
  brand: { color: C.ink, fontSize: 13, fontWeight: "900", letterSpacing: 1.5 },
  brandSub: { color: C.muted, fontSize: 8, fontWeight: "700", letterSpacing: 1.3, marginTop: 2 },
  profileBadge: { borderWidth: 1, borderColor: C.line, borderRadius: 9, paddingHorizontal: 10, paddingVertical: 6, alignItems: "flex-end", backgroundColor: "#E7EFF3" },
  profileBadgeTop: { fontSize: 7, fontWeight: "800", color: C.muted, letterSpacing: 1.0 },
  profileBadgeBottom: { fontSize: 10, fontWeight: "800", color: C.blueDark, marginTop: 2 },
  introRow: { flexDirection: "row", alignItems: "flex-end", gap: 10, marginTop: 1 },
  eyebrow: { color: C.blue, fontSize: 9, fontWeight: "800", letterSpacing: 1.4, marginBottom: 5 },
  headline: { color: C.ink, fontSize: 26, lineHeight: 29, fontWeight: "800", letterSpacing: -0.8 },
  s24Chip: { borderLeftWidth: 1, borderColor: C.line, paddingLeft: 10, paddingBottom: 3 },
  s24ChipMain: { color: C.blueDark, fontSize: 9, fontWeight: "900", letterSpacing: 0.8 },
  s24ChipSub: { color: C.muted, fontSize: 7, letterSpacing: 0.8, marginTop: 3 },
  glPlaceholder: { height: 248, overflow: "hidden", borderRadius: 22, backgroundColor: "#101923", alignItems: "center", justifyContent: "center", paddingHorizontal: 28, gap: 8 },
  placeholderKicker: { color: "#7EE6C9", fontSize: 9, letterSpacing: 1.2, fontWeight: "900", textAlign: "center" },
  placeholderText: { color: "#DCE8F0", fontSize: 11, lineHeight: 16, textAlign: "center" },
  quickStats: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: "#E9F0F4", borderWidth: 1, borderColor: C.line, borderRadius: 14, paddingVertical: 11, paddingHorizontal: 10 },
  quickStat: { flex: 1, alignItems: "center", gap: 3 },
  quickValue: { color: C.ink, fontSize: 16, fontWeight: "800", fontVariant: ["tabular-nums"] },
  quickLabel: { color: C.muted, fontSize: 7, fontWeight: "800", letterSpacing: 0.45, textAlign: "center" },
  statDivider: { height: 27, width: 1, backgroundColor: C.line },
  smallNote: { color: C.muted, fontSize: 9, marginTop: -9, marginLeft: 2 },
  runPanel: { backgroundColor: C.surface, borderRadius: 18, borderWidth: 1, borderColor: C.line, padding: 15, gap: 11 },
  runPanelTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  panelEyebrow: { color: C.blue, fontSize: 8, fontWeight: "900", letterSpacing: 1.25 },
  runTitle: { color: C.ink, fontSize: 14, fontWeight: "800", marginTop: 4 },
  statusMark: { width: 9, height: 9, borderRadius: 5, backgroundColor: "#9BAFB9" },
  statusMarkComplete: { backgroundColor: C.mint },
  progressTrack: { height: 4, borderRadius: 3, backgroundColor: "#DCE6EB", overflow: "hidden" },
  progressFill: { height: "100%", backgroundColor: C.blue, borderRadius: 3 },
  stageTrack: { flexDirection: "row", justifyContent: "space-between", paddingTop: 1 },
  stageItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  stageNumber: { width: 23, height: 23, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: "#F4F8FA", alignItems: "center", justifyContent: "center" },
  stageNumberDone: { backgroundColor: "#DDF3EE", borderColor: "#A7D8CD" },
  stageNumberActive: { borderColor: C.blue, backgroundColor: "#E3EEF4" },
  stageNumberText: { color: C.muted, fontSize: 8, fontWeight: "800" },
  stageNumberTextActive: { color: C.blueDark },
  stageLabel: { color: C.muted, fontSize: 8, fontWeight: "700", letterSpacing: 0.2 },
  stageLabelActive: { color: C.blueDark },
  buttonRow: { flexDirection: "row", gap: 9 },
  primaryButton: { flex: 1, minHeight: 47, borderRadius: 11, backgroundColor: C.blue, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 9 },
  stopButton: { backgroundColor: C.red },
  buttonPressed: { opacity: 0.82, transform: [{ scale: 0.99 }] },
  primaryButtonText: { color: C.white, fontSize: 11, fontWeight: "900", letterSpacing: 1.0 },
  buttonArrow: { color: C.white, fontSize: 15, fontWeight: "700" },
  runHint: { color: C.muted, fontSize: 9, textAlign: "center", marginTop: -4 },
  sectionHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", marginTop: 2 },
  sectionTitle: { color: C.ink, fontSize: 15, fontWeight: "800", marginTop: 3 },
  statusText: { color: C.muted, fontSize: 7, fontWeight: "800", letterSpacing: 0.7, marginBottom: 2 },
  durationLabel: { color: C.muted, fontSize: 8, fontWeight: "800", letterSpacing: 0.8, marginBottom: 2 },
  metricsGrid: { flexDirection: "row", gap: 8 },
  metricCard: { flex: 1, minHeight: 81, paddingHorizontal: 10, paddingVertical: 10, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 13 },
  metricLabel: { color: C.muted, fontSize: 7, fontWeight: "900", letterSpacing: 0.7 },
  metricValueRow: { flexDirection: "row", alignItems: "baseline", marginTop: 5, gap: 3 },
  metricValue: { color: C.ink, fontSize: 22, fontWeight: "800", fontVariant: ["tabular-nums"] },
  metricUnit: { color: C.blue, fontSize: 9, fontWeight: "800" },
  metricNote: { color: C.muted, fontSize: 8, marginTop: 2 },
  resultsPanel: { backgroundColor: C.surface, borderRadius: 15, borderWidth: 1, borderColor: C.line, paddingHorizontal: 13 },
  resultRow: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.surfaceAlt, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  resultLeft: { flexDirection: "row", alignItems: "center", gap: 9, flex: 1 },
  resultDot: { width: 6, height: 6, borderRadius: 4 },
  resultTitle: { color: C.ink, fontSize: 11, fontWeight: "800" },
  resultSub: { color: C.muted, fontSize: 8, marginTop: 3 },
  resultNumbers: { alignItems: "flex-end" },
  resultFps: { color: C.blueDark, fontSize: 14, fontWeight: "900", fontVariant: ["tabular-nums"] },
  resultFpsUnit: { fontSize: 8, color: C.muted },
  previewStageRow: { minHeight: 53, flexDirection: "row", alignItems: "center", gap: 9, borderBottomWidth: 1, borderBottomColor: C.surfaceAlt },
  pendingText: { color: C.muted, fontSize: 7, fontWeight: "900", letterSpacing: 0.7 },
  stoppedNote: { color: C.red, fontSize: 9, paddingVertical: 9, lineHeight: 13 },
  readingDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.mint, marginBottom: 5 },
  devicePanel: { backgroundColor: C.surface, borderRadius: 15, borderWidth: 1, borderColor: C.line, padding: 13, gap: 9 },
  deviceTop: { flexDirection: "row", alignItems: "center", gap: 9 },
  deviceGlyph: { width: 31, height: 36, borderRadius: 7, borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center", backgroundColor: C.surfaceAlt },
  deviceGlyphText: { color: C.blue, fontSize: 18 },
  deviceName: { color: C.ink, fontSize: 11, fontWeight: "800" },
  deviceSub: { color: C.muted, fontSize: 8, marginTop: 2 },
  matchTag: { color: C.blue, backgroundColor: "#E4EFF4", borderRadius: 5, paddingHorizontal: 6, paddingVertical: 4, fontSize: 7, fontWeight: "900", letterSpacing: 0.5 },
  matchTagGood: { color: C.mint, backgroundColor: "#DDF3EE" },
  divider: { height: 1, backgroundColor: C.surfaceAlt, marginVertical: 1 },
  deviceDetailRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  detailLabel: { color: C.muted, fontSize: 7, fontWeight: "900", letterSpacing: 0.6 },
  detailValue: { color: C.ink, fontSize: 8, fontWeight: "700", flexShrink: 1, textAlign: "right" },
  referencePanel: { backgroundColor: C.surface, borderRadius: 15, borderWidth: 1, borderColor: C.line, padding: 13, gap: 9 },
  referenceBadgeRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingBottom: 2 },
  referenceBadge: { color: C.blueDark, fontSize: 8, fontWeight: "900", letterSpacing: 0.65 },
  referenceTarget: { color: C.muted, fontSize: 7, fontWeight: "900", letterSpacing: 0.6 },
  referenceSpecRow: { flexDirection: "row", alignItems: "flex-start", gap: 10, borderTopWidth: 1, borderTopColor: C.surfaceAlt, paddingTop: 8 },
  referenceLabel: { color: C.muted, fontSize: 7, fontWeight: "900", letterSpacing: 0.45, width: 84 },
  referenceValue: { color: C.ink, fontSize: 8, fontWeight: "700", lineHeight: 12, flex: 1 },
  referenceNotice: { color: C.muted, fontSize: 8, lineHeight: 12, paddingTop: 2 },
  disclaimer: { flexDirection: "row", gap: 9, padding: 12, borderRadius: 12, backgroundColor: "#E9F0F4", borderWidth: 1, borderColor: C.line },
  disclaimerMark: { width: 16, height: 16, borderRadius: 8, textAlign: "center", overflow: "hidden", color: C.blueDark, backgroundColor: "#D3E2EA", fontWeight: "900", fontSize: 10, lineHeight: 16 },
  disclaimerTitle: { color: C.ink, fontSize: 9, fontWeight: "900", marginBottom: 3 },
  disclaimerText: { color: C.muted, fontSize: 8, lineHeight: 12 },
  footer: { textAlign: "center", color: C.muted, fontSize: 7, fontWeight: "800", letterSpacing: 1, marginTop: 3 },
});
