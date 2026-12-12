# Android emulator benchmark

The app-specific GitHub Actions workflow in `.github/workflows/android-apk.yml` builds a self-contained debug APK, boots an API 35 `google_apis` x86_64 emulator, installs the APK, navigates to **Sample Test**, runs the GPU, motion, and 3D stages, verifies that all three stages contain frame samples, force-stops and relaunches the app, and verifies that the saved report reloads.

Run it from GitHub with **Actions → Android Build and FrameCheck Emulator Test → Run workflow**, or push a commit to `main` / open a pull request. The retained `android-emulator-evidence-*` artifact contains:

- `benchmark-complete.png` and `benchmark-complete.xml` — completed rendered screen and UI hierarchy;
- `benchmark-restart.png` and `benchmark-restart.xml` — persisted-report evidence after relaunch;
- `gfxinfo-framestats.txt` — Android `dumpsys gfxinfo <package> framestats` output, including the platform's frame timeline;
- `meminfo.txt` — Android app memory snapshot;
- `thermalservice.txt` — emulator thermal-service snapshot;
- `gpu-info.txt`, `renderer.txt`, and `opengl-version.txt` — emulator renderer/OpenGL evidence; and
- `report.json` — pass/fail checks and SHA-256 hashes for the captured evidence.

The workflow intentionally uses `-gpu swiftshader_indirect` so it is reproducible on GitHub-hosted runners. Those results demonstrate that the app and its OpenGL workload execute in an Android emulator; they do not emulate an Exynos 2400/Xclipse 940, Galaxy S24 display timing, battery, or physical thermal behavior. A physical S24 run remains required for S24-specific performance claims.

For a local device or emulator with `adb` already connected, build the debug APK and run:

```bash
APP_ID=com.your.app.id \
APK_PATH=android/app/build/outputs/apk/debug/app-debug.apk \
RESULTS_DIR=test-results \
bash scripts/android-emulator-smoke.sh
```

The script requires `APP_ID`, `APK_PATH`, and a booted device visible to `adb`; the GitHub workflow supplies these automatically.
