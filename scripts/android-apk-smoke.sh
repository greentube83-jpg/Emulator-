#!/usr/bin/env bash
set -Eeuo pipefail

RESULTS_DIR="${RESULTS_DIR:-external-emulator-results}"
APK_PATH="${APK_PATH:-}"
mkdir -p "$RESULTS_DIR"
phase="bootstrap"
status="BLOCKED"
reason=""
package_name=""
activity_name=""

write_report() {
  local outcome="$1"
  local exit_code="$2"
  REPORT_DIR="$RESULTS_DIR" \
  REPORT_STATUS="$status" \
  REPORT_OUTCOME="$outcome" \
  REPORT_EXIT_CODE="$exit_code" \
  REPORT_PHASE="$phase" \
  REPORT_REASON="$reason" \
  REPORT_PACKAGE="$package_name" \
  REPORT_ACTIVITY="$activity_name" \
  REPORT_ACTIVITY_OBSERVED="${REPORT_ACTIVITY_OBSERVED:-false}" \
  python3 - <<'PY'
import hashlib
import json
import os
from datetime import datetime, timezone
from pathlib import Path

root = Path(os.environ["REPORT_DIR"])
def digest(name):
    path = root / name
    if not path.is_file():
        return None
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()

def exists(name):
    return (root / name).is_file() and (root / name).stat().st_size > 0

report = {
    "schemaVersion": 1,
    "status": os.environ["REPORT_STATUS"],
    "testOutcome": os.environ["REPORT_OUTCOME"],
    "testKind": "generic-android-apk-install-launch-smoke",
    "scope": "APK discovery, emulator install, launcher discovery, launch, process/activity inspection, UI hierarchy, screenshot, logcat crash/ANR scan, and artifact checksums",
    "phase": os.environ["REPORT_PHASE"],
    "exitCode": int(os.environ["REPORT_EXIT_CODE"]),
    "failureReason": os.environ.get("REPORT_REASON") or None,
    "capturedAt": datetime.now(timezone.utc).isoformat(),
    "runId": os.environ.get("GITHUB_RUN_ID"),
    "sourceCommit": os.environ.get("GITHUB_SHA"),
    "packageName": os.environ.get("REPORT_PACKAGE") or None,
    "launcherActivity": os.environ.get("REPORT_ACTIVITY") or None,
    "emulator": {
        "apiLevel": (root / "api-level.txt").read_text().strip() if exists("api-level.txt") else None,
        "model": (root / "device-model.txt").read_text().strip() if exists("device-model.txt") else None,
        "bootCompleted": (root / "boot-completed.txt").read_text().strip() if exists("boot-completed.txt") else None,
    },
    "checks": {
        "apkDiscovered": bool(os.environ.get("REPORT_APK_DISCOVERED") == "true"),
        "apkInstalled": bool(os.environ.get("REPORT_APK_INSTALLED") == "true"),
        "processAliveAfter15Seconds": bool(os.environ.get("REPORT_PROCESS_ALIVE") == "true"),
        "activityObserved": bool(os.environ.get("REPORT_ACTIVITY_OBSERVED") == "true"),
        "uiHierarchyCaptured": exists("window.xml"),
        "screenshotCaptured": exists("screenshot.png"),
        "noCrashOrAnrPatternInCapturedLogcat": bool(os.environ.get("REPORT_LOGCAT_OK") == "true"),
    },
    "artifacts": {
        "apkSha256": (root / "apk.sha256").read_text().split()[0] if exists("apk.sha256") else None,
        "installLogSha256": digest("install.txt"),
        "launchLogSha256": digest("launch.txt"),
        "activityDumpSha256": digest("activities.txt"),
        "uiHierarchySha256": digest("window.xml"),
        "screenshotSha256": digest("screenshot.png"),
        "logcatSha256": digest("logcat.txt"),
    },
    "limitations": [
        "This is a generic install/launch smoke and does not claim application-specific functional QA.",
        "No physical-device compatibility is established by an emulator run.",
    ],
}
(root / "report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
(root / "result.txt").write_text(f"{report['status']}: {report['testOutcome']}\n", encoding="utf-8")
PY
}

on_error() {
  local code="$?"
  trap - ERR
  [[ -n "$reason" ]] || reason="Command failed during phase '$phase' (exit code $code)"
  if command -v adb >/dev/null 2>&1 && adb get-state >/dev/null 2>&1; then
    adb logcat -d -v threadtime > "$RESULTS_DIR/logcat.txt" 2>/dev/null || true
  fi
  status="BLOCKED"
  [[ "$phase" == "launch" || "$phase" == "process" || "$phase" == "evidence" ]] && status="PARTIAL"
  write_report FAILED "$code"
  exit "$code"
}
trap on_error ERR

phase="apk-discovery"
if [[ -z "$APK_PATH" ]]; then
  APK_PATH="$(find project -type f -name '*.apk' -path '*/build/outputs/*' -not -path '*/.gradle/*' | sort | head -n 1)"
fi
[[ -n "$APK_PATH" && -f "$APK_PATH" ]] || { reason="No APK was produced by the requested Gradle tasks"; false; }
echo "$(sha256sum "$APK_PATH")" > "$RESULTS_DIR/apk.sha256"
export REPORT_APK_DISCOVERED=true

phase="emulator-metadata"
adb get-state > "$RESULTS_DIR/adb-state.txt"
adb shell getprop sys.boot_completed > "$RESULTS_DIR/boot-completed.txt"
adb shell getprop ro.build.version.sdk > "$RESULTS_DIR/api-level.txt"
adb shell getprop ro.product.model > "$RESULTS_DIR/device-model.txt"
[[ "$(cat "$RESULTS_DIR/boot-completed.txt")" == "1" ]] || { reason="Android emulator did not report sys.boot_completed=1"; false; }

phase="package-discovery"
if command -v aapt >/dev/null 2>&1; then
  badging="$(aapt dump badging "$APK_PATH")"
else
  badging="$(apkanalyzer manifest print "$APK_PATH")"
fi
package_name="$(printf '%s\n' "$badging" | sed -n "s/^package: name='\([^']*\)'.*/\1/p" | head -n 1)"
activity_name="$(printf '%s\n' "$badging" | sed -n "s/^launchable-activity: name='\([^']*\)'.*/\1/p" | head -n 1)"
[[ -n "$package_name" && -n "$activity_name" ]] || { reason="Could not discover an installable package and launcher activity from APK metadata"; false; }
if [[ ! "$package_name" =~ ^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$ ]]; then
  reason="APK package metadata contains characters outside the safe Android identifier format"
  false
fi
if [[ ! "$activity_name" =~ ^\.?[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$ ]]; then
  reason="APK launcher metadata contains characters outside the safe Android component format"
  false
fi

phase="install"
adb install -r "$APK_PATH" 2>&1 | tee "$RESULTS_DIR/install.txt"
export REPORT_APK_INSTALLED=true

phase="launch"
adb shell am start -W -n "$package_name/$activity_name" 2>&1 | tee "$RESULTS_DIR/launch.txt"
sleep 15

phase="process"
adb shell pidof "$package_name" | tee "$RESULTS_DIR/app-pid.txt"
export REPORT_PROCESS_ALIVE=true
adb shell dumpsys activity activities > "$RESULTS_DIR/activities.txt"
grep -q "$package_name" "$RESULTS_DIR/activities.txt"
export REPORT_ACTIVITY_OBSERVED=true

phase="evidence"
adb shell uiautomator dump /sdcard/external-window.xml >/dev/null
adb pull /sdcard/external-window.xml "$RESULTS_DIR/window.xml" >/dev/null
adb shell screencap -p /sdcard/external-screenshot.png
adb pull /sdcard/external-screenshot.png "$RESULTS_DIR/screenshot.png" >/dev/null
adb logcat -d -v threadtime > "$RESULTS_DIR/logcat.txt"
if grep -Eiq 'FATAL EXCEPTION|ANR in|am_anr|Process .* has died' "$RESULTS_DIR/logcat.txt"; then
  reason="Captured logcat contains a crash or ANR pattern"
  export REPORT_LOGCAT_OK=false
  status="PARTIAL"
  write_report FAILED 1
  exit 1
fi
export REPORT_LOGCAT_OK=true
status="REAL + VERIFIED"
write_report PASSED 0
printf 'Generic APK install/launch smoke completed for %s/%s\n' "$package_name" "$activity_name"
