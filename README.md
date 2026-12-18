# CURRENT SOURCE CHECKPOINT — 2026-12-19

This section supersedes the 2026-12-15 HEAD and workflow summary below.

- **Repository / branch / HEAD:** `greentube83-jpg/Emulator-`, `main`, `6187d43320a4a5421cb12ee8dbe5b2cd56a93eed` (2026-12-15).
- **Local checks on this source line:** **REAL + VERIFIED** — the recorded latest local gate was `pnpm check`, `pnpm lint` (0 warnings), `pnpm test` (84 passed, 2 skipped) and `pnpm test:ui` (49 passed).
- **Hosted FrameCheck run 49456576856 on this exact HEAD:** build, TypeScript, unit tests, Android UI harness tests, lint, Expo prebuild, debug APK build and KVM setup all passed. The Android Emulator install/exercise/benchmark step failed. GitHub uploaded `android-debug-apk-49456576856` (67,981,059 bytes) and `android-emulator-evidence-49456576856` (1,359,011 bytes). This is a real debug APK and failure-evidence bundle, not a passing emulator smoke. The exact emulator failure cause is not established by the job metadata alone.
- **External Android Project Pipeline:** source-level hardening is present in the repo. No live external-project dispatch/build/validation was verified in this review. The workflow can build public repositories and transfer bounded APK/AAB candidates; it does not edit source, repair code, sign releases or publish releases.
- **Agent API boundary:** the source/docs describe scoped REST and stateless MCP capability/build dispatch, status, audit and artifact metadata. They do not provide a general shell, private source checkout/write, autonomous repair, durable agent sessions, webhook delivery or a platform worker queue.
- **Termux GitHub CLI follow-up — BLOCKED:** on 2026-12-19 the owner could not complete GitHub CLI device authorization. No successful Termux `gh auth` session, Termux-originated push or workflow dispatch was established. This is separate from the GitHub connector's repository access.
- **Physical Samsung S24 runtime:** **UNVERIFIED**. FrameCheck emulator evidence is not S24 evidence.
- **Production release/signing:** **BLOCKED** pending an approved release signing identity and a verified release artifact.

The previous 2026-12-15 checkpoint and earlier run history below remain historical evidence. Do not call run 494565 a passing emulator test: its APK build succeeded, but its emulator step failed.

---

# Emulator- — Android Engineering Platform (partial MVP)

## Current checkpoint — 2026-12-15

Repository: `greentube83-jpg/Emulator-` · branch `main` · HEAD `421053ce710f2483325ca212fb8e744c5d9da2bc`.

Overall status: **PARTIAL**. The current work is uncommitted; no branch, commit, push, release, or workflow dispatch was made.

| Capability | Status | Evidence and limit |
|---|---|---|
| Local platform checks | REAL + VERIFIED | On this tree, `pnpm test` passed (81 passed, 2 skipped), `pnpm check`, `pnpm lint`, and `pnpm test:ui` (35 passed); focused REST/MCP provenance tests passed (32). |
| FrameCheck Android harness | REAL + VERIFIED | [Hosted run 49342903487](https://github.com/greentube83-jpg/Emulator-/actions/runs/49342903487) on this exact HEAD built and installed the harness on API 35, launched it, ran the benchmark, and reloaded the saved report after process restart. This tests FrameCheck, not Elenith or an arbitrary external app. |
| External Android workflow hardening | PARTIAL | Local tests cover source resolution, isolated untrusted Gradle execution, bounded candidate transfer, fresh validation/smoke, and exact-run provenance. No hosted run was dispatched; hosted behavior is UNVERIFIED. The report is workflow-reported provenance, not an independent build attestation. |
| Agent API | PARTIAL | Scoped build dispatch/status, REST/MCP reads, and exact-run report parsing exist. Live deployment and external-agent dispatch are UNVERIFIED. |
| Private checkout and agent source edits | MISSING | Private GitHub installation access and a source-write/apply interface are not implemented. |
| Autonomous repair lifecycle | MISSING | No end-to-end diagnose → validated edit → rebuild → retest loop has been demonstrated. |
| Elenith target | PARTIAL | Local debug APK built from `greentube83-jpg/Elenith-is-alive` main at `15d85d17d9afd452906499bca4e737cda61390f0`; build/test details are in its `PROJECT_STATUS.md`. Hosted runner allocation is BLOCKED before job execution. |
| Production release and physical S24 | BLOCKED / UNVERIFIED | No production-signed release was made; no physical Galaxy S24 runtime test was performed. |

The sections below preserve earlier handover notes. Treat this checkpoint and `PROJECT_STATUS.md` as the current status.

Earlier snapshot: hosted run 20 established a startup smoke on an Android Emulator. It predates the expanded FrameCheck run and current external-workflow changes described above.

## Historical evidence-based status (earlier snapshot)

| Capability                                           | Status          | Evidence / limitation                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Android debug APK build                              | PARTIAL         | [Run 20](https://github.com/greentube83-jpg/Emulator-/actions/runs/48941825459), source `21dde193652ef6c3b1497d402f160ffcc2f453b2`, built and uploaded a debug APK. The report records SHA-256 `96b5587e33da77a0cc0359368a6303a63e4da76947c8de8d354eb2da0a09603a`, but the APK artifact archive download ended with `unexpected EOF`; this APK hash has not been independently recomputed. A debug build is not a production release. |
| Emulator install, launch and rendered startup smoke  | REAL + VERIFIED | Run 20 booted API 35 x86_64 (`sdk_gphone64_x86_64`, 1080×1920, density 420), installed the APK, observed its process after 30 seconds, and retained its activity/UI/screenshot/logcat. The screenshot and hierarchy show the rendered FrameCheck interface, not the earlier React Native redbox.                                                                                                                                      |
| Evidence integrity                                   | REAL + VERIFIED | Independently recomputed install-log, activity-dump, UI-hierarchy, screenshot and logcat SHA-256 values match run 20's report. APK digest remains report-only pending a successful artifact download. The report scope is `install-launch-smoke-only`.                                                                                                                                                                                |
| Hosted TypeScript, unit tests, lint and APK workflow | REAL + VERIFIED | All run 20 hosted steps concluded successfully, including TypeScript, unit tests, lint, prebuild, APK build, emulator smoke and artifact upload. Current local checks before this in-tree test-harness change passed `pnpm check`, `pnpm test` (53 passed, 2 skipped), `pnpm lint`, Python/shell syntax, targeted formatting and diff checks; the real MariaDB integration test also passed.                                          |
| Public Actions status rendered in app                | REAL + VERIFIED | Run 20's captured app screen displayed its run ID, commit and `IN_PROGRESS` status from the public GitHub Actions status request at capture time. This is not external-agent dispatch or a production API deployment.                                                                                                                                                                                                                 |
| Agent bearer authentication and MCP                  | PARTIAL         | Hashed token registry, named scopes, constant-time digest comparison, process-local rate limiting, REST and stateless Streamable HTTP MCP exist. Durable identity/session lifecycle, distributed limiting, deployment credentials and external-agent dispatch remain unverified.                                                                                                                                                      |
| Agent build dispatch/status/artifact access          | PARTIAL         | Allowlisted GitHub Actions dispatch, exact-run status, metadata and verified download redirect are implemented. The external workflow now has a generic APK install/launch smoke path with package/activity discovery and retained evidence, but no live dispatch through a configured deployed external-agent API has been demonstrated.                                                                                     |
| Durable build request ledger                         | PARTIAL         | MySQL-backed task records and agent-filtered reads are implemented and pushed in `21dde19`. A checked-in Drizzle migration was applied to local MariaDB and a real integration test verified create/read/update and cross-agent isolation. Production DB, durable queues/workers, cancellation, webhooks and coordination remain absent.                                                                                              |
| Functional Android QA and autonomous repair          | PARTIAL         | The emulator script now contains Sample Test navigation, a three-stage graphics benchmark and a force-stop/relaunch persisted-report check, with retained UI/screenshot evidence. This expanded flow has **not yet been run in a hosted workflow**; run 20 predates it. Autonomous defect diagnosis, repair and retest are not implemented.                                                                                           |
| Signed release and publication                       | PARTIAL         | An approval-gated workflow now fail-closes when protected Android signing secrets are absent, builds signed APK/AAB artifacts, records checksums, and can publish an approved GitHub Release. Protected secrets, environment reviewers, and a successful hosted release run are not configured or verified.                                                                                                         |
| Physical Galaxy S24 verification                     | BLOCKED         | No handset or device bridge is connected. Emulator output does not establish S24 compatibility, rendering/performance, thermals or battery behavior.                                                                                                                                                                                                                                                                                  |
| External Android project workflow trust boundary     | UNVERIFIED      | Workflow now resolves a full source SHA before Gradle, runs external build logic as an unprivileged user with no persisted checkout credentials, secrets, or Gradle cache, and validates bounded APK/AAB transfers in a fresh job. Local security regression tests are the available evidence. Hosted-run verification is **BLOCKED until runner allocation works**; this change has not been dispatched. |

Run 20's evidence artifact is `android-emulator-evidence-48941825459` (artifact ID `16603865637`); its APK artifact is `android-debug-apk-48941825459` (artifact ID `16603955369`). GitHub Actions emitted non-failing maintenance warnings: checkout@v4, setup-java@v4, setup-node@v4 and upload-artifact@v4 were forced from Node.js 20 to Node.js 24; setup-java@v4 is deprecated in favor of v5.

See [detailed status and run evidence](PROJECT_STATUS.md), [REST/MCP configuration and contract](docs-agent-api.md), [generic Android build guide](docs-external-android-pipeline.md), and the [acceptance roadmap](TODO.md).

## Run the project

Use Node.js 22 and enable pnpm with `corepack enable`. Install with `pnpm install --frozen-lockfile`; run `pnpm check`, `pnpm test`, `pnpm test:ui`, and `pnpm lint`. Start the app and API with `pnpm dev`: the Expo web preview is on port 8081, and port 3000 also proxies the web preview while serving `/api`. To run a production web build and API together, use `pnpm build && pnpm start` (port 3000 by default). Native clients that need the API should set `EXPO_PUBLIC_API_BASE_URL` to a reachable API origin; web requests use the current origin by default. GitHub Actions prebuilds the Expo Android project, configures the generated debug variant to embed JavaScript, builds the APK and uses an API 35 x86_64 emulator. The in-tree emulator script now taps through the FrameCheck sample benchmark and verifies the saved report after restart; run 20 used the previous startup-only script, so this functional flow still needs hosted evidence. The evidence report starts in a non-success state and an emulator startup timeout is not an application pass.

The external build workflow is manually dispatched through **Actions → External Android Project Pipeline**. A trusted resolver validates the public GitHub URL/ref and captures its full commit SHA before any Gradle code runs. The separate build job checks out the trusted helper without persisted credentials, uses only read-only repository token permissions, no platform secrets, no Gradle cache, and runs the external project as an unprivileged user with a clean environment. The checked-out workflow workspace is read-only to that user. Only up to eight regular APK/AAB candidates (256 MiB each, 512 MiB total) and a small provenance manifest are transferred. A fresh validator job checks paths, symlinks, file counts/sizes, hashes, run/attempt, workflow SHA, normalized source repository/ref, and source SHA before any optional smoke; it runs only the platform's trusted APK smoke script, never scripts from the external project. The fixed report artifact is `external-android-report-${run_id}` and records the workflow/run identity, resolved source identity, requested Gradle tasks, and each validated filename, byte count, and SHA-256. If source resolution fails, the resolver uploads the same artifact with null source identity fields, the requested values separately, and `BLOCKED` status. Hosted-run verification for these controls is **BLOCKED until runner allocation works**. If `emulator_smoke` is enabled, the smoke is generic install/launch only and does not claim app-specific QA, split-APK support, or physical-device verification; APK package/activity strings are restricted to safe identifier formats before `adb shell`, and both the smoke step and final report must pass for the overall result to pass.

The **Approved Android Release** workflow requires the `release-approval` environment and protected `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD` secrets. It refuses to build without them, generates both APK and AAB outputs, records checksums, and only publishes when the manual `publish_release` input is enabled after environment approval. The workflow is implemented but has not been run with real signing credentials in this session.

### Real MySQL/MariaDB task-store check

The durable agent-build ledger requires `DATABASE_URL` pointing to a MySQL-compatible database and the checked-in Drizzle migrations applied with `pnpm exec drizzle-kit migrate`. To explicitly run the real-database integration test, set `PLATFORM_TEST_DATABASE_URL` to a migrated, isolated test database URL. Without that variable, Vitest skips only the database integration suite; it does not pretend that the mocks exercise persistence. Never point this destructive test at production data.

## S24 reference versus measurement

The FrameCheck profile retains the requested Galaxy S24 reference: 6.2-inch 1080 × 2340 adaptive 1–120 Hz display, Exynos 2400/Xclipse 940 (international variant), and 8 GB RAM. These are reference targets only. This app cannot replace a device's display, chipset, battery, cameras, thermal behavior or OS-update support. No S24 hardware result is claimed without evidence from an attached S24.

## Next engineering milestones

1. Run the expanded app-specific emulator workflow on its exact pushed commit; verify all three measured stages, restart persistence and retained evidence. Then add recoverable failure analysis, permanent root-cause repair and verified retest.
2. Deploy the API with a production MySQL database and managed secrets; demonstrate a separately authenticated external agent dispatching, polling and retrieving retained artifacts.
3. Add durable queue/worker semantics, cancellation, webhooks, audit history, agent coordination, registration and revocation.
4. Implement isolated workspaces and signed APK/AAB release generation with enforced human approval and publication policy.
5. Add an authorized physical-device bridge and verify the target Galaxy S24 on actual hardware.


## Emulator navigation failure investigation (2026-12-13)

- **REAL + VERIFIED:** Hosted run [49031995317](https://github.com/greentube83-jpg/Emulator-/actions/runs/49031995317) built an APK, booted Android API 35 (`sdk_gphone64_x86_64`), installed the APK, kept the app process alive after 30 seconds, found its activity, and captured a valid startup screenshot and UI hierarchy.
- **PARTIAL:** The retained report identifies the failure phase as `sample-tab-navigation`. The post-tap hierarchy still shows the Platform tab selected and the Sample Test tab unselected. The benchmark screen's required `START FULL SUITE` control is therefore absent. This is an actual UI-navigation test failure, not an emulator boot failure.
- The evidence artifact is `android-emulator-evidence-49031995317` (artifact ID `16642605424`). Its `report.json` records source commit `38b90d541a022fd42aec5814ac43f2a21d0e1f86`, API 35, and the exact failing phase. The screenshot confirms the app's Platform screen rendered.
- The separate earlier run [49020967289](https://github.com/greentube83-jpg/Emulator-/actions/runs/49020967289) failed before build because `setup-node` tried to initialise pnpm caching before pnpm was on PATH. The current workflow has `package-manager-cache: false` before `corepack enable`; that bootstrap defect is addressed in the workflow definition.
- **UNVERIFIED:** The cause of the tab not changing has not yet been isolated to the app's navigation implementation versus coordinate-based automation. The smoke script has been hardened to retry at the Sample Test tab's icon and label centers and retain visible UI text on failure. This is a test-harness improvement, not proof that navigation is fixed.
- Latest script commit: `aef9ad429a50e15921443c4b00b34ef023a3de71`. No new branch was created.
- Next gate: rerun the main workflow and inspect the new artifact. A successful tab switch must be followed by all three measured benchmark stages and a saved-report reload after force-stop/relaunch. Physical Galaxy S24 testing remains separate.


## Dropbox UI navigation patch applied (2026-12-13)

- **REAL + VERIFIED:** Applied the supplied `ui-navigation.patch` to `main`. The patch matched the current smoke-script navigation section.
- Added `scripts/ui_navigate.py`: waits for the tab label, targets its nearest clickable tab-sized ancestor, tries distinct tap points, polls for the destination marker, and records each attempt and selected-state observation in `navigation-attempts.json`. It saves the hierarchy that contains `START FULL SUITE` as `benchmark-ready.xml`.
- Updated `scripts/android-emulator-smoke.sh` to call the helper and report navigation failure with the diagnostic artifact name instead of failing immediately because a stale Sample Test node disappeared.
- **UNVERIFIED:** Hosted emulator rerun and full benchmark/restart acceptance have not yet passed with this change. This is a test-harness improvement, not proof the app's navigation or benchmark is fixed.
- Commits on `main`: script `4200e94da87861a69a5bbe1d0d8ec4586ff1bab3`; helper `13c83ef273c8616b68349c30c6375a2b845532b2`. No branch created.
- Next gate: inspect the new workflow run and its evidence artifact; verify tab navigation, all three measured benchmark stages, and saved-report reload after force-stop/relaunch.
