# Emulator- — Autonomous Android Engineering Platform (MVP)

Emulator- is being developed as an agent-accessible Android build and test platform. The first functioning milestone is a GitHub Actions pipeline that runs TypeScript checks, unit tests and lint, builds the Android APK, installs and launches it on a hosted Android Emulator, checks that the process remains alive, and uploads emulator evidence (UI hierarchy, activity state, screenshot and logcat) with the test result.

## Current implementation status

| Capability | Status | Evidence / limitation |
|---|---|---|
| GitHub Actions APK build | Implemented | `./gradlew assembleDebug`; APK artifact is retained for 14 days. |
| Hosted Android Emulator smoke test | Implemented in CI workflow | Installs and launches the actual APK on an API 35 x86_64 Android Emulator; checks foreground activity and crash/ANR log patterns; saves screenshot and logs. |
| Static checks and unit tests | Implemented in CI workflow | `pnpm check`, `pnpm test`, and `pnpm lint` run before native build. |
| Mobile engineering dashboard | Implemented | Shows the latest public Actions run directly from GitHub's read-only API and links to the run/repository. |
| REST capability/status API | Read-only partial | `GET /api/platform/v1/capabilities` and `GET /api/platform/v1/builds/latest`; no build dispatch endpoint or agent auth yet. |
| MCP server and capability discovery | Not implemented | No agent MCP transport or registered agent credentials yet. |
| Persistent task/job database and webhooks | Not implemented | GitHub Actions currently owns execution state and retention. |
| Interactive UI automation, regression exploration, screenshots and log retrieval API | Partial | CI captures launch evidence only; it does not yet navigate screens or expose a remote control API. |
| Physical-device verification | Not performed | GitHub's hosted Android Emulator is not a Samsung S24 and cannot verify Samsung-specific GPU, thermal, camera, battery, or display behavior. |

The former FrameCheck benchmark remains in the app as the first sample target. Its 120 Hz/S24 specifications are reference targets only; an Android Emulator run must never be represented as a physical Galaxy S24 test.

The S24 reference panel lists the requested target specifications: 6.2-inch Dynamic LTPO AMOLED 2X display, 1080 × 2340 resolution, adaptive 1–120 Hz, up to 2,600 nits and HDR10+; Exynos 2400 (4 nm), 10-core CPU, Xclipse 940 GPU and 8 GB RAM (Australia/international variant); 4,000 mAh battery; 50 MP main, 12 MP ultra-wide and 10 MP 3× telephoto rear cameras; and up to seven years of OS updates. These are reference specifications, not an emulation: FrameCheck cannot change another phone's panel, chipset, memory, battery, cameras or update support. Benchmark values come from the hardware on which the app is actually running.

## Build and run the CI smoke test

The workflow runs on pushes to `main`, pull requests, or manual `workflow_dispatch`. In GitHub, open **Actions → Android Build and Emulator Smoke Test** to inspect the job. Successful runs produce `android-debug-apk-<run-id>` and `android-emulator-evidence-<run-id>` artifacts. To reproduce the build locally, install dependencies with `pnpm install --frozen-lockfile`, run `pnpm check`, `pnpm test`, `pnpm lint`, then `npx expo prebuild --platform android` and `cd android && ./gradlew assembleDebug`.

The workflow is intended to provide machine-generated evidence rather than claim complete QA. Its current emulator test verifies install and startup, waits 30 seconds, checks process/foreground state, looks for crash or ANR log markers, and records a screenshot and UI hierarchy. A passing smoke test does not prove all functions work.

## Reading the results

The legacy FrameCheck FPS and frame-time values are app-level `requestAnimationFrame` intervals while its own GL workload is active. They are not hardware GPU timestamp counters, and they do not guarantee that Android's display is currently operating at 120 Hz. The 120 Hz value is the comparison target, not a claim about the active display mode. On an S24, detected renderer and handset measurements are shown separately from the reference specification card. Match refresh mode, brightness, temperature, battery/power mode, foreground state, and background workload when comparing runs. Galaxy S24 silicon varies by market, so the app reports the renderer detected on the current handset and does not assign an invented S24 score.

The Android app can profile only the scenes it renders itself. Android's app sandbox prevents it from automatically opening, inspecting, recording, or measuring unrelated apps. Testing another app requires that app's own test build/instrumentation or a separately authorized Android accessibility/test harness. Web Preview is for checking the interface and is not a handset benchmark.

## Architecture and next milestones

The Android app and Express server use the Expo/React Native stack. GitHub Actions currently performs CI builds and hosted emulator smoke tests; workflow logs and uploaded artifacts are the evidence source. The phone dashboard reads public workflow status but does not dispatch a build. Next milestones are an authenticated, scoped REST agent API; persistent task records; GitHub workflow dispatch/status integration using repository-scoped secrets; a remote MCP server with authorized build/test tools; and expanded UI Automator/Espresso or Appium regression tests. No external agent endpoint or fake control is advertised until it is implemented and authenticated.

Current implementation is tracked on `main`. Emulator artifacts and test evidence must identify their source commit; a hosted emulator result is never physical-device verification.
