import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { getApiBaseUrl } from "@/constants/oauth";

const OWNER = "greentube83-jpg";
const REPO = "Emulator-";
const REPOSITORY_URL = `https://github.com/${OWNER}/${REPO}`;
const ACTIONS_URL = `${REPOSITORY_URL}/actions/workflows/android-apk.yml`;
const RUNS_API_URL = `https://api.github.com/repos/${OWNER}/${REPO}/actions/workflows/android-apk.yml/runs?branch=main&per_page=1`;

const C = {
  background: "#DCE8F0",
  panel: "#F7FAFC",
  ink: "#152630",
  muted: "#647B87",
  line: "#C6D5DE",
  blue: "#326B8A",
  teal: "#117D72",
  amber: "#94610B",
  red: "#B94843",
  pale: "#E9F0F4",
  white: "#FFFFFF",
};

type WorkflowRun = {
  id: number;
  html_url: string;
  status: string;
  conclusion: string | null;
  head_sha: string;
  created_at: string;
  event: string;
};

function statusColor(run: WorkflowRun | null) {
  if (!run) return C.muted;
  if (run.status === "in_progress" || run.status === "queued") return C.amber;
  if (run.conclusion === "success") return C.teal;
  return run.conclusion === "failure" || run.conclusion === "timed_out" ? C.red : C.blue;
}

async function fetchWithTimeout(url: string, options: RequestInit = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchWorkflowRun(): Promise<WorkflowRun | null> {
  const base = getApiBaseUrl();
  if (Platform.OS === "web" || base) {
    try {
      const response = await fetchWithTimeout(`${base}/api/platform/v1/builds/latest`);
      if (response.ok) {
        const data = await response.json() as { run?: { id: number; url: string; status: string; conclusion: string | null; commitSha: string; createdAt: string; trigger: string } | null };
        if (data.run === null) return null;
        if (data.run?.id && data.run.commitSha) {
          return { id: data.run.id, html_url: data.run.url, status: data.run.status, conclusion: data.run.conclusion, head_sha: data.run.commitSha, created_at: data.run.createdAt, event: data.run.trigger };
        }
      }
    } catch {
      // Static previews or standalone native builds can still use public GitHub.
    }
  }
  const response = await fetchWithTimeout(RUNS_API_URL, { headers: { Accept: "application/vnd.github+json" } });
  if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status}`);
  const data = (await response.json()) as { workflow_runs?: WorkflowRun[] };
  return data.workflow_runs?.[0] ?? null;
}

function ActionButton({ title, onPress, secondary = false }: { title: string; onPress: () => void; secondary?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.actionButton, secondary && styles.secondaryButton, pressed && styles.pressed]}>
      <Text style={[styles.actionText, secondary && styles.secondaryText]}>{title}</Text>
    </Pressable>
  );
}

export default function PlatformHomeScreen() {
  const [run, setRun] = useState<WorkflowRun | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshedAt, setRefreshedAt] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setRun(await fetchWorkflowRun());
      setRefreshedAt(new Date().toLocaleTimeString());
    } catch {
      setError("Could not load the public GitHub Actions status. Check the network and try refresh.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { const timer = setTimeout(() => { void refresh(); }, 0); return () => clearTimeout(timer); }, [refresh]);

  const open = (url: string) => { void Linking.openURL(url); };
  const statusLabel = loading ? "CHECKING" : error ? "UNAVAILABLE" : run ? `${run.status.toUpperCase()}${run.conclusion ? ` · ${run.conclusion.toUpperCase()}` : ""}` : "NO RUNS YET";

  return (
    <SafeAreaView style={styles.safe} edges={["top", "left", "right"]}>
      <ScrollView contentContainerStyle={styles.page} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <View>
            <Text style={styles.brand}>EMULATOR-</Text>
            <Text style={styles.brandSub}>ANDROID ENGINEERING PLATFORM · MVP</Text>
          </View>
          <View style={[styles.liveBadge, error && styles.liveBadgeUnavailable]}><View style={[styles.liveDot, error && styles.liveDotUnavailable]} /><Text style={[styles.liveBadgeText, error && styles.liveBadgeTextUnavailable]}>{loading ? "CI CHECKING" : error ? "CI UNAVAILABLE" : "CI CONNECTED"}</Text></View>
        </View>

        <View style={styles.hero}>
          <Text style={styles.eyebrow}>BUILD → EMULATE → EVIDENCE</Text>
          <Text style={styles.title}>Android test control</Text>
          <Text style={styles.subtitle}>View the real GitHub Actions pipeline for APK builds and hosted Android Emulator smoke tests.</Text>
        </View>

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>LATEST MAIN-BRANCH RUN</Text>
              <Text style={[styles.runStatus, { color: statusColor(run) }]}>{statusLabel}</Text>
            </View>
            {loading ? <ActivityIndicator color={C.blue} /> : <View style={[styles.statusDot, { backgroundColor: statusColor(run) }]} />}
          </View>
          {error ? <Text style={styles.body}>{error}</Text> : run ? (
            <View style={styles.details}>
              <Text style={styles.detail}><Text style={styles.detailKey}>Run ID  </Text>{run.id}</Text>
              <Text style={styles.detail}><Text style={styles.detailKey}>Commit  </Text>{run.head_sha.slice(0, 12)}</Text>
              <Text style={styles.detail}><Text style={styles.detailKey}>Trigger  </Text>{run.event}</Text>
              <Text style={styles.detail}><Text style={styles.detailKey}>Started  </Text>{new Date(run.created_at).toLocaleString()}</Text>
              {refreshedAt ? <Text style={styles.freshness}>Fetched {refreshedAt} from the public GitHub Actions API</Text> : null}
            </View>
          ) : <Text style={styles.body}>No workflow run has been recorded yet.</Text>}
          <View style={styles.buttonRow}>
            <ActionButton title="REFRESH STATUS" onPress={() => void refresh()} secondary />
            <ActionButton title="OPEN RUN" onPress={() => open(run?.html_url ?? ACTIONS_URL)} />
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.label}>WHAT CI ACTUALLY TESTS</Text>
          <View style={styles.checkRow}><Text style={styles.checkMark}>01</Text><Text style={styles.body}>TypeScript, unit tests, and lint</Text></View>
          <View style={styles.checkRow}><Text style={styles.checkMark}>02</Text><Text style={styles.body}>Build a debug APK and boot Android Emulator</Text></View>
          <View style={styles.checkRow}><Text style={styles.checkMark}>03</Text><Text style={styles.body}>Install, launch, inspect logs and capture evidence</Text></View>
          <Text style={styles.notice}>Hosted emulator evidence is not physical-device verification. Full UI exploration and agent-controlled runs are not implemented yet.</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.label}>REPOSITORY</Text>
          <Text style={styles.repo}>{OWNER}/{REPO}</Text>
          <ActionButton title="OPEN REPOSITORY & ARTIFACTS" onPress={() => open(REPOSITORY_URL)} secondary />
        </View>

        <Text style={styles.footer}>Evidence is tied to GitHub run IDs and source commits; no success is simulated in this screen.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.background },
  page: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 30, gap: 14 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  brand: { color: C.ink, fontSize: 16, fontWeight: "900", letterSpacing: 1.2 },
  brandSub: { color: C.muted, fontSize: 7, fontWeight: "800", letterSpacing: 0.65, marginTop: 3 },
  liveBadge: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 6, backgroundColor: "#DDF3EE" },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.teal },
  liveBadgeText: { color: C.teal, fontSize: 7, fontWeight: "900", letterSpacing: 0.45 },
  liveBadgeUnavailable: { backgroundColor: "#FFF5DF" },
  liveDotUnavailable: { backgroundColor: C.amber },
  liveBadgeTextUnavailable: { color: C.amber },
  hero: { backgroundColor: "#E9F0F4", borderRadius: 17, borderWidth: 1, borderColor: C.line, padding: 16, gap: 7 },
  eyebrow: { color: C.blue, fontSize: 8, fontWeight: "900", letterSpacing: 1.1 },
  title: { color: C.ink, fontSize: 23, lineHeight: 28, fontWeight: "900", letterSpacing: -0.5 },
  subtitle: { color: C.muted, fontSize: 10, lineHeight: 15 },
  card: { backgroundColor: C.panel, borderRadius: 16, borderWidth: 1, borderColor: C.line, padding: 14, gap: 11 },
  cardHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  label: { color: C.blue, fontSize: 8, fontWeight: "900", letterSpacing: 0.85 },
  runStatus: { fontSize: 14, fontWeight: "900", marginTop: 5 },
  statusDot: { width: 9, height: 9, borderRadius: 5 },
  details: { gap: 4 },
  detail: { color: C.ink, fontSize: 9, fontWeight: "700" },
  detailKey: { color: C.muted, fontWeight: "800" },
  freshness: { color: C.muted, fontSize: 8, marginTop: 5 },
  body: { color: C.ink, fontSize: 9, lineHeight: 14, flexShrink: 1 },
  buttonRow: { flexDirection: "row", gap: 8 },
  actionButton: { minHeight: 39, flex: 1, paddingHorizontal: 9, borderRadius: 10, justifyContent: "center", alignItems: "center", backgroundColor: C.blue },
  secondaryButton: { backgroundColor: C.pale, borderWidth: 1, borderColor: C.line },
  actionText: { color: C.white, textAlign: "center", fontSize: 8, fontWeight: "900", letterSpacing: 0.3 },
  secondaryText: { color: C.blue },
  pressed: { opacity: 0.78, transform: [{ scale: 0.99 }] },
  checkRow: { flexDirection: "row", alignItems: "center", gap: 9 },
  checkMark: { color: C.teal, backgroundColor: "#DDF3EE", paddingHorizontal: 6, paddingVertical: 4, borderRadius: 5, overflow: "hidden", fontSize: 8, fontWeight: "900" },
  notice: { color: C.amber, backgroundColor: "#FFF5DF", borderRadius: 9, padding: 9, fontSize: 8, lineHeight: 12 },
  repo: { color: C.ink, fontSize: 12, fontWeight: "800" },
  footer: { color: C.muted, fontSize: 8, lineHeight: 12, textAlign: "center", paddingHorizontal: 9 },
});
