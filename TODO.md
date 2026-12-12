# Emulator- — Implementation Roadmap

Statuses describe only evidence currently present. A workflow green check, APK compilation, emulator startup smoke and functional app success are distinct claims. Full acceptance requires an external agent to improve an Android project, operate it through tests, repair/retest a failure, and produce an approval-gated signed release with evidence.

## Milestone 1 — Build and emulator evidence

- [x] GitHub Actions runs TypeScript checks, unit tests, lint, Expo Android prebuild and a debug APK build.
- [x] Workflow targets an Android Emulator and captures install, process, activity, UI hierarchy, screenshot, logcat, metadata and checksums.
- [x] Run 18 exposed the missing-bundle redbox; preserve that as a documented real failure rather than concealing it.
- [x] Generated debug variant now embeds JavaScript; the strengthened smoke checks known React Native redbox/bundle-error surfaces.
- [x] Run 19 verified APK install, launch, 30-second process presence, foreground app, startup-surface validation and retained evidence on API 35 x86_64.
- [x] Independently recompute run 19's APK, install-log, activity-dump, UI-hierarchy, screenshot and logcat hashes against its JSON report.
- [ ] Add app-specific functional UIAutomator/instrumentation tests for user-visible workflows, persistence and restart behavior.
- [ ] Verify the sample application's network-dependent GitHub status card with a real reachable status API; run 19's screenshot showed that status as unavailable.

## Milestone 2 — Operator and discovery surfaces

- [x] Mobile Platform screen reads latest public GitHub Actions run and links to source/run.
- [x] Read-only REST endpoint exposes capability states and latest public workflow-run metadata.
- [x] Public documentation distinguishes implemented, partial, missing and blocked features.
- [ ] Operator screen for detailed build history, per-step logs, artifact listing, report and evidence preview.

## Milestone 3 — Authenticated external-agent control and persistence

- [x] Static hashed bearer-token registry, constant-time digest matching, and per-token named scopes in API code.
- [x] Bounded per-agent fixed-window request limiting is enforced across REST and MCP in one process.
- [x] REST endpoints for allowlisted GitHub workflow dispatch, exact run status, artifact metadata and run-verified artifact download redirects.
- [x] Repository allowlist, Gradle task/ref validation, exact-run artifact membership/expiry checks, and bounded process-local agent throttling.
- [x] API setup/contract/examples documented in `docs-agent-api.md`.
- [x] Added a Drizzle/MySQL task ledger and migration with request ownership, dispatch inputs, lifecycle state and GitHub run metadata.
- [x] REST and MCP require the authenticated agent identity when reading task state or artifacts; cross-agent reads return not found.
- [x] Real MariaDB integration verified create/read/update and per-agent isolation after applying the checked-in migrations.
- [ ] Configure a production MySQL database, backups, migration deployment and monitored HTTPS API. Local MariaDB evidence is not production deployment evidence.
- [ ] Production agent registration, durable sessions, credential lifecycle/revocation, distributed throttling and durable audit logging.
- [ ] Durable task queues/workers, cancellation, progress/event delivery and retry/reconciliation semantics.
- [ ] Live external-agent dispatch/status/artifact download through a deployed server with configured secrets.
- [ ] Webhook delivery and agent-to-agent coordination.

## Milestone 4 — MCP and interactive QA

- [x] Authenticated stateless MCP transport with capability discovery and scope-filtered tools.
- [x] MCP tools for allowlisted build dispatch, exact/latest status, and artifact metadata with an authorized REST download path.
- [ ] MCP tools for logs, screenshots, full evidence retrieval, interactive runtime controls and durable job/session operations.
- [ ] UIAutomator/Espresso or Appium flows for navigation, touch/text entry and end-user workflows.
- [ ] Crash/ANR analysis, persistence/restart assertions, regression comparison, and evidence-backed diagnosis/repair/retest loops.
- [ ] Demonstrate a functional emulator run against a usable app build; run 19 is startup-only and does not satisfy this item.

## Milestone 5 — Release and physical-device validation

- [ ] Signed release APK/AAB pipeline with signing secrets isolated from source and public logs.
- [ ] Human approval gate before release publication; enforce configured policy in code.
- [ ] Artifact provenance/reproducibility, dependency verification and release validation.
- [ ] Optional authorized physical-device bridge for ADB and handset-specific results.
- [ ] Verify the target Samsung Galaxy S24 on real hardware; emulator results are not a substitute.

## Last verified evidence

- [Run 19](https://github.com/greentube83-jpg/Emulator-/actions/runs/48939605727), source commit `fc1cc284ebf446239c85aa8f61e7583b7d83e0bd`, completed with success across TypeScript, unit tests, lint, prebuild, self-contained debug APK preparation/build, emulator install/launch and artifact upload. The screenshot shows FrameCheck's rendered interface; the report explicitly limits the outcome to `install-launch-smoke-only`. APK SHA-256: `57771a5d5af6cb02b2378a55f9178c4144c433553af7159164e30cecf8929db2`; screenshot SHA-256: `3ed9c0ce1dadb9c0f7b42fc845bbb02dca8c78df3d94468500d880dacef6fe8e`. All six report hashes matched independently recomputed evidence hashes. The screenshot's GitHub status card displayed a network-unavailable message.
- [Run 18](https://github.com/greentube83-jpg/Emulator-/actions/runs/48936388208), source `15a134c3c6c6320d74f153ce167f35d1b87ac093`, booted API 35 x86_64 and installed/launched a 197,334,536-byte debug APK. Its old report incorrectly passed despite the “Unable to load script” redbox. Run 19 verifies the targeted JS-bundle startup correction.
- Real local persistence test: MariaDB 10.11.14; checked-in migrations applied; one integration test passed task create/read/update and cross-agent isolation. This test is separate from unit mocks and does not imply a production DB exists.
- Runs 8, 9 and 11 built or attempted the platform APK but failed before successful install because the hosted emulator timed out. Run 11 retained no artifacts.
- [Run 16](https://github.com/greentube83-jpg/Emulator-/actions/runs/48934934832), commit `d4cadc5`, booted the emulator but its old inline install script passed an empty APK argument because assignments did not persist between action shells.
- [Run 17](https://github.com/greentube83-jpg/Emulator-/actions/runs/48935596983), commit `74718d8`, was cancelled after a later push superseded it.

## Preserved sample app

FrameCheck remains the sample target application, not an emulator or cross-app controller. Run 19 proves its application surface renders after installation; it does not test sample functionality or performance, operate UI flows, exercise the status service successfully, or prove Galaxy S24 behavior.
