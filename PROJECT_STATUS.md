# PROJECT_STATUS.md — Emulator- Android Engineering Platform

## Current checkpoint — 2026-12-19 (native android-app)

Snapshot recorded on `arena/5a3f388c-emulator` at `495d467` and subsequent
docs commit; see `android-app/docs/AUDIT.md` and `android-app/docs/ACCEPTANCE.md`
for the full evidence tables.

- **Native Android application — REAL + VERIFIED:** 9-module `android-app/`
  (Compose/Material 3/MVVM, 7 screens, agent tool execution, 13-state job
  machine, Room/WorkManager persistence, Retrofit/OkHttp worker client,
  Gradle build engine, device lab). CI [run 50477092013](https://github.com/greentube83-jpg/Emulator-/actions/runs/50477092013)
  is green end-to-end: all 49 Kotlin unit tests, `assembleDebug`, artifact
  `emulator-apks` (11.4 MB) + `emulator-unit-test-reports`.
- **Timeout hardening — REAL + VERIFIED:** `LocalShRunner` no longer stalls
  when a grandchild process holds output pipes open (independent pump scope +
  bounded joins); verified green in the same run after diagnosing
  `dur=30015` in run 50474971874.
- **CI policy — REAL + VERIFIED:** push triggers only the basic
  `emulator-android.yml` (unit tests + debug APK, paths-filtered);
  `android-apk.yml` (hosted emulator smoke), `android-project.yml`, and
  `android-release.yml` are `workflow_dispatch` only.
- **Termux bridge — REAL + VERIFIED (static):** `termux-bridge/` committed
  (loopback-bound, key-gated `server.py`; syntax-checked; client test harness).
- **Local gate re-runs at audit:** vitest 71 passed/2 skipped, tsc, eslint,
  pytest workflow-security 19+8 subtests, tree-sitter Kotlin audit 51 files
  0 issues, `bash -n` on 5 scripts, YAML parse of 4 workflows — all green.
- **Still BLOCKED / UNVERIFIED:** physical Galaxy S24 install/launch/device
  lab; live model-server agent runs; hosted emulator automation (runner
  image); release APK/AAB signing (pending credentials).

## Checkpoint — 2026-12-15 (external pipeline workstream)

Snapshot recorded on `main` at `421053ce`; subsequently integrated into `arena/5a3f388c-emulator` together with the native `android-app/` work.

- **Repository / branch / HEAD:** `greentube83-jpg/Emulator-`, `main`, `421053ce710f2483325ca212fb8e744c5d9da2bc`.
- **Overall status:** PARTIAL. All current changes are uncommitted. No branch, commit, push, release, or workflow dispatch was made.
- **Local verification — REAL + VERIFIED:** `pnpm test` passed (81 passed, 2 skipped); `pnpm check`, `pnpm lint`, `pnpm test:ui` (35 passed), and focused REST/MCP provenance tests (32 passed) completed successfully on the current tree.
- **FrameCheck hosted harness — REAL + VERIFIED:** [run 49342903487](https://github.com/greentube83-jpg/Emulator-/actions/runs/49342903487) ran on this exact HEAD and verified API 35 emulator build, install, launch, benchmark, and saved-report reload after process restart. This is harness evidence, not Elenith or general external-app evidence.
- **External pipeline hardening — PARTIAL:** Local tests cover source resolution, isolated untrusted Gradle execution, bounded APK/AAB transfer, fresh validation/smoke, and status parsing bound to the exact Actions run and report. The report is workflow-reported provenance, not an independent build attestation. No hosted external-project workflow was dispatched; hosted verification is UNVERIFIED.
- **Agent platform — PARTIAL:** Scoped build dispatch/status and REST/MCP metadata paths exist. A live deployed API and external-agent job have not been demonstrated. Private GitHub checkout and agent source modification are MISSING; an end-to-end autonomous repair/rebuild/retest loop is MISSING.
- **Elenith target — PARTIAL:** Local debug APK built at source `15d85d17d9afd452906499bca4e737cda61390f0`. Elenith Actions runner allocation is BLOCKED before steps begin; the account-level billing page has not yet been captured.
- **Release / device:** Production release signing is BLOCKED pending approved Elenith signing credentials; physical Galaxy S24 verification is UNVERIFIED.

The report below is retained as an earlier status snapshot; its run records are historical and do not supersede this checkpoint.

**Historical snapshot:** Branch `main`; the then-latest hosted evidence was [run 49335700073](https://github.com/greentube83-jpg/Emulator-/actions/runs/49335700073), source commit `e410bcaee011f8cecef8b3e3719844e0fc205f04` (merge of PR #5). That run completed successfully in 16m9s and verifies TypeScript, unit tests, Android UI harness tests, lint, Expo prebuild, debug APK build, emulator install/launch, Sample Test navigation, the full three-stage graphics benchmark, and the persisted-report restart check.

## Historical evidence status (earlier snapshot)

Only the specification's allowed labels are used.

| Subsystem                                           | Status          | Verified facts and limits                                                                                                                                                                                                                                                                                                                                                                                       |
| --------------------------------------------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Platform Android debug build                        | PARTIAL         | Run 20 built and uploaded a real debug APK. Its report gives SHA-256 `96b5587e33da77a0cc0359368a6303a63e4da76947c8de8d354eb2da0a09603a`; the APK archive download failed with `unexpected EOF`, so the digest could not be independently recomputed. Debug build is not a release artifact.                                                                                                                     |
| Hosted emulator install/launch and rendered startup | REAL + VERIFIED | Run 20 booted API 35 `sdk_gphone64_x86_64`, resolution 1080×1920 at density 420, installed the APK, launched the FrameCheck activity and observed its process after 30 seconds. The retained hierarchy and screenshot show the rendered FrameCheck platform screen.                                                                                                                                             |
| Startup-smoke evidence integrity                    | REAL + VERIFIED | Independently recomputed install-log, activity-dump, UI-hierarchy, screenshot and logcat SHA-256 values match `report.json`. The APK report hash is not independently verified. The report's scope remains `install-launch-smoke-only`.                                                                                                                                                                         |
| Run 20 public status card                           | REAL + VERIFIED | The screenshot's app UI shows run `48941825459`, commit `21dde193652e` and `IN_PROGRESS`, with a fetched timestamp from the public GitHub Actions API. It does not establish external-agent dispatch or production API deployment.                                                                                                                                                                              |
| Hosted TypeScript, unit tests and lint              | REAL + VERIFIED | Run 20's corresponding hosted steps all succeeded, as did prebuild, debug APK build, emulator startup smoke and artifact uploads. Before the current emulator-script extension, local `pnpm check`, `pnpm test` (53 passed, 2 skipped), `pnpm lint`, Python/shell syntax, targeted formatting, and `git diff --check` passed.                                                                                   |
| Local MariaDB task-store integration                | REAL + VERIFIED | MariaDB 10.11.14 was started locally; the checked-in Drizzle migrations were applied to an isolated test DB. The real integration test passed create/read/update and verified case-variant agent IDs cannot read or alter another agent's task. This is local integration evidence, not a configured production database.                                                                                       |
| REST agent authentication                           | PARTIAL         | Hashed bearer-token registry, constant-time token-hash comparison, named scopes and bounded per-agent fixed-window REST/MCP limiting exist. Registry and limiter remain process-local; there is no durable registration/session lifecycle, distributed revocation/rate limiting, or durable audit sink.                                                                                                         |
| REST build dispatch/status                          | PARTIAL         | Allowlisted GitHub Actions dispatch/status is implemented, and the external workflow now includes generic APK install/launch smoke with package/activity discovery and retained evidence when requested. Live external-agent dispatch has not been demonstrated because the deployed API, agent tokens and server-side GitHub credentials are not configured. |
| REST artifact access                                | PARTIAL         | Scoped metadata and exact-run membership checks lead to a no-store HTTPS redirect to GitHub's short-lived archive URL. Live endpoint authorization/download has not been demonstrated through a configured server.                                                                                                                                                                                              |
| MCP                                                 | PARTIAL         | Stateless Streamable HTTP exposes scope-filtered discovery, build dispatch/status and artifact metadata/download paths. Resumable sessions/SSE, logs, screenshots, interactive runtime controls and full evidence retrieval are absent.                                                                                                                                                                         |
| Durable agent build request ledger                  | PARTIAL         | MySQL-backed request records persist owner, repository/ref/task inputs, dispatch state, GitHub run metadata, outcome and failure reason. REST/MCP reads are filtered by authenticated agent ID. Migration and task-store code are pushed in `21dde193`; the live database test passed locally. Production database, queue/worker, cancellation, webhook delivery, audit history and coordination remain absent. |
| FrameCheck functional emulator harness              | PARTIAL         | The current source's script adds UI-driven Sample Test navigation, a full three-stage graphics benchmark, evidence capture and AsyncStorage result reload after force-stop/relaunch. A separate generic APK harness now performs package/activity discovery, install/launch, process/activity checks, screenshot/UI hierarchy capture, logcat crash/ANR scanning and checksums. Neither harness has new hosted evidence in this checkout; run 20 is startup-only. |
| Autonomous repair loop                              | MISSING         | No closed-loop agent diagnosis, source repair, rebuild, functional retest or verified correction of a genuine Android defect has been demonstrated.                                                                                                                                                                                                                                                             |
| Release signing and publication                     | PARTIAL         | An approval-gated workflow now fail-closes when protected Android signing secrets are absent, builds signed APK/AAB artifacts, records checksums and can publish an approved GitHub Release. Protected secrets, environment reviewers and a successful hosted release run are not configured or verified. |
| Physical Galaxy S24 verification                    | BLOCKED         | No handset is attached and no device bridge is configured. Hosted x86_64 emulator results cannot establish S24 compatibility, graphics/performance, thermal or battery behavior.                                                                                                                                                                                                                                |
| External Android project workflow trust boundary    | UNVERIFIED      | The workflow now resolves and records the full source SHA before Gradle, runs project Gradle logic as an unprivileged user with no persisted checkout credentials/platform secrets/Gradle cache, and transfers only bounded APK/AAB candidates plus a manifest to a fresh validator/smoke job. Local regression tests are the available evidence. Hosted-run verification is **BLOCKED until runner allocation works**; this change was not dispatched. |

## Recent hosted evidence

- [Run 20](https://github.com/greentube83-jpg/Emulator-/actions/runs/48941825459), source `21dde193652ef6c3b1497d402f160ffcc2f453b2`, completed successfully. Hosted TypeScript, unit-test, lint, Expo prebuild, self-contained debug preparation, APK build, emulator install/launch/evidence capture and both artifact uploads succeeded. The run took 16m36s.
- The emulator was API 35, `sdk_gphone64_x86_64`, 1080×1920, density 420. Its report records `REAL + VERIFIED` / `PASSED` for `install-launch-smoke-only`, with no detected startup error, crash or ANR pattern. `startup.png` shows the actual FrameCheck platform screen, not the earlier redbox. Run 20 does **not** test Sample Test navigation or its benchmark; the expanded script postdates this run.
- Evidence artifact `android-emulator-evidence-48941825459` (artifact ID `16603865637`) retains `report.json`, screenshot, hierarchy, install/activity records and logcat. Independently checked matching hashes: install `781a31c82430c97897af612ece5e0ca2205e301cb5ff121ce2660541ea5182c7`; activity dump `ed06ec26d32a454ea8c9131930c927c29786ca74477c021d4318079cd78cd6e5`; UI hierarchy `e58f51313a740f0e1022bd105660fa85a804f8eea40ef31a783303234e6410c8`; screenshot `6e3b1d635a87501d1b7efdada504e59ada8efd139be8e18241c49e06a7100600`; logcat `d0bfa716aa8c7d95c7dd94308573e1ff7b12eaec31f535a33122073cd7a1e2e0`.
- APK artifact `android-debug-apk-48941825459` (artifact ID `16603955369`) was uploaded; its archive download ended with `unexpected EOF`. The report's APK hash is `96b5587e33da77a0cc0359368a6303a63e4da76947c8de8d354eb2da0a09603a`, but independent APK verification remains pending.
- The run 20 screenshot's status card displayed the real public run ID, source commit and `IN_PROGRESS` state when the app fetched it. The run later completed successfully; the screenshot was captured before that completion.
- Non-failing Actions warnings: checkout@v4, setup-java@v4, setup-node@v4 and upload-artifact@v4 were forced to Node.js 24 from Node.js 20; setup-java@v4 is deprecated in favor of v5. These warnings have not yet been addressed.
- [Run 19](https://github.com/greentube83-jpg/Emulator-/actions/runs/48939605727), source `fc1cc284ebf446239c85aa8f61e7583b7d83e0bd`, also completed successfully with startup-smoke-only evidence. Its APK and all six report hashes were independently verified. Run 19's app displayed a network-unavailable GitHub status card; run 20's public status fetch displayed the current run.
- [Run 18](https://github.com/greentube83-jpg/Emulator-/actions/runs/48936388208), source `15a134c3c6c6320d74f153ce167f35d1b87ac093`, installed/launched an APK that displayed a React Native “Unable to load script” redbox; its old report incorrectly passed because it did not inspect the startup surface. Run 19's bundled-JS correction addresses that specific failure mode.

## External Android workflow security work

The current uncommitted worktree changes `.github/workflows/android-project.yml` and `scripts/android-apk-smoke.sh`, adds `scripts/external_android_pipeline.py`, extends `tests/test_workflow_security.py`, and updates the pipeline documentation. On resolved runs, the fixed `external-android-report-${run_id}` artifact records `workflowRunId`, `workflowRunAttempt`, `workflowCommit`, normalized `sourceRepository`, `sourceRef`, full `sourceCommit`, `gradleTasks`, and each validated candidate's filename, bytes, and SHA-256. If checkout or source resolution fails first, the same artifact is uploaded with null source values, requested inputs recorded separately, and `BLOCKED` status. The separate candidate transfer is bounded and is checked in a fresh job before the optional trusted smoke script. APK-provided package/activity strings are restricted before adb shell use, and an enabled smoke only passes if its report is successfully finalized.

Hosted-run verification is **BLOCKED until runner allocation works**. No workflow was dispatched for this change; local regression tests, Python/shell syntax checks, YAML parsing, and diff checks are the checks completed here. The trusted resolver/build/validator behavior is therefore not yet verified on a hosted runner.

## References and handover

- [Agent REST/MCP contract, task-store requirements and server configuration](docs-agent-api.md)
- [Remaining implementation roadmap](TODO.md)
- [Generic external Android build guide](docs-external-android-pipeline.md)
- [Android Emulator Runner upstream configuration guidance](https://github.com/ReactiveCircus/android-emulator-runner/blob/main/README.md#usage--examples)
- [Current public repository and Actions](https://github.com/greentube83-jpg/Emulator-/actions)

The master acceptance test remains unmet. No external AI agent has independently inspected and improved an Android project, operated it through comprehensive functional tests, diagnosed/repaired/retested a real failure, or produced an approval-gated signed release. Run 20 is valid evidence of a rendered app startup smoke only; the expanded app-level test must be verified by a hosted run, and Galaxy S24 hardware remains unavailable.
