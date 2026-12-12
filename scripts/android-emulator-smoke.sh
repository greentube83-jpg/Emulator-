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
        "benchmarkCompleteUiSha256": digest("benchmark-complete.xml"),
        "benchmarkCompleteScreenshotSha256": digest("benchmark-complete.png"),
        "benchmarkRestartUiSha256": digest("benchmark-restart.xml"),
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
  local output="$1"
  adb shell uiautomator dump /sdcard/framecheck-current-window.xml >/dev/null
  adb pull /sdcard/framecheck-current-window.xml "$RESULTS_DIR/$output" >/dev/null
  test -s "$RESULTS_DIR/$output"
  grep -q "<hierarchy" "$RESULTS_DIR/$output"
}

tap_ui_node() {
  local hierarchy="$1"
  local needle="$2"
  local coordinates
  coordinates="$(python3 - "$RESULTS_DIR/$hierarchy" "$needle" <<'PY'
import re
import sys
import xml.etree.ElementTree as ET

path, needle = sys.argv[1:]
root = ET.parse(path).getroot()
for node in root.iter("node"):
    attrs = node.attrib
    if needle not in attrs.get("text", "") and needle not in attrs.get("content-desc", ""):
        continue
    match = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", attrs.get("bounds", ""))
    if not match:
        continue
    left, top, right, bottom = map(int, match.groups())
    if right <= left or bottom <= top:
        continue
    print(f"{(left + right) // 2},{(top + bottom) // 2}")
    break
else:
    raise SystemExit(f"UI node containing {needle!r} not found in {path}")
PY
)"
  local x="${coordinates%,*}"
  local y="${coordinates#*,}"
  adb shell input tap "$x" "$y"
}

assert_completed_benchmark() {
  local hierarchy="$1"
  python3 - "$RESULTS_DIR/$hierarchy" <<'PY'
import re
import sys
import xml.etree.ElementTree as ET

root = ET.parse(sys.argv[1]).getroot()
texts = [node.attrib.get("text", "") for node in root.iter("node")]
joined = "\n".join(texts)
required = [
    "RUN COMPLETE",
    "SAVED LOCALLY",
    "GPU / render load",
    "Animation smoothness",
    "3D avatar scene",
]
missing = [label for label in required if label not in joined]
if missing:
    raise SystemExit(f"Benchmark UI is missing expected completed-report labels: {missing}")
counts = [int(value.replace(",", "")) for value in re.findall(r"([0-9][0-9,]*) frame intervals\s*·\s*5s", joined)]
if len(counts) != 3 or any(value <= 0 for value in counts):
    raise SystemExit(f"Expected three measured 5-second stages with samples; got {counts}")
print(f"Completed benchmark verified with frame counts: {counts}")
PY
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
tap_ui_node "window.xml" "Sample Test"
sleep 2
dump_hierarchy "benchmark-ready.xml"

# React Navigation's bottom-tab accessibility node can expose a clickable
# parent while the child label remains the only visible text node. Retry the
# tab at its icon and label centers if the first accessibility-bounds tap did
# not actually change routes.
if ! grep -q "START FULL SUITE" "$RESULTS_DIR/benchmark-ready.xml"; then
  python3 - "$RESULTS_DIR/window.xml" <<'PY'
import re
import sys
import xml.etree.ElementTree as ET

root = ET.parse(sys.argv[1]).getroot()
for node in root.iter("node"):
    attrs = node.attrib
    if "Sample Test" not in attrs.get("text", "") and "Sample Test" not in attrs.get("content-desc", ""):
        continue
    bounds = re.fullmatch(r"\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]", attrs.get("bounds", ""))
    if not bounds:
        continue
    left, top, right, bottom = map(int, bounds.groups())
    # Tap near the upper icon area and then the visible label area. Both
    # coordinates remain inside the tab's actual accessibility bounds.
    x = (left + right) // 2
    for y in (top + (bottom - top) * 2 // 5, top + (bottom - top) * 4 // 5):
        print(f"{x},{y}")
    break
else:
    raise SystemExit("Sample Test tab accessibility node disappeared")
PY
  while IFS=, read -r x y; do
    adb shell input tap "$x" "$y"
    sleep 1
    dump_hierarchy "benchmark-ready.xml"
    grep -q "START FULL SUITE" "$RESULTS_DIR/benchmark-ready.xml" && break
  done < <(python3 - "$RESULTS_DIR/window.xml" <<'PY'
import re
import sys
import xml.etree.ElementTree as ET

root = ET.parse(sys.argv[1]).getroot()
for node in root.iter("node"):
    attrs = node.attrib
    if "Sample Test" not in attrs.get("text", "") and "Sample Test" not in attrs.get("content-desc", ""):
        continue
    match = re.fullmatch(r"\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]", attrs.get("bounds", ""))
    if match:
        left, top, right, bottom = map(int, match.groups())
        x = (left + right) // 2
        print(f"{x},{top + (bottom - top) * 2 // 5}")
        print(f"{x},{top + (bottom - top) * 4 // 5}")
        break
PY
)
fi

if ! grep -q "START FULL SUITE" "$RESULTS_DIR/benchmark-ready.xml"; then
  failure_reason="Sample Test tab tap did not navigate to the benchmark screen; see benchmark-ready.xml and window.xml"
  python3 - "$RESULTS_DIR/benchmark-ready.xml" > "$RESULTS_DIR/benchmark-navigation-visible-text.txt" <<'PY'
import sys
import xml.etree.ElementTree as ET

root = ET.parse(sys.argv[1]).getroot()
for node in root.iter("node"):
    text = node.attrib.get("text", "").strip()
    desc = node.attrib.get("content-desc", "").strip()
    value = text or desc
    if value:
        print(value)
PY
  echo "$failure_reason" >&2
  false
fi
benchmark_navigation_ok=true

phase="full-benchmark-run"
tap_ui_node "benchmark-ready.xml" "START FULL SUITE"
sleep 20
dump_hierarchy "benchmark-complete.xml"
adb shell screencap -p /sdcard/framecheck-benchmark-complete.png
adb pull /sdcard/framecheck-benchmark-complete.png "$RESULTS_DIR/benchmark-complete.png" >/dev/null
test -s "$RESULTS_DIR/benchmark-complete.png"
assert_completed_benchmark "benchmark-complete.xml"
benchmark_run_ok=true
sleep 2

phase="persisted-report-restart-check"
adb shell am force-stop "$APP_ID"
adb shell monkey -p "$APP_ID" -c android.intent.category.LAUNCHER 1 | tee "$RESULTS_DIR/restart-launch.txt"
sleep 4
dump_hierarchy "post-restart-window.xml"
tap_ui_node "post-restart-window.xml" "Sample Test"
sleep 4
dump_hierarchy "benchmark-restart.xml"
python3 - "$RESULTS_DIR/benchmark-restart.xml" <<'PY'
import re
import sys
import xml.etree.ElementTree as ET

root = ET.parse(sys.argv[1]).getroot()
texts = [node.attrib.get("text", "") for node in root.iter("node")]
joined = "\n".join(texts)
required = ["LAST REPORT", "GPU / render load", "Animation smoothness", "3D avatar scene"]
missing = [label for label in required if label not in joined]
if missing:
    raise SystemExit(f"Persisted benchmark report did not reload after app restart: missing {missing}")
counts = [int(value.replace(",", "")) for value in re.findall(r"([0-9][0-9,]*) frame intervals\s*·\s*5s", joined)]
if len(counts) != 3 or any(value <= 0 for value in counts):
    raise SystemExit(f"Persisted report does not contain three measured stages: {counts}")
print(f"Persisted report reloaded with frame counts: {counts}")
PY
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
