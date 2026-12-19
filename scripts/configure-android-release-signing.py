#!/usr/bin/env python3
"""Configure a generated Expo Android project to use the protected release keystore."""
from pathlib import Path
import os

path = Path("android/app/build.gradle")
text = path.read_text(encoding="utf-8")
if "signingConfigs {" not in text or "buildTypes {" not in text:
    raise SystemExit("Unexpected generated Gradle layout; refusing to build an unverified release configuration")

signing_marker = "signingConfigs {\n        debug {"
if signing_marker not in text:
    raise SystemExit("Could not locate generated signingConfigs block")
text = text.replace(
    signing_marker,
    '''signingConfigs {
        release {
            storeFile file(System.getenv("ANDROID_KEYSTORE_FILE"))
            storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
            keyAlias System.getenv("ANDROID_KEY_ALIAS")
            keyPassword System.getenv("ANDROID_KEY_PASSWORD")
        }
        debug {''',
    1,
)

build_marker = "buildTypes {\n        debug {"
if build_marker not in text:
    raise SystemExit("Could not locate generated buildTypes block")
prefix, remainder = text.split(build_marker, 1)
release_marker = "release {"
if release_marker not in remainder:
    raise SystemExit("Could not locate generated release build type")
before_release, after_release = remainder.split(release_marker, 1)
if "signingConfig signingConfigs.debug" not in after_release:
    raise SystemExit("Generated release build type has no explicit signing configuration")
after_release = after_release.replace(
    "signingConfig signingConfigs.debug",
    "signingConfig signingConfigs.release",
    1,
)
path.write_text(prefix + build_marker + before_release + release_marker + after_release, encoding="utf-8")
print(f"Configured protected release signing in {path}")
