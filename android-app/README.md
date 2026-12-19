# Emulator — Autonomous Android Engineering & Device Build Platform

Native Android application (Kotlin · Jetpack Compose · Material 3 · MVVM) that gives an
AI engineering agent controlled, audited access to real Android projects on the device:
filesystem, shell, Gradle, Android SDK and a connected handset — then drives the full
understand → plan → implement → build → diagnose → repair → verify loop with durable,
resumable job state.

This directory is a self-contained Android Studio project.

## Layout

```
android-app/
├── app/              UI shell: 7 screens, navigation, DI, WorkManager jobs
├── core/
│   ├── common/       checksums, shared helpers
│   ├── domain/       models, job state machine, ports (pure Kotlin)
│   └── data/         Room database, repositories, DataStore, Keystore crypto
├── backend/          authenticated Retrofit client for emulator-worker (:8787)
├── terminal/         local shell execution (streaming, timeouts, cancellation)
├── buildengine/      Gradle runner, log parsing, artifact indexing, apksigner
├── devicelab/        device operations (worker-first, honest local fallback)
├── agent/            AI providers, tool registry, orchestration engine
└── docs/             architecture, installation, acceptance evidence
```

## Implementation status

| Area | Status |
|---|---|
| Gradle project + wrapper + multi-module build | implemented; verified by CI (`Emulator Android CI`) |
| Room persistence (projects, jobs, events, artifacts) | implemented + unit-tested (state machine, mappers compile-checked) |
| Job state machine (13 required states + PAUSED) | implemented + unit-tested |
| emulator-worker client (health/status/exec/devices, bearer auth) | implemented; offline → explicit `WorkerOfflineException` |
| Local shell runner (stream/timeout/cancel/exit codes) | implemented + unit-tested on CI |
| Gradle build engine (wrapper detection, logs, SHA-256 indexing) | implemented + unit-tested (parser, scanner) |
| Device lab (install/launch/logcat/screenshot/tests/crashes) | implemented; requires worker or adb (reported honestly at runtime) |
| AI providers (Ollama / LM Studio / OpenAI-compatible, streaming + tool calls) | implemented + unit-tested with MockWebServer |
| Tool registry (18 tools, permission groups, destructive-approval gate, audit log) | implemented + unit-tested (policy, patterns) |
| Agent orchestration with checkpoints and resume-on-restart | implemented (checkpoint codec unit-tested) |
| WorkManager durable jobs + auto-resume | implemented |
| UI: Dashboard, Projects, AI Engineer, Terminal, Build Centre, Device Lab, Settings | implemented (no placeholder controls) |
| Release signing via apksigner | implemented; needs keystore configured |
| Debug APK / AAB artifacts + SHA-256 | produced by CI (`emulator-apks` artifact) |

Labels for every acceptance criterion live in [`docs/ACCEPTANCE.md`](docs/ACCEPTANCE.md).

## Quick start

```bash
cd android-app
./gradlew testDebugUnitTest      # unit tests
./gradlew assembleDebug          # debug APK -> app/build/outputs/apk/debug/
```

Or open `android-app/` in Android Studio. Full install instructions: [`docs/INSTALL.md`](docs/INSTALL.md).

## Design constraints (by specification)

- Local-first: default networking is loopback only (`network_security_config.xml`).
- No unauthenticated shell endpoint: commands run in-process or through the
  authenticated worker; the agent's destructive tools always require user approval.
- Honest device reporting: when Android prevents an operation, the result says so —
  nothing is simulated.
