# Emulator- — Implementation Roadmap

Statuses describe only work present in the repository. A CI build passing is not evidence of full runtime QA; emulator evidence is not physical-device verification.

## Milestone 1 — Build and emulator evidence

- [x] GitHub Actions workflow builds the Android debug APK.
- [x] TypeScript checks, unit tests, and lint run before APK generation.
- [x] Workflow targets an Android Emulator with x86_64 APK support.
- [x] Workflow contains an install/launch/process/logcat/evidence step.
- [x] Workflow prewrites a `BLOCKED` JSON report with `testOutcome: NOT_STARTED`; the started smoke script records device metadata, checks, and evidence hashes. Hosted execution is not yet verified; shell and embedded-Python syntax checks passed locally.
- [ ] Verify that step completes on a hosted emulator after boot-timeout remediation; runs 8, 9 and 11 failed with `Timeout waiting for emulator to boot`. Run 16 remained in progress and run 17 pending at the 2026-12-12 05:27 UTC check.
- [ ] Verify a real APK and evidence artifact exist for a successful exact-commit run; run 11's artifact API returned zero artifacts and its install/launch step did not pass.

## Milestone 2 — Operator and discovery surfaces

- [x] Mobile Platform screen reads the latest public GitHub Actions run and links to source/run.
- [x] Read-only REST endpoint exposes capability states.
- [x] Read-only REST endpoint exposes latest public workflow-run metadata.
- [x] Public documentation distinguishes implemented, partial, and missing features.
- [ ] Operator screen for detailed build history, per-step logs, artifact listing, and evidence preview.

## Milestone 3 — Authenticated external-agent control

- [x] Static hashed bearer-token registry, constant-time digest matching, and per-token named scopes in API code.
- [ ] Production agent registration/session database, credential lifecycle/revocation, and durable audit logging.
- [x] Bounded per-agent fixed-window request limiting is enforced across REST and MCP in a single process.
- [ ] Add shared/distributed limits and edge-level throttling for unauthenticated traffic; current counters reset on restart and do not coordinate across replicas.
- [x] REST API code for allowlisted GitHub workflow dispatch, exact run status, artifact metadata, and run-verified artifact download redirects; requires server-side secrets and has not been end-to-end verified.
- [ ] Live verification of an authenticated artifact redirect and retained evidence retrieval.
- [ ] Persistent job/task records and event/webhook lifecycle updates.
- [x] Repository allowlist, Gradle task/ref validation, exact-run artifact membership/expiry checks, and bounded process-local agent throttling.
- [ ] Durable audit log, branch-level allowlist, and shared/distributed or edge-level rate limiting.
- [x] API setup/contract/examples documented in `docs-agent-api.md` (contract remains limited to current endpoints).

## Milestone 4 — MCP and interactive QA

- [x] Authenticated stateless MCP transport with capability discovery and scope-filtered tool listing.
- [x] MCP tools for allowlisted build dispatch, exact/latest status, artifact metadata, and an `artifacts:read`-gated REST download path.
- [ ] MCP tools for logs, screenshots, full evidence retrieval, interactive runtime controls, and durable job/session operations.
- [ ] UI Automator/Espresso or Appium flows for navigation and interaction, beyond install/start smoke checks.
- [ ] Capture and review screenshots, accessibility hierarchy, crash traces, and ANRs for every test run.
- [ ] Regression comparison across source commits and test artifacts.

## Milestone 5 — Release and physical-device validation

- [ ] Signed release APK/AAB pipeline with signing secrets isolated from source and public logs.
- [ ] Human approval gate before public release publication.
- [ ] Optional authorized physical-device bridge for ADB and handset-specific results.
- [ ] Explicit evidence labels for emulator-only and actual physical-device results.

## Last known verification

- Run 8 (`5db6161`) built the debug APK but failed because the hosted emulator timed out while booting; install/launch did not execute.
- [Run 9](https://github.com/greentube83-jpg/Emulator-/actions/runs/48896133719) (`cb251c3`) adds a 20-minute emulator boot timeout and more CPU/RAM; GitHub's check annotation identifies `Timeout waiting for emulator to boot`, and the artifact API returned zero artifacts. Install/launch did not pass.
- [Run 11](https://github.com/greentube83-jpg/Emulator-/actions/runs/48932166924) for commit `12eef676` completed with failure: APK build passed, emulator boot timed out, ADB repeatedly reported `emulator-5554` not found, and the run artifact API returned zero artifacts.
- Runs 12 through 15 were cancelled after later pushes superseded them. Their exact links are recorded in `PROJECT_STATUS.md`; the explicit KVM udev setup is present in the workflow but not yet verified as a boot fix.
- [Run 16](https://github.com/greentube83-jpg/Emulator-/actions/runs/48934934832) for commit `d4cadc5` remained in progress at 2026-12-12 05:27 UTC; APK build had started but KVM/emulator results were not yet available.
- [Run 17](https://github.com/greentube83-jpg/Emulator-/actions/runs/48935596983) for commit `74718d8` was pending at 2026-12-12 05:27 UTC. Success is not claimed until the emulator boots, installs/launches the APK, and uploads evidence.
- The generic external-project workflow's multiline Gradle-task YAML was corrected; targeted Prettier parsing passes, but its GitHub runtime behavior has not been independently exercised.

## Preserved sample app

The existing FrameCheck workload remains as the sample target application. It is not itself an emulator or a cross-app controller. Keep that distinction in UI and reports.
