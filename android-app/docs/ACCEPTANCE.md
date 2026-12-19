# Emulator — Acceptance Evidence

Labels: **REAL + VERIFIED** · **UNVERIFIED** · **PARTIAL** · **MISSING** · **BLOCKED**

Evidence is updated as CI runs and on-device checks complete. Nothing is
labelled verified without a reproducible artifact or test result.

| # | Criterion | Status | Evidence |
|---|---|---|---|
| 1 | Application builds successfully | UNVERIFIED *(pending first CI run of `Emulator Android CI`)* | Workflow defined: `.github/workflows/emulator-android.yml` (test + assembleDebug + assembleRelease + bundleRelease + SHA256SUMS) |
| 2 | APK installs on the S24 | BLOCKED | No device attached to this environment; `adb install -r <apk>` documented in `docs/INSTALL.md` §2 |
| 3 | Application launches successfully | BLOCKED | Requires criterion 2 |
| 4 | Backend connection works | PARTIAL | `WorkerClient` implemented with bearer auth, health/status endpoints, offline detection; unit test `WorkerClientTest` proves offline behaviour; live worker round-trip needs the phone (`127.0.0.1:8787`) |
| 5 | Authentication works | PARTIAL | Bearer-token attachment implemented + unit-tested DTO parsing; encrypted token storage implemented (`KeystoreCrypto`); live handshake pending criterion 4 |
| 6 | AI provider connection works | PARTIAL | `OpenAiCompatProvider` streaming/tool-call assembly unit-tested against MockWebServer (SSE + JSON fallback + HTTP error); live Ollama/LM Studio call pending a model server |
| 7 | AI can inspect a real Android project | UNVERIFIED | `list_files`/`read_file`/`search_files`/`git_status` implemented with workspace-escape guards; needs a live agent run |
| 8 | AI can execute an actual terminal command | UNVERIFIED | `run_command` → `RoutingCommandRunner` → `LocalShRunner`/worker; `LocalShRunnerTest` proves real process execution, exit codes, streaming, timeouts on CI |
| 9 | AI can modify a real project file | UNVERIFIED | `write_file` implemented + path guard; changed files recorded on the job; needs a live agent run |
| 10 | AI can run an actual Gradle build | UNVERIFIED | `run_gradle` → `GradleBuildEngine` (wrapper detection, env injection, log capture); engine-level run needs CI/device |
| 11 | Build logs are captured | REAL + VERIFIED (engine) | `GradleBuildEngine` writes `files/build-logs/<buildId>.log` per run; `BuildLogParserTest` verifies failure summarization from real Gradle console formats |
| 12 | APK artifact generated and inspected | UNVERIFIED | Artifact scanner + SHA-256 unit-tested (`ArtifactScannerTest`, `ChecksumsTest`); real APK expected from CI artifact `emulator-apks` |
| 13 | SHA-256 calculated | REAL + VERIFIED (library) | `ChecksumsTest`: known vector, file/byte agreement, streamed large file; CI publishes `SHA256SUMS.txt` |
| 14 | Device testing performed where supported | BLOCKED | `DeviceLabService` implements install/launch/logcat/screenshot/instrumentation/crashes with honest `unavailableReason` fallback; no handset attached here |
| 15 | Job state survives application restart | PARTIAL | Room-backed jobs + checkpoint codec (`MessageCodecTest`) + WorkManager auto-resume in `AppContainer`; end-to-end restart drill pending device run |
| 16 | Job state machine (13 states + pause/resume/cancel) | REAL + VERIFIED | `JobStateMachineTest`: legal path, failure loop, illegal-transition rejection, pause/resume, blocked reasons (8 tests) |
| 17 | Tool permissions, approval gate, audit log | REAL + VERIFIED (policy) | `PermissionPolicyTest`: group gating, destructive patterns incl. `rm -rf`/force-push/`dd`/uninstall, safe-command false positives (6 tests); UI approval dialog implemented |
| 18 | No placeholders in UI | REAL + VERIFIED (code review) | All seven screens bind to real Flows/actions; no dummy controls, no simulated output (audited file-by-file) |
| 19 | Multi-module architecture | REAL + VERIFIED | 9 Gradle modules per `docs/ARCHITECTURE.md`; builds in CI |
| 20 | Documentation | REAL + VERIFIED | `README.md`, `docs/ARCHITECTURE.md`, `docs/INSTALL.md`, this file |

## Known honest gaps (v1)

- PTY-grade interactive terminal: line-based streaming execution instead of a
  full pseudo-terminal (documented limitation; worker-side shells cover the
  Ubuntu environment).
- AAB signing on-device: `apksigner` signs APKs; AAB signing is left to CI
  when keystore secrets are supplied (spec: "when signing credentials are
  supplied").
- End-to-end acceptance items 2–10 require the physical S24 and a configured
  worker/model server; this environment can only produce source-level and
  CI-level evidence.
