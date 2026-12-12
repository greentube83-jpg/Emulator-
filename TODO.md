# Emulator- — Implementation Roadmap

Statuses describe only evidence currently present in the repository. A workflow green check, APK compilation, emulator installation, and functional app success are distinct claims. Do not mark full runtime QA or acceptance complete until the app is operated, tested, repaired, and retested with retained evidence.

## Milestone 1 — Build and emulator evidence

- [x] GitHub Actions runs TypeScript checks, unit tests, lint, Expo Android prebuild, and a debug APK build.
- [x] Workflow targets an Android Emulator with x86_64 APK support and captures install, process, activity, UI hierarchy, screenshot, logcat, metadata and checksums.
- [x] Run 18 booted API 35 x86_64, installed the APK, and captured real evidence artifacts.
- [x] Independently verify the run 18 APK and retained evidence-file SHA-256 hashes against its JSON report.
- [ ] Verify the generated debug APK bundles JavaScript and opens the actual app rather than Metro's “Unable to load script” redbox.
- [ ] Verify the strengthened smoke report fails with `PARTIAL` / `FAILED` and a failure reason when a known startup error or React Native redbox is present.
- [ ] Add app-specific functional UIAutomator/instrumentation tests and verify user-visible workflows, persistence and restart behavior.

## Milestone 2 — Operator and discovery surfaces

- [x] Mobile Platform screen reads the latest public GitHub Actions run and links to source/run.
- [x] Read-only REST endpoint exposes capability states.
- [x] Read-only REST endpoint exposes latest public workflow-run metadata.
- [x] Public documentation distinguishes implemented, partial, missing and blocked features.
- [ ] Operator screen for detailed build history, per-step logs, artifact listing, report and evidence preview.

## Milestone 3 — Authenticated external-agent control

- [x] Static hashed bearer-token registry, constant-time digest matching, and per-token named scopes in API code.
- [x] Bounded per-agent fixed-window request limiting is enforced across REST and MCP in one process.
- [x] REST API code for allowlisted GitHub workflow dispatch, exact run status, artifact metadata, and run-verified artifact download redirects.
- [x] Repository allowlist, Gradle task/ref validation, exact-run artifact membership/expiry checks, and bounded process-local agent throttling.
- [x] API setup/contract/examples documented in `docs-agent-api.md` for current endpoints.
- [ ] Production agent registration, durable sessions, credential lifecycle/revocation, and durable audit logging.
- [ ] Shared/distributed rate limits and edge-level throttling for unauthenticated traffic; current counters reset on restart and do not coordinate across replicas.
- [ ] Live verification of authenticated external-agent dispatch/status and artifact download using deployed server secrets.
- [ ] Persistent job/task records, queues, progress and lifecycle updates.
- [ ] Webhook delivery and agent-to-agent coordination.

## Milestone 4 — MCP and interactive QA

- [x] Authenticated stateless MCP transport with capability discovery and scope-filtered tool listing.
- [x] MCP tools for allowlisted build dispatch, exact/latest status, and artifact metadata with an authorized REST download path.
- [ ] MCP tools for logs, screenshots, full evidence retrieval, interactive runtime controls, and durable job/session operations.
- [ ] UIAutomator/Espresso or Appium flows for navigation, touch/text entry and end-user workflows.
- [ ] Crash/ANR analysis, persistence/restart assertions, regression comparison, and evidence-backed diagnosis/repair/retest loops.
- [ ] Functional emulator operation verified on a usable app build; run 18 exposed a real startup defect and does not satisfy this item.

## Milestone 5 — Release and physical-device validation

- [ ] Signed release APK/AAB pipeline with signing secrets isolated from source and public logs.
- [ ] Human approval gate before release publication; enforce configured policy in code.
- [ ] Artifact provenance/reproducibility, dependency verification and release validation.
- [ ] Optional authorized physical-device bridge for ADB and handset-specific results.
- [ ] Verify the target Samsung Galaxy S24 on real hardware; emulator results are not a substitute.

## Last known verification

- Runs 8, 9 and 11 built or attempted the platform debug APK but failed before successful install because the hosted emulator timed out; run 11's artifact API returned zero artifacts.
- [Run 16](https://github.com/greentube83-jpg/Emulator-/actions/runs/48934934832), commit `d4cadc5`, booted the emulator but its old inline install script passed an empty APK argument: assignment and use ran in separate shells. It failed and is not a runtime pass.
- [Run 17](https://github.com/greentube83-jpg/Emulator-/actions/runs/48935596983), commit `74718d8`, was cancelled after a later push superseded it.
- [Run 18](https://github.com/greentube83-jpg/Emulator-/actions/runs/48936388208), commit `15a134c3c6c6320d74f153ce167f35d1b87ac093`, built a 197,334,536-byte debug APK and successfully installed/launched it on API 35 x86_64. Its report incorrectly said `PASSED`; the real screenshot shows “Unable to load script” because the generated debug variant did not embed the JS bundle. The APK SHA-256 is `b571a0c9a4409f743fe19f1c63d827995e4eacc034e24deee837421257391e2e`; evidence is retained in the run artifacts.
- Current unverified correction: `scripts/prepare-android-smoke-build.py` configures `debuggableVariants = []` in the generated `react {}` Gradle block before build; `scripts/android-emulator-smoke.sh` checks UI hierarchy/logcat for known redbox/bundle errors and emits a failure reason. The cloud sandbox has no Android SDK, so only the hosted workflow can verify the resulting APK/runtime. Do not check these correction items until a new exact-commit Actions run proves them.
- Previous local checks passed `pnpm check`, `pnpm test` (52 passed, 1 skipped), lint, shell/Python syntax, targeted formatting, and `git diff --check`; rerun after the current edits.

## Preserved sample app

FrameCheck remains the sample target application. It is not itself an emulator or a cross-app controller. The run 18 redbox is a real platform build/runtime defect that must be fixed and verified before using this project as evidence of a working sample workload.
