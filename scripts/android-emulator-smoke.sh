#!/usr/bin/env bash
set -Eeuo pipefail

RESULTS_DIR="${RESULTS_DIR:-test-results}"
APK="${APK_PATH:-$GITHUB_WORKSPACE/android/app/build/outputs/apk/debug/app-debug.apk}"
APP_ID="${APP_ID:?APP_ID must be set by the workflow}"
mkdir -p "$RESULTS_DIR"

phase="bootstrap"
install_ok=false
process_ok=false
activity_ok=false
hierarchy_ok=false
screenshot_ok=false
crash_scan_ok=false
startup_surface_ok=false
benchmark_navigation_ok=false
benchmark_run_ok=false
persistence_restart_ok=false
failure_reason=""

write_report() {
  local status="$1"
  local exit_code="$2"
  local test_outcome="$3"
  REPORT_STATUS="$status" \
    REPORT_TEST_OUTCOME="$test_outcome" \
    REPORT_PHASE="$phase" \
    REPORT_EXIT_CODE="$exit_code" \
    REPORT_DIR="$RESULTS_DIR" \
    REPORT_APP_ID="$APP_ID" \
    REPORT_INSTALL_OK="$install_ok" \
    REPORT_PROCESS_OK="$process_ok" \
    REPORT_ACTIVITY_OK="$activity_ok" \
    REPORT_HIERARCHY_OK="$hierarchy_ok" \
    REPORT_SCREENSHOT_OK="$screenshot_ok" \
    REPORT_CRASH_SCAN_OK="$crash_scan_ok" \
    REPORT_STARTUP_SURFACE_OK="$startup_surface_ok" \
    REPORT_BENCHMARK_NAVIGATION_OK="$benchmark_navigation_ok" \
    REPORT_BENCHMARK_RUN_OK="$benchmark_run_ok" \
    REPORT_PERSISTENCE_RESTART_OK="$persistence_restart_ok" \
    REPORT_FAILURE_REASON="$failure_reason" \
    python3 - <<'PY'
import hashlib
import json
import os
from datetime import datetime, timezone
from pathlib import Path

root = Path(os.environ["REPORT_DIR"])
def read(name):
    path = root / name
    try:
        return path.read_text(encoding="utf-8").strip()
    except OSError:
        return None

def digest(name):
    path = root / name
    if not path.is_file():
        return None
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()

def bool_env(name):
    return os.environ.get(name, "false").lower() == "true"

report = {
    "schemaVersion": 1,
    "status": os.environ["REPORT_STATUS"],
    "testOutcome": os.environ["REPORT_TEST_OUTCOME"],
    "testKind": "framecheck-benchmark-navigation-and-restart-smoke",
    "scope": "install, launch, startup-surface check, Sample Test tab navigation, three-stage GPU/motion/3D benchmark, persisted result reload after app restart, crash/ANR scan, screenshots, and UI hierarchies",
    "phase": os.environ["REPORT_PHASE"],
    "exitCode": int(os.environ["REPORT_EXIT_CODE"]),
    "failureReason": os.environ.get("REPORT_FAILURE_REASON") or None,
    "capturedAt": datetime.now(timezone.utc).isoformat(),
    "runId": os.environ.get("GITHUB_RUN_ID"),
    "runAttempt": os.environ.get("GITHUB_RUN_ATTEMPT"),
    "sourceCommit": os.environ.get("GITHUB_SHA"),
    "applicationId": os.environ.get("REPORT_APP_ID"),
    "emulator": {
        "apiLevel": read("api-level.txt"),
        "model": read("device-model.txt"),
        "bootCompleted": read("boot-completed.txt"),
        "screenSize": read("screen-size.txt"),
        "screenDensity": read("screen-density.txt"),
    },
    "checks": {
        "apkInstalled": bool_env("REPORT_INSTALL_OK"),
        "appProcessAliveAfter30Seconds": bool_env("REPORT_PROCESS_OK"),
        "applicationInActivityDump": bool_env("REPORT_ACTIVITY_OK"),
        "uiHierarchyCaptured": bool_env("REPORT_HIERARCHY_OK"),
        "screenshotCaptured": bool_env("REPORT_SCREENSHOT_OK"),
        "noCrashOrAnrPatternInCapturedLogcat": bool_env("REPORT_CRASH_SCAN_OK"),
        "applicationStartupSurfaceValid": bool_env("REPORT_STARTUP_SURFACE_OK"),
        "sampleTestTabNavigation": bool_env("REPORT_BENCHMARK_NAVIGATION_OK"),
        "fullBenchmarkCompletedWithSamples": bool_env("REPORT_BENCHMARK_RUN_OK"),
        "benchmarkReportReloadedAfterRestart": bool_env("REPORT_PERSISTENCE_RESTART_OK"),
    },
    "artifacts": {
        "apkSha256": (read("apk.sha256") or "").split()[0] or None,
        "installLogSha256": digest("install.txt"),
        "activityDumpSha256": digest("activities.txt"),
        "uiHierarchySha256": digest("window.xml"),
        "screenshotSha256": digest("startup.png"),
        "benchmarkReadyUiSha256": digest("benchmark-ready.xml"),
        "navigationAttemptsSha256": digest("navigation-attempts.json"),
        "benchmarkCompleteUiSha256": digest("benchmark-complete.xml"),
        "benchmarkStagesUiSha256": digest("benchmark-stages.xml"),
        "benchmarkErrorSha256": digest("benchmark-error.txt"),
        "benchmarkCompleteScreenshotSha256": digest("benchmark-complete.png"),
        "benchmarkRestartUiSha256": digest("benchmark-restart.xml"),
        "benchmarkRestartStatusUiSha256": digest("benchmark-restart-status.xml"),
        "benchmarkRestartStagesUiSha256": digest("benchmark-restart-stages.xml"),
        "restartNavigationAttemptsSha256": digest("navigation-restart-attempts.json"),
        "benchmarkRestartScreenshotSha256": digest("benchmark-restart.png"),
        "logcatSha256": digest("logcat.txt"),
    },
    "limitations": [
        "This is a FrameCheck sample-app workflow, not a generic functional test adapter for arbitrary Android projects.",
        "Emulator measurements do not establish physical Galaxy S24 compatibility, rendering, thermals, or performance.",
    ],
}
(root / "report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
PY
}

on_error() {
  local exit_code="$?"
  trap - ERR
  if [[ -z "$failure_reason" ]]; then
    failure_reason="Command failed during phase '$phase' (exit code $exit_code)"
  fi
  if command -v adb >/dev/null 2>&1 && adb get-state >/dev/null 2>&1; then
    adb logcat -d -v threadtime > "$RESULTS_DIR/logcat.txt" 2>/dev/null || true
  fi
  local status="PARTIAL"
  case "$phase" in
    bootstrap|emulator-metadata|apk-checksum|install) status="BLOCKED" ;;
  esac
  write_report "$status" "$exit_code" "FAILED"
  printf 'Emulator test failed during phase %s: %s\n' "$phase" "$failure_reason" > "$RESULTS_DIR/result.txt"
  exit "$exit_code"
}
trap on_error ERR

dump_hierarchy() {
  local output="$1" attempt
  for attempt in 1 2 3; do
    rm -f "$RESULTS_DIR/$output"
    if adb shell rm -f /sdcard/framecheck-current-window.xml >/dev/null 2>&1 &&
       adb shell uiautomator dump /sdcard/framecheck-current-window.xml >/dev/null 2>&1 &&
       adb pull /sdcard/framecheck-current-window.xml "$RESULTS_DIR/$output" >/dev/null 2>&1 &&
       test -s "$RESULTS_DIR/$output" && grep -q "<hierarchy" "$RESULTS_DIR/$output"; then
      return 0
    fi
    sleep 1
  done
  echo "UIAutomator could not capture a fresh hierarchy for $output" >&2
  return 1
}

tap_ui_node() {
  local hierarchy="$1"
  local needle="$2"
  local test_id="${3:-}"
  local coordinates
  if ! coordinates="$(python3 - "$RESULTS_DIR/$hierarchy" "$needle" "$test_id" <<'PY'
import re
import sys
import xml.etree.ElementTree as ET

path, needle, test_id = sys.argv[1:]
root = ET.parse(path).getroot()
parents = {child: parent for parent in root.iter() for child in parent}
needle = needle.casefold()
nodes = list(root.iter("node"))
if test_id:
    exact = [node for node in nodes if node.attrib.get("resource-id", "") == test_id or node.attrib.get("resource-id", "").endswith((":" + test_id, "/" + test_id))]
else:
    exact = []
for node in exact + [node for node in nodes if any(needle in node.attrib.get(key, "").casefold() for key in ("text", "content-desc"))]:
    current = node
    while current is not None and current.attrib.get("clickable") != "true":
        current = parents.get(current)
    target = current if current is not None else node
    match = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", target.attrib.get("bounds", ""))
    if not match:
        continue
    left, top, right, bottom = map(int, match.groups())
    if right <= left or bottom <= top:
        continue
    x, y = (left + right) // 2, (top + bottom) // 2
    if test_id == "benchmark-run-button":
        root_node = root.find(".//node")
        root_bounds = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", root_node.attrib.get("bounds", "") if root_node is not None else "")
        if root_bounds and y >= int(root_bounds.group(4)):
            continue
        obscured = False
        for candidate in nodes:
            if candidate.attrib.get("resource-id", "").endswith("tab-sample-test"):
                tab_bounds = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", candidate.attrib.get("bounds", ""))
                if tab_bounds and y >= int(tab_bounds.group(2)):
                    obscured = True
                    break
        if obscured:
            continue
    print(f"{x},{y}")
    break
else:
    raise SystemExit(f"UI node containing {needle!r} not found in {path}")
PY
)"; then
    return 1
  fi
  local x="${coordinates%,*}"
  local y="${coordinates#*,}"
  adb shell input tap "$x" "$y"
}

scroll_down() {
  local coordinates
  coordinates="$(python3 - "$RESULTS_DIR/screen-size.txt" <<'PY'
import re, sys
from pathlib import Path
text = Path(sys.argv[1]).read_text(encoding="utf-8")
match = re.findall(r"(\d+)x(\d+)", text)
if not match:
    raise SystemExit("Could not determine emulator screen size")
width, height = map(int, match[-1])
print(f"{width // 2} {height * 7 // 10} {width // 2} {height * 3 // 10} 350")
PY
)"
  adb shell input swipe $coordinates
}

wait_for_benchmark() {
  local attempt
  for attempt in {1..35}; do
    if dump_hierarchy "benchmark-complete.xml"; then
      if python3 - "$RESULTS_DIR/benchmark-complete.xml" "$RESULTS_DIR/benchmark-error.txt" <<'PY'
import sys
from pathlib import Path
import xml.etree.ElementTree as ET
root = ET.parse(sys.argv[1]).getroot()
values = list(dict.fromkeys(node.attrib.get(key, "") for node in root.iter("node") for key in ("text", "content-desc") if node.attrib.get(key, "")))
texts = "\n".join(values).casefold()
if "run failed" in texts or "save failed" in texts:
    detail = " | ".join(value for value in values if any(word in value.casefold() for word in ("failed", "error", "shader", "opengl", "webgl", "frame", "saved", "uniform")))[:1000]
    Path(sys.argv[2]).write_text(detail + "\n", encoding="utf-8")
    print("Benchmark failed: " + detail, file=sys.stderr)
    raise SystemExit(2)
raise SystemExit(0 if "run complete" in texts and "saved locally" in texts else 1)
PY
      then
        return 0
      else
        local status=$?
        if [[ "$status" == 2 ]]; then return 2; fi
      fi
    fi
    sleep 1
  done
  echo "Benchmark did not report completion and a saved report within 35 seconds" >&2
  return 1
}

capture_report_status() {
  local output="$1" marker="$2" test_id="${3:-}" attempt
  # The persisted report reload is asynchronous after a restart, and the
  # status card node itself renders immediately with "AWAITING RUN". Wait for
  # the marker text itself; a bare test-id match proves only that the card
  # exists, not that the saved report reloaded, so it never satisfies the
  # wait when a text marker is required.
  for attempt in {1..15}; do
    if dump_hierarchy "$output" && python3 - "$RESULTS_DIR/$output" "$marker" "$test_id" <<'PY'
import sys
import xml.etree.ElementTree as ET
root = ET.parse(sys.argv[1]).getroot()
texts = "\n".join(node.attrib.get(key, "") for node in root.iter("node") for key in ("text", "content-desc")).casefold()
ids = {node.attrib.get("resource-id", "").split("/")[-1] for node in root.iter("node")}
marker = sys.argv[2].casefold()
test_id = sys.argv[3]
if marker:
    raise SystemExit(0 if marker in texts else 1)
raise SystemExit(0 if test_id and test_id in ids else 1)
PY
    then
      return 0
    fi
    scroll_down
    sleep 2
  done
  return 1
}

capture_stage_rows() {
  local output="$1" attempt
  # Measured stage cards carry the benchmark-stage-* test ids and frame-count
  # rows. The idle dashboard repeats the stage titles as informational copy,
  # so title text alone proves nothing about measured results; require the
  # test ids of the measured cards themselves.
  for attempt in {1..15}; do
    if dump_hierarchy "$output" && python3 - "$RESULTS_DIR/$output" <<'PY'
import sys
import xml.etree.ElementTree as ET
root = ET.parse(sys.argv[1]).getroot()
ids = {node.attrib.get("resource-id", "").split("/")[-1] for node in root.iter("node")}
required_ids = {"benchmark-stage-gpu", "benchmark-stage-motion", "benchmark-stage-avatar3d"}
raise SystemExit(0 if required_ids <= ids else 1)
PY
    then
      return 0
    fi
    scroll_down
    sleep 2
  done
  return 1
}

diagnose_restart_failure() {
  # Diagnosis is terminal: stop the app so the AsyncStorage DB files are
  # quiescent before copying them, then inspect them from the runner.
  adb shell am force-stop "$APP_ID" >/dev/null 2>&1 || true
  {
    echo "=== restart diagnosis ($(date -u +%Y-%m-%dT%H:%M:%SZ)) ==="
    echo "--- process state after force-stop (empty means it was killed) ---"
    adb shell "ps -o PID,STIME,NAME -p \$(pidof $APP_ID)" 2>&1 || true
    echo "--- AsyncStorage DB copied via run-as (debug build) ---"
    adb shell "run-as $APP_ID cat databases/RKStorage" > "$RESULTS_DIR/rkstorage.db" 2>/dev/null || true
    adb shell "run-as $APP_ID cat databases/RKStorage-wal" > "$RESULTS_DIR/rkstorage.db-wal" 2>/dev/null || true
    adb shell "run-as $APP_ID cat databases/RKStorage-shm" > "$RESULTS_DIR/rkstorage.db-shm" 2>/dev/null || true
    ls -la "$RESULTS_DIR"/rkstorage.db* 2>/dev/null || true
    python3 - "$RESULTS_DIR" <<'PY'
import pathlib
import sqlite3
import sys

base = pathlib.Path(sys.argv[1])
db = base / "rkstorage.db"
if not db.is_file() or db.stat().st_size == 0:
    print("AsyncStorage DB was not retrievable via run-as (non-debuggable build or paths changed)")
    raise SystemExit(0)
try:
    conn = sqlite3.connect(str(db))
    keys = conn.execute("SELECT key, length(value) FROM catalystLocalStorage ORDER BY key").fetchall()
    print("AsyncStorage keys:", keys)
    row = conn.execute("SELECT value FROM catalystLocalStorage WHERE key='framecheck:last-report:v1'").fetchone()
    if row:
        print("persisted report PRESENT, head:", str(row[0])[:400])
    else:
        print("persisted report key ABSENT (framecheck:last-report:v1)")
except sqlite3.Error as error:
    print("sqlite inspection error:", error)
PY
    echo "--- captured UI state ---"
    python3 - "$RESULTS_DIR/benchmark-restart-status.xml" "$RESULTS_DIR/benchmark-restart.xml" "$RESULTS_DIR/benchmark-restart-stages.xml" <<'PY'
import sys
import xml.etree.ElementTree as ET

STATUSES = {"LAST REPORT", "AWAITING RUN", "SAVING…", "SAVED LOCALLY", "SAVE FAILED", "RUN COMPLETE", "CAPTURING", "RUN FAILED", "READY TO MEASURE"}
for path in sys.argv[1:]:
    try:
        root = ET.parse(path).getroot()
    except (OSError, ET.ParseError):
        print(f"{path.split('/')[-1]}: unreadable")
        continue
    values = [v for n in root.iter("node") for k in ("text", "content-desc") if (v := n.attrib.get(k, ""))]
    ids = sorted(i for i in (n.attrib.get("resource-id", "").split("/")[-1] for n in root.iter("node")) if i.startswith("benchmark-"))
    print(f"{path.split('/')[-1]}: status labels: {sorted(set(values) & STATUSES)}")
    print(f"{path.split('/')[-1]}: benchmark-* ids: {ids}")
    print(f"{path.split('/')[-1]}: first 40 texts: {' | '.join(values[:40])}")
PY
    echo "--- logcat tail (app + storage relevant) ---"
    adb logcat -d -v threadtime 2>/dev/null | grep -E "ReactNativeJS|AndroidRuntime|AsyncStorage|RKStorage|SQLite|FATAL EXCEPTION|Fatal signal" | tail -60 || true
  } 2>&1 | tee "$RESULTS_DIR/restart-diagnosis.txt" >&2
}

assert_completed_benchmark() {
  python3 scripts/benchmark_evidence.py --status complete "$@"
}

phase="emulator-metadata"
adb get-state > "$RESULTS_DIR/adb-state.txt"
adb shell getprop sys.boot_completed > "$RESULTS_DIR/boot-completed.txt"
adb shell getprop ro.build.version.sdk > "$RESULTS_DIR/api-level.txt"
adb shell getprop ro.product.model > "$RESULTS_DIR/device-model.txt"
adb shell wm size > "$RESULTS_DIR/screen-size.txt"
adb shell wm density > "$RESULTS_DIR/screen-density.txt"
if [[ "$(cat "$RESULTS_DIR/boot-completed.txt")" != "1" ]]; then
  failure_reason="Android emulator sys.boot_completed was not 1"
  echo "Emulator boot_completed was not 1" >&2
  false
fi

phase="apk-checksum"
sha256sum "$APK" | tee "$RESULTS_DIR/apk.sha256" >/dev/null

phase="install"
adb install -r "$APK" 2>&1 | tee "$RESULTS_DIR/install.txt"
install_ok=true
adb logcat -c

phase="launch"
adb shell monkey -p "$APP_ID" -c android.intent.category.LAUNCHER 1 | tee "$RESULTS_DIR/launch.txt"
sleep 30

phase="process-check"
adb shell pidof "$APP_ID" | tee "$RESULTS_DIR/app-pid.txt"
process_ok=true

phase="activity-dump"
adb shell dumpsys activity activities > "$RESULTS_DIR/activities.txt"
grep -q "$APP_ID" "$RESULTS_DIR/activities.txt"
activity_ok=true

phase="ui-hierarchy"
dump_hierarchy "window.xml"
hierarchy_ok=true

phase="screenshot"
adb shell screencap -p /sdcard/app-startup.png
adb pull /sdcard/app-startup.png "$RESULTS_DIR/startup.png" >/dev/null
test -s "$RESULTS_DIR/startup.png"
python3 - "$RESULTS_DIR/startup.png" <<'PY'
import pathlib
import sys

if pathlib.Path(sys.argv[1]).read_bytes()[:8] != b"\x89PNG\r\n\x1a\n":
    raise SystemExit("Captured screenshot is not a valid PNG file")
PY
screenshot_ok=true

phase="application-content-check"
if grep -Eiq "Unable to load script|Make sure you.re running Metro|The development server returned response error|rn_redbox_|ReactNativeJS.*(Error|TypeError|ReferenceError)" "$RESULTS_DIR/window.xml"; then
  failure_reason="Fatal application startup error or React Native redbox detected in captured UI hierarchy"
  echo "$failure_reason" >&2
  false
fi
startup_surface_ok=true

phase="sample-tab-navigation"
if ! python3 scripts/ui_navigate.py --results-dir "$RESULTS_DIR" --label "Sample Test" --test-id "tab-sample-test" --ready "ON-DEVICE GRAPHICS TEST" --ready-test-id "benchmark-screen-title" --appear-timeout 120 --ready-timeout 30; then
  failure_reason="Sample Test tab did not reach the benchmark screen; see navigation-attempts.json"
  if [[ -s "$RESULTS_DIR/navigation-attempts.json" ]]; then
    failure_reason="$failure_reason: $(python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(d.get("reason", "")); print(json.dumps(d.get("attempts", []), separators=(",", ":")))' "$RESULTS_DIR/navigation-attempts.json")"
  fi
  false
fi
benchmark_navigation_ok=true

phase="full-benchmark-run"
button_tapped=false
for attempt in 1 2 3 4; do
  if tap_ui_node "benchmark-ready.xml" "START FULL SUITE" "benchmark-run-button"; then
    button_tapped=true
    break
  fi
  if ! scroll_down; then
    failure_reason="Could not scroll to the START FULL SUITE button"
    false
  fi
  sleep 1
  if ! dump_hierarchy "benchmark-ready.xml"; then
    failure_reason="Could not refresh the hierarchy while looking for START FULL SUITE"
    false
  fi
done
if [[ "$button_tapped" != true ]]; then
  failure_reason="START FULL SUITE button was not reachable; see benchmark-ready.xml"
  false
fi
if wait_for_benchmark; then
  :
else
  status=$?
  if [[ "$status" == 2 ]]; then
    failure_reason="Benchmark reported RUN FAILED or SAVE FAILED; see benchmark-complete.xml and logcat.txt"
    if [[ -s "$RESULTS_DIR/benchmark-error.txt" ]]; then
      failure_reason="$failure_reason: $(cat "$RESULTS_DIR/benchmark-error.txt")"
    fi
  else
    failure_reason="Benchmark did not report completion and a saved report; see benchmark-complete.xml and logcat.txt"
  fi
  false
fi
if ! capture_stage_rows "benchmark-stages.xml"; then
  failure_reason="Completed benchmark did not expose all three stage rows; see benchmark-stages.xml"
  false
fi
if ! adb shell screencap -p /sdcard/framecheck-benchmark-complete.png; then
  failure_reason="Could not capture the completed benchmark screenshot"
  false
fi
if ! adb pull /sdcard/framecheck-benchmark-complete.png "$RESULTS_DIR/benchmark-complete.png" >/dev/null || [[ ! -s "$RESULTS_DIR/benchmark-complete.png" ]]; then
  failure_reason="Could not pull the completed benchmark screenshot"
  false
fi
if ! assertion_detail="$(assert_completed_benchmark "$RESULTS_DIR/benchmark-complete.xml" "$RESULTS_DIR/benchmark-stages.xml" 2>&1)"; then
  failure_reason="Completed benchmark assertion failed: $assertion_detail"
  echo "$failure_reason" >&2
  false
fi
printf '%s\n' "$assertion_detail"
benchmark_run_ok=true
sleep 2

phase="persisted-report-restart-check"
adb shell am force-stop "$APP_ID"
force_stop_verified=false
for attempt in {1..10}; do
  if [[ -z "$(adb shell pidof "$APP_ID" 2>/dev/null | tr -d '[:space:]')" ]]; then
    force_stop_verified=true
    break
  fi
  sleep 1
done
printf '%s\n' "$force_stop_verified" > "$RESULTS_DIR/restart-force-stop-verified.txt"
if [[ "$force_stop_verified" != true ]]; then
  diagnose_restart_failure
  failure_reason="am force-stop did not terminate the app process; the restart check cannot verify persistence"
  false
fi
adb shell monkey -p "$APP_ID" -c android.intent.category.LAUNCHER 1 | tee "$RESULTS_DIR/restart-launch.txt"
sleep 4
adb shell pidof "$APP_ID" | tee "$RESULTS_DIR/restart-pid.txt" >/dev/null
grep -q '[0-9]' "$RESULTS_DIR/restart-pid.txt"
dump_hierarchy "post-restart-window.xml"
if ! python3 scripts/ui_navigate.py --results-dir "$RESULTS_DIR" --label "Sample Test" --test-id "tab-sample-test" --ready "ON-DEVICE GRAPHICS TEST" --ready-test-id "benchmark-screen-title" --output "benchmark-restart.xml" --attempts-file "navigation-restart-attempts.json" --appear-timeout 120 --ready-timeout 30; then
  diagnose_restart_failure
  failure_reason="Sample Test tab did not reopen after restart; see navigation-restart-attempts.json"
  false
fi
if ! capture_report_status "benchmark-restart-status.xml" "LAST REPORT" "benchmark-report-status"; then
  diagnose_restart_failure
  failure_reason="Persisted benchmark did not display LAST REPORT after restart; see benchmark-restart-status.xml and restart-diagnosis.txt"
  false
fi
if ! capture_stage_rows "benchmark-restart-stages.xml"; then
  diagnose_restart_failure
  failure_reason="Persisted benchmark did not expose all three measured stage rows after restart; see benchmark-restart-stages.xml and restart-diagnosis.txt"
  false
fi
if ! assertion_detail="$(python3 scripts/benchmark_evidence.py --status restart "$RESULTS_DIR/benchmark-restart.xml" "$RESULTS_DIR/benchmark-restart-status.xml" "$RESULTS_DIR/benchmark-restart-stages.xml" 2>&1)"; then
  failure_reason="Persisted benchmark assertion failed: $assertion_detail"
  echo "$failure_reason" >&2
  false
fi
printf '%s\n' "$assertion_detail"
adb shell screencap -p /sdcard/framecheck-benchmark-restart.png
adb pull /sdcard/framecheck-benchmark-restart.png "$RESULTS_DIR/benchmark-restart.png" >/dev/null
test -s "$RESULTS_DIR/benchmark-restart.png"
persistence_restart_ok=true

phase="crash-anr-scan"
adb logcat -d -v threadtime > "$RESULTS_DIR/logcat.txt"
if grep -E "FATAL EXCEPTION|ANR in |Fatal signal" "$RESULTS_DIR/logcat.txt"; then
  failure_reason="Crash or ANR pattern found in captured logcat"
  echo "$failure_reason" >&2
  false
fi
if grep -Eiq "Unable to load script|Make sure you.re running Metro|The development server returned response error|rn_redbox_|ReactNativeJS.*(Error|TypeError|ReferenceError)" "$RESULTS_DIR/logcat.txt"; then
  failure_reason="Fatal application startup error or React Native redbox detected in captured logcat"
  echo "$failure_reason" >&2
  false
fi
crash_scan_ok=true

phase="complete"
write_report "REAL + VERIFIED" "0" "PASSED"
echo "FrameCheck Sample Test navigation, three-stage graphics benchmark, and saved-report restart check passed on Android Emulator. This is sample-app functional smoke evidence, not generic Android QA or physical Galaxy S24 verification." | tee "$RESULTS_DIR/result.txt"
