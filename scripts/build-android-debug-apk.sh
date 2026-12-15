#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MIN_FREE_BYTES=$((10 * 1024 * 1024 * 1024))

usage() {
  cat <<'EOF'
Usage: pnpm android:apk [--check-only]

Build an installable Expo Android debug APK locally. Requires Node.js 22,
pnpm, Python 3, JDK 17, Android SDK, installed project dependencies, network
access for Gradle/dependency downloads, and at least 10 GiB free in the project
filesystem. --check-only verifies prerequisites and disk space without running
Expo prebuild or Gradle.
EOF
}

check_only=false
case "${1:-}" in
  "") ;;
  --check-only) check_only=true ;;
  -h|--help) usage; exit 0 ;;
  *) usage >&2; exit 2 ;;
esac

fail() {
  printf 'Android APK build blocked: %s\n' "$*" >&2
  exit 2
}

for command_name in node pnpm python3 java; do
  command -v "$command_name" >/dev/null 2>&1 || fail "required command not found: $command_name"
done

node_major="$(node -p 'process.versions.node.split(".")[0]')"
[[ "$node_major" == "22" ]] || fail "Node.js 22 is required; found $(node --version)"

java_version="$(java -version 2>&1 | head -n 1)"
python3 - "$java_version" <<'PY' || exit 2
import re
import sys
match = re.search(r'(?<!\d)17(?:[.\" ]|$)', sys.argv[1])
if not match:
    print(f"Android APK build blocked: JDK 17 is required; found {sys.argv[1]}", file=sys.stderr)
    raise SystemExit(2)
PY

sdk_root="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
[[ -n "$sdk_root" && -d "$sdk_root" ]] || fail "set ANDROID_HOME or ANDROID_SDK_ROOT to an installed Android SDK directory"
[[ -x "$ROOT/node_modules/.bin/expo" ]] || fail "project dependencies are missing; run pnpm install --frozen-lockfile first"
[[ -f "$ROOT/scripts/prepare-android-smoke-build.py" ]] || fail "missing Android debug preparation helper"

available_bytes="$(python3 - "$ROOT" <<'PY'
import shutil, sys
print(shutil.disk_usage(sys.argv[1]).free)
PY
)"
if (( available_bytes < MIN_FREE_BYTES )); then
  fail "need at least 10 GiB free for a conservative local build budget; found $((available_bytes / 1024 / 1024 / 1024)) GiB"
fi

printf 'Preflight passed: Node %s, %s, SDK %s, %s GiB free.\n' \
  "$(node --version)" "$java_version" "$sdk_root" "$((available_bytes / 1024 / 1024 / 1024))"
if [[ "$check_only" == true ]]; then
  exit 0
fi

cd "$ROOT"
CI=1 pnpm exec expo prebuild --platform android --no-install --non-interactive

# Match the current Android CI workaround for the Expo/RN Gradle plugin.
python3 - <<'PY'
from pathlib import Path
settings = Path("node_modules/@react-native/gradle-plugin/settings.gradle.kts")
if not settings.is_file():
    raise SystemExit(f"Missing React Native Gradle plugin settings: {settings}")
text = settings.read_text(encoding="utf-8")
resolver = 'plugins { id("org.gradle.toolchains.foojay-resolver-convention").version("1.0.0") }\n'
if resolver in text:
    settings.write_text(text.replace(resolver, ""), encoding="utf-8")
PY

python3 scripts/prepare-android-smoke-build.py android/app/build.gradle
(
  cd android
  ./gradlew --no-daemon --max-workers=2 assembleDebug
)

apk="$ROOT/android/app/build/outputs/apk/debug/app-debug.apk"
[[ -s "$apk" ]] || fail "Gradle reported success but the expected APK is missing: $apk"
sha256="$(python3 - "$apk" <<'PY'
import hashlib, sys
h = hashlib.sha256()
with open(sys.argv[1], "rb") as stream:
    for chunk in iter(lambda: stream.read(1024 * 1024), b""):
        h.update(chunk)
print(h.hexdigest())
PY
)"
printf 'APK ready: %s\nSHA-256: %s\n' "$apk" "$sha256"
