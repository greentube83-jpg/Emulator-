# Installing Emulator

## 1. Build from source

Requirements: JDK 21, the Android SDK (compileSdk 35). No Android Studio needed.

```bash
cd android-app
./gradlew testDebugUnitTest     # run the unit test suite
./gradlew assembleDebug         # -> app/build/outputs/apk/debug/app-debug.apk
./gradlew assembleRelease bundleRelease   # unsigned release APK + AAB
```

CI (`.github/workflows/emulator-android.yml`) runs the same steps on every
push/PR touching `android-app/` and uploads `emulator-apks` (APKs + AAB +
`SHA256SUMS.txt`).

## 2. Install on the phone

```bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Or copy the APK to the Galaxy S24 and open it from the file manager.
minSdk 26 (Android 8.0+) — verified target: Android 17 / API 37.

## 3. First-run configuration (Settings screen)

| Section | What to set |
|---|---|
| **emulator-worker** | Base URL `http://127.0.0.1:8787` (default) and the bearer token if your worker requires one. Toggle *Prefer worker Ubuntu environment* to route shell/Gradle through Termux/proot. |
| **Build environment** | `JAVA_HOME` (e.g. the proot Ubuntu JDK 21 path), `ANDROID_HOME` (SDK path), optional `GRADLE_USER_HOME`. |
| **AI provider** | Pick **Ollama** (default `http://127.0.0.1:11434/v1`), **LM Studio** (`http://127.0.0.1:1234/v1`), **OpenAI** or **Custom**; set the model id; add an API key only for remote providers (stored encrypted). |
| **Tool permissions** | Enable/disable read, write, exec and device tool groups. Destructive commands always ask. |
| **Signing** | Keystore path, key alias and passwords (Keystore-encrypted) for `apksigner` release signing. |

Without a worker the app still works with its local shell (limited Android
sandbox privileges); every capability gap is reported in the UI rather than
faked.

## 4. Run an engineering job

1. **Projects → IMPORT PROJECT** with the absolute path of an Android
   project on the device (e.g. a Termux checkout at
   `/data/data/com.termux/files/home/my-app`).
2. **AI Engineer** → describe the objective → **START AUTONOMOUS RUN**.
3. Watch live state, tool history and build/test output; approve destructive
   operations when prompted. **Pause / Resume / Cancel** any time; jobs
   survive process restarts.
4. **Build Centre** for manual Gradle runs, artifact SHA-256 inspection and
   release signing; **Device Lab** for install/launch/logcat/screenshot on
   the connected handset.

## 5. Verify the install

```bash
adb shell pm list packages | grep dev.emulator.platform   # package present
adb logcat -d | grep -i emulator                          # clean launch
```

In-app: Dashboard → *Service status* shows worker reachability, Java and SDK
detection from the configured environment.
