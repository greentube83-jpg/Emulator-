# Emulator — Architecture

## Module graph

```
                    ┌────────────┐
                    │    :app    │  Compose UI · DI · WorkManager
                    └─────┬──────┘
      ┌───────────┬───────┼────────┬───────────┬──────────┐
      ▼           ▼       ▼        ▼           ▼          ▼
 :backend    :terminal :buildengine :devicelab   :agent   :core:data
      │           │       │        │             │          │
      └───────────┴───────┴────────┴──────┬──────┘          │
                                          ▼                 │
                                   :core:domain  ◄──────────┘
                                          ▲
                                   :core:common
```

Rules:

- `:core:domain` holds models, the job state machine and every port interface
  (`CommandRunner`, `BuildRunner`, `DeviceOps`, `JobStore`, `ApprovalGate`,
  `AuditSink`, `EnvironmentProvider`, `StatusSource`). It has no Android UI or
  framework dependencies beyond coroutines.
- `:agent` depends only on `:core:domain` plus OkHttp/Gson. Tools receive their
  implementations through `ToolDependencies`, so the engine never imports
  concrete services.
- `:app` is the composition root (`di/AppContainer`) and the only module that
  knows all implementations.

## Execution paths

**Commands** — `RoutingCommandRunner` prefers the emulator-worker
(`POST /terminal/exec`, bearer token) and falls back to `LocalShRunner`
(`/system/bin/sh -c`, streamed output, hard timeout, cancellation) only when the
worker is unreachable. Worker-side failures are never masked by the fallback.

**Builds** — `GradleBuildEngine` resolves `./gradlew` (or system `gradle`),
invokes it through the routing runner with `JAVA_HOME` / `ANDROID_HOME` /
`GRADLE_USER_HOME` from settings, appends every line to
`files/build-logs/<buildId>.log`, reports `> Task :…` progress, then scans
`**/build/outputs/**` for fresh APK/AAB/test-report artifacts and hashes each
with SHA-256 (`core:common/Checksums`).

**Device lab** — `DeviceLabService` calls worker endpoints
(`/devices`, `/devices/install|launch|uninstall|logcat|screenshot|tests|crash`);
if the worker is offline it attempts a local `adb` binary and otherwise returns
`unavailableReason` describing the platform restriction. No operation is faked.

**Signing** — `ReleaseSigner` locates `apksigner` under the configured SDK
build-tools, signs the release APK with the stored (Keystore-encrypted)
credentials and runs `apksigner verify --print-certs` to capture the
certificate SHA-256.

## Agent loop (`agent/AgentEngine`)

```
QUEUED → PLANNING → IMPLEMENTING → BUILDING → TESTING → VERIFYING → COMPLETED
                     ▲      │         │           │
                     └── REPAIRING ◄──┘ DIAGNOSING ┘   (REBUILDING in between)
                                        │
                                     BLOCKED (budgets: tool iterations, repair cycles)
```

Per iteration:

1. Build prompt (`PromptBuilder`: role rules + project structure listing + objective)
   with the restored checkpoint conversation (context-trimmed to the provider limit).
2. Stream one completion from the configured provider (OpenAI-compatible SSE;
   Ollama/LM Studio presets). One automatic retry, then `BLOCKED`.
3. Execute each requested tool through `ToolRegistry`:
   permission-group check → destructive/approval gate → handler → audit log →
   durable `TOOL` event.
4. State heuristics advance the machine only where the transition table allows.
5. Failed `run_gradle` increments the repair cycle and moves to `DIAGNOSING`;
   over budget → `BLOCKED` with the last failure recorded.
6. `complete_job` is rejected unless recorded artifacts or existing evidence
   file paths prove the result.
7. Checkpoint the conversation into the job row (bounded size) so WorkManager
   can resume after process death.

## Persistence

Room (`emulator.db`):

| table | contents |
|---|---|
| `projects` | workspace roots, git info |
| `jobs` | objective, state, step, repair cycles, changed files, failure text, checkpoint JSON |
| `job_events` | append-only history: STATE / PLAN / COMMAND / TOOL / FAILURE / APPROVAL / ARTIFACT / STATUS |
| `artifacts` | path, type, SHA-256, size, job link |

DataStore (`emulator_settings`) holds non-secret settings; worker token, AI key
and signing passwords are AES-256/GCM encrypted via Android Keystore
(`KeystoreCrypto`) under `secret:*` keys.

## Security posture

- Loopback-only cleartext (`network_security_config.xml`); everything else TLS.
- Worker calls carry `Authorization: Bearer` when a token is configured.
- Tool groups (read/write/exec/device) are individually revocable; destructive
  patterns (`rm -rf`, force-push, `dd`, uninstall, …) always raise an in-app
  approval dialog, denied by default on timeout.
- Every approval and tool execution is appended to `files/audit.log`.
- Filesystem tools canonicalize paths and refuse escapes from the project root.
- No shell endpoint is exposed by the app itself over the network.
