# Build an Emulator- Android debug APK locally

This Expo-managed app can build an installable debug APK locally; GitHub Actions is optional. The command runs Expo's Android prebuild and then Gradle. Expo generates the `android/` project—including the Gradle wrapper—locally, and the wrapper downloads the configured Gradle distribution and dependencies when needed. The generated `android/` directory is ignored by Git, so there is no separate Gradle distribution to commit.

## Requirements

Use a Linux or macOS development environment with Node.js 22, pnpm 9, Python 3, JDK 17, an installed Android SDK, network access for Gradle and dependency downloads, and at least 10 GiB free on the filesystem containing the checkout. Install the repository's dependencies first:

```sh
pnpm install --frozen-lockfile
```

Set `ANDROID_HOME` or `ANDROID_SDK_ROOT` to the SDK directory if it is not already set. The preflight command checks the tools, SDK path, installed Java version, dependencies and free space without generating native files:

```sh
pnpm android:apk --check-only
```

Build the debug APK:

```sh
pnpm android:apk
```

The script uses the project's existing Expo prebuild configuration and the same generated-project adjustments used by the Android CI workflow. The output is:

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

The output is debug-signed for development/testing, not a production release. The generated `android/` directory is ignored by Git; Expo prebuild can update that local generated project on each run. Keep native customizations in Expo config plugins rather than editing generated files by hand.

## What this does and does not do

This command builds the Expo app from the current checkout on the machine where it runs; it does not use GitHub Actions and does not trigger a build from the phone app. The existing Termux Local Worker API in this branch is preflight-only, and the separate native-Gradle worker cannot build this Expo project without an Expo prebuild stage. Stock Termux/Bubblewrap and Galaxy S24 runtime have not been verified. The command does not create a release APK/AAB, sign with a production key, install the APK, or run an emulator test.
