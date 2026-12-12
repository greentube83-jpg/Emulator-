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
    "testKind": "install-launch-smoke-only",
    "scope": "install, launch, process, foreground activity, UI hierarchy, screenshot, crash/ANR scan, and startup error-surface detection",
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
    },
    "artifacts": {
        "apkSha256": (read("apk.sha256") or "").split()[0] or None,
        "installLogSha256": digest("install.txt"),
        "activityDumpSha256": digest("activities.txt"),
        "uiHierarchySha256": digest("window.xml"),
        "screenshotSha256": digest("startup.png"),
        "logcatSha256": digest("logcat.txt"),
    },
    "limitations": [
        "This is an emulator startup smoke test, not comprehensive functional QA.",
        "It does not establish physical Galaxy S24 compatibility or performance.",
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
  local status="PARTIAL"
  case "$phase" in
    bootstrap|emulator-metadata|apk-checksum|install) status="BLOCKED" ;;
  esac
  write_report "$status" "$exit_code" "FAILED"
  printf 'Smoke test failed during phase %s: %s\n' "$phase" "$failure_reason" > "$RESULTS_DIR/result.txt"
  exit "$exit_code"
}
trap on_error ERR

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
adb shell uiautomator dump /sdcard/app-window.xml >/dev/null
adb pull /sdcard/app-window.xml "$RESULTS_DIR/window.xml" >/dev/null
test -s "$RESULTS_DIR/window.xml"
grep -q "<hierarchy" "$RESULTS_DIR/window.xml"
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

phase="crash-anr-scan"
adb logcat -d -v threadtime > "$RESULTS_DIR/logcat.txt"
if grep -E "FATAL EXCEPTION|ANR in |Fatal signal" "$RESULTS_DIR/logcat.txt"; then
  failure_reason="Crash or ANR pattern found in captured logcat"
  echo "Crash or ANR pattern found in captured logcat" >&2
  false
fi
crash_scan_ok=true

phase="application-content-check"
if grep -Eiq "Unable to load script|Make sure you.re running Metro|The development server returned response error|rn_redbox_|ReactNativeJS.*(Error|TypeError|ReferenceError)" "$RESULTS_DIR/window.xml" "$RESULTS_DIR/logcat.txt"; then
  failure_reason="Fatal application startup error or React Native redbox detected in captured UI hierarchy or logcat"
  echo "$failure_reason" >&2
  false
fi
startup_surface_ok=true

phase="complete"
write_report "REAL + VERIFIED" "0" "PASSED"
echo "Install/launch smoke test passed on Android Emulator. This is emulator-only startup evidence, not functional QA or physical-device verification." | tee "$RESULTS_DIR/result.txt"
