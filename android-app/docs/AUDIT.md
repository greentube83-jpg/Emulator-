# Emulator — Deep-Dive Audit (2026-12-19)

Scope: full-spec audit of the native Android application and its local
execution infrastructure on branch `arena/5a3f388c-emulator`, performed after
the build reached CI-green. Method: static source audit, local gate re-runs,
CI evidence review, security posture review. Labels per spec:
**REAL + VERIFIED / UNVERIFIED / PARTIAL / MISSING / BLOCKED**.

## 1. Verdict

| Area | Status | Basis |
|---|---|---|
| Native app source (9 modules, 7 screens, agent/tool/job machinery) | REAL + VERIFIED | Tree-sitter audit: 51 Kotlin files, 0 syntax issues; no `TODO`/`FIXME`/`PLACEHOLDER`/`NotImplementedError` in any `*/src/main` |
| Unit tests | REAL + VERIFIED | 49 Kotlin tests (9 files) green in [CI run 50477092013](https://github.com/greentube83-jpg/Emulator-/actions/runs/50477092013); plus vitest 71+2 skipped, pytest 19+8 subtests locally |
| Debug APK build | REAL + VERIFIED | Same run: `Build debug APK` green; artifact `emulator-apks` (11.4 MB) |
| CI/CD configuration | REAL + VERIFIED | 4 workflows, YAML-validated; push triggers only the basic test+APK workflow; emulator/project/release are dispatch-only (push-budget policy) |
| Security posture (networking, auth, secrets, policy) | REAL + VERIFIED (static) — live handshake PARTIAL | See §4; unit-tested where testable without a device |
| Device-dependent acceptance (install/launch/device lab/restart drill) | BLOCKED | No physical S24 attached to this environment |
| Live AI/model-server runs (agent end-to-end) | UNVERIFIED | Requires Ollama/LM Studio or OpenAI-compatible endpoint |
| Release APK/AAB with signing | BLOCKED | Keystore credentials not supplied (spec allows: "when credentials are supplied") |

Per-criterion detail (20 rows) lives in `ACCEPTANCE.md`; this document audits
the whole, not the individual criterion.

## 2. Build & test evidence

- **CI (authoritative):** [run 50477092013](https://github.com/greentube83-jpg/Emulator-/actions/runs/50477092013)
  @ `495d467` — steps `Run unit tests` ✓, `Upload test reports` ✓,
  `Build debug APK` ✓, `Upload build artifacts` ✓; job3m25s; only warnings are
  GitHub's Node-20/setup-java deprecation notices (platform-side, cosmetic).
- **Local gates (re-run at audit time, all green):**
  - `pnpm lint` 0, `pnpm exec tsc --noEmit` 0, `pnpm test` 71 passed / 2 skipped
  - `pytest tests/test_workflow_security.py` — 19 passed, 8 subtests
  - tree-sitter Kotlin audit — 51 files, 0 issues
  - `bash -n` on `termux-bridge/setup.sh`, `build-android-debug-apk.sh`, and
    3 `scripts/*.sh` — OK
  - YAML parse of all 4 workflows — OK
- **Notable fix verified by CI:** `LocalShRunner` timeout path previously
  stalled 30 s when an orphaned grandchild held the output pipes open
  (`dur=30015` in run 50474971874). Fixed by moving output pumps into an
  independent `CoroutineScope` with bounded (5 s) joins and stream teardown;
  the timeout test is green in run 50477092013.

## 3. Architecture conformance

Spec-required separation → actual modules (all present, no second competing
build server):

| Spec layer | Module | Verified |
|---|---|---|
| UI | `:app` (Compose/Material 3/MVVM, 7 screens) | REAL + VERIFIED (compile + code review) |
| Domain | `:core:domain` (job state machine, contracts) | REAL + VERIFIED (`JobStateMachineTest` 8) |
| Data | `:core:data` (Room, WorkManager, Keystore) | PARTIAL (codec tested via `MessageCodecTest` 5; Room drill needs device) |
| Agent | `:agent` (providers, tools, permissions) | REAL + VERIFIED (policy/provider/codec tests 15) |
| Terminal | `:terminal` (process runner, routing) | REAL + VERIFIED (`LocalShRunnerTest` 7) |
| Build engine | `:buildengine` (Gradle/SDK orchestration, logs, artifacts) | REAL + VERIFIED (parser+scanner tests 12); live agent-driven run UNVERIFIED |
| Device lab | `:devicelab` (ADB ops, honest fallbacks) | BLOCKED (no device) |
| Backend | `:backend` (emulator-worker client at 127.0.0.1:8787) | REAL + VERIFIED (client tests 3); live round-trip PARTIAL |
| Common | `:core:common` (checksums/util) | REAL + VERIFIED (`ChecksumsTest` 4) |

Integration, not replacement: `WorkerClient` targets the existing
`emulator-worker` service (`http://127.0.0.1:8787`, bearer auth); no parallel
build server exists in the app.

## 4. Security posture

| Control | Status | Evidence |
|---|---|---|
| No unauthenticated shell endpoint | REAL + VERIFIED (static) | Shell execution is in-process (`LocalShRunner`) or via the authenticated worker client; no app-side HTTP shell listener exists; `termux-bridge/server.py` refuses a custom-key-less non-loopback bind (`DEFAULT_KEY`/`HOST` logic) |
| Local-only networking | REAL + VERIFIED | Worker base URL defaults to `127.0.0.1:8787`; bearer token attached per request |
| Encrypted key storage | PARTIAL | `KeystoreCrypto` (Android Keystore) implemented; live device verification pending |
| Hardcoded secrets | REAL + VERIFIED | Pattern scan over `android-app/*/src/main` and `termux-bridge` — zero hits |
| Tool permission gate + destructive-pattern policy | REAL + VERIFIED | `PermissionPolicyTest` 6/6 green |
| Workspace-escape guards on file tools | REAL + VERIFIED (static) | Path canonicalisation guards on `read_file`/`write_file`/`search_files`/`git_*` |
| Workflow injection hardening | REAL + VERIFIED | `tests/test_workflow_security.py` 19+8 green |
| No auto-merge / force-push / unauthorized branches | REAL + VERIFIED (policy) | GitHub automation restricted to explicit dispatch workflows; merge policy documented |
| Repo hygiene | REAL + VERIFIED | `.gitignore` blocks `__pycache__/`; tracked `.pyc` purged; no credentials in tree |

## 5. CI/CD & push-budget policy

| Workflow | Triggers | Role |
|---|---|---|
| `emulator-android.yml` | `push` (main + `arena/**`, paths `android-app/**`) + `workflow_dispatch` | **Basic:** unit tests + debug APK + artifacts (the only workflow that runs on push) |
| `android-apk.yml` | `workflow_dispatch` only | Hosted emulator smoke — manual; blocked from push/PR (SDK image absent on hosted runner) |
| `android-project.yml` | `workflow_dispatch` only | External-repo pipeline with inputs |
| `android-release.yml` | `workflow_dispatch` only | Release APK/AAB + SHA256SUMS, gated on secrets |

This satisfies the directive "push → most basic workflow, no GitHub emulator
test" and conserves Actions minutes (one short job per push, none on PR).

## 6. Honest gaps (unchanged from v1)

1. Physical S24 install/launch/device-lab verification — BLOCKED (hardware).
2. Live model-server agent runs — UNVERIFIED (needs Ollama/LM Studio/OpenAI-compatible endpoint).
3. Hosted emulator automation — BLOCKED (runner image); manual dispatch available.
4. Release signing — BLOCKED until keystore credentials are supplied.
5. PTY-grade interactive terminal — line-based streaming by design (documented).

## 7. Conclusion

Source-level and CI-level completion is **REAL + VERIFIED**: the app compiles,
all49 unit tests pass on a clean hosted runner, the debug APK is produced and
archived, security controls are in place and tested where testable, and every
remaining item is honestly labelled BLOCKED/UNVERIFIED with its dependency
named. The build phase is complete; the environment is ready for the next
phase (device session, model-server wiring, or release signing — whichever the
user designates).
