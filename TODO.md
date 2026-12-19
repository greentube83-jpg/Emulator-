# FrameCheck — ToDo

- [x] **Galaxy-class device and renderer identity** — Detect and display the phone’s device and graphics details; show manufacturer/model/model identifier and available graphics renderer/version strings, and leave unavailable values explicitly unknown rather than labeling a different device Galaxy S24.
- [x] **Repeatable GPU/rendering workload** — Run repeatable GPU and rendering scenes to assess visual performance; expose a deterministic, timed fill/geometry workload and report values measured during the device run, not fabricated examples.
- [x] **Animation smoothness workload** — Test animation smoothness under repeatable workloads; exercise the selected on-device rendering/animation stages, capture frame intervals, and summarize average FPS, frame-time percentiles, and slow-frame share.
- [x] **Interactive 3D avatar scene** — Run an interactive 3D scene test; rotate or otherwise interact with a lit 3D scene containing the fictional photorealistic avatar visual target and report measured frames while it renders.
- [x] **Per-stage measured performance** — Show measured frame-performance results for each test; identify each measured stage, duration, collected sample count, FPS and frame-time/jank figures, and visibly distinguish missing/native-only metrics from Web Preview values.
- [x] **Run summary and device conditions** — Present a clear summary of each test run; show status, handset/renderer identity when available, stage outcomes, run timestamp/duration, and a brief reminder that temperature, refresh-rate and power conditions affect comparisons.
- [x] **App launch identity and diagnostics** — Apply the Thermal Glass design and a distinct Android launcher identity while keeping the Expo starter stack; pass project TypeScript diagnostics, targeted metric tests, and any applicable build/config checks. Clearly disclose that the first version tests FrameCheck's own workload and is not a generic cross-app emulator/controller.
# Emulator- — Implementation Roadmap

Statuses describe only evidence currently present. A workflow green check, APK compilation, emulator startup smoke and functional app success are distinct claims. Full acceptance requires an external agent to improve an Android project, operate it through tests, repair/retest a failure, and produce an approval-gated signed release with evidence.

## Milestone 1 — Build and emulator evidence

- [x] GitHub Actions runs TypeScript checks, unit tests, lint, Expo Android prebuild and a debug APK build.
- [x] Workflow targets an Android Emulator and captures install, process, activity, UI hierarchy, screenshot, logcat, metadata and checksums.
- [x] Run 18 exposed the missing-bundle redbox; preserve that as a documented real failure rather than concealing it.
- [x] Generated debug variant embeds JavaScript; the smoke checks known React Native redbox/bundle-error surfaces.
- [x] Run 20 verified APK install, launch, 30-second process presence, activity, startup-surface validation and retained evidence on API 35 x86_64.
- [x] Independently recompute run 20's install-log, activity-dump, UI-hierarchy, screenshot and logcat hashes against its JSON report.
- [ ] Download run 20's APK artifact successfully and independently recompute its reported APK SHA-256; previous archive download ended with `unexpected EOF`.
- [x] Extend the emulator script to tap Sample Test, run the GPU/motion/3D suite, check non-zero frame samples, capture per-state UI/screenshots and verify the saved result reloads after force-stop/relaunch.
- [ ] Run the expanded script on a hosted emulator and inspect its real output; run 20 predates these functional assertions.
- [ ] Add crash diagnosis, root-cause source correction and functional regression retest around a genuine failing app case.
- [x] Run 20's rendered app fetched the public GitHub Actions status and showed its own run as `IN_PROGRESS` at capture time.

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
- [x] Add a Drizzle/MySQL task ledger and migration with request ownership, dispatch inputs, lifecycle state and GitHub run metadata; commit `21dde193` is pushed to `main`.
- [x] REST and MCP require the authenticated agent identity when reading task state or artifacts; cross-agent reads return not found.
- [x] Real MariaDB integration verified create/read/update and case-sensitive per-agent isolation after applying the checked-in migrations.
- [ ] Configure a production MySQL database, backups, migration deployment and monitored HTTPS API. Local MariaDB evidence is not production deployment evidence.
- [ ] Production agent registration, durable sessions, credential lifecycle/revocation, distributed throttling and durable audit logging.
- [ ] Durable task queues/workers, cancellation, progress/event delivery and retry/reconciliation semantics.
- [ ] Live external-agent dispatch/status/artifact download through a deployed server with configured secrets.
- [ ] Webhook delivery and agent-to-agent coordination.

## Milestone 4 — MCP and interactive QA

- [x] Authenticated stateless MCP transport with capability discovery and scope-filtered tools.
- [x] MCP tools for allowlisted build dispatch, exact/latest status, and artifact metadata with an authorized REST download path.
- [ ] MCP tools for logs, screenshots, full evidence retrieval, interactive runtime controls and durable job/session operations.
- [x] Add a sample-specific UIAutomator/ADB flow for navigation, benchmark action, three measured rendering stages and persisted-report restart validation.
- [ ] Verify that functional flow with retained artifacts from a hosted run; startup-only run 20 does not satisfy this item.
- [ ] Add generic workflow declarations or instrumentation adapters for arbitrary multi-module Android apps and additional touch/text/scroll/permission/device-control scenarios.
- [ ] Crash/ANR diagnosis, evidence-backed repair/retest loop, regression comparison and QA-role coordination.

## Milestone 5 — Release and physical-device validation

- [ ] Signed release APK/AAB pipeline with signing secrets isolated from source and public logs.
- [ ] Human approval gate before release publication; enforce configured policy in code.
- [ ] Artifact provenance/reproducibility, dependency verification and release validation.
- [ ] Optional authorized physical-device bridge for ADB and handset-specific results.
- [ ] Verify the target Samsung Galaxy S24 on real hardware; emulator results are not a substitute.

## Last verified evidence

- [Run 20](https://github.com/greentube83-jpg/Emulator-/actions/runs/48941825459), source commit `21dde193652ef6c3b1497d402f160ffcc2f453b2`, completed successfully across TypeScript, unit tests, lint, prebuild, self-contained debug APK preparation/build, emulator install/launch and artifact upload. Its report explicitly says `install-launch-smoke-only`; the screenshot shows FrameCheck's rendered platform screen, and run 20 did not operate the Sample Test screen. The API 35 emulator was `sdk_gphone64_x86_64` at 1080×1920 and density 420. Independently checked matching evidence hashes: install `781a31c82430c97897af612ece5e0ca2205e301cb5ff121ce2660541ea5182c7`; activity `ed06ec26d32a454ea8c9131930c927c29786ca74477c021d4318079cd78cd6e5`; hierarchy `e58f51313a740f0e1022bd105660fa85a804f8eea40ef31a783303234e6410c8`; screenshot `6e3b1d635a87501d1b7efdada504e59ada8efd139be8e18241c49e06a7100600`; logcat `d0bfa716aa8c7d95c7dd94308573e1ff7b12eaec31f535a33122073cd7a1e2e0`. Reported APK SHA-256 `96b5587e33da77a0cc0359368a6303a63e4da76947c8de8d354eb2da0a09603a` is not independently verified because archive download ended with `unexpected EOF`.
- GitHub emitted non-failing run 20 maintenance warnings: checkout@v4/setup-java@v4/setup-node@v4/upload-artifact@v4 were forced from Node.js 20 to Node.js 24; setup-java@v4 is deprecated in favor of v5.
- [Run 19](https://github.com/greentube83-jpg/Emulator-/actions/runs/48939605727), source `fc1cc284ebf446239c85aa8f61e7583b7d83e0bd`, also passed startup smoke and had all six report hashes independently verified. Its screenshot's GitHub status card was unavailable.
- [Run 18](https://github.com/greentube83-jpg/Emulator-/actions/runs/48936388208), source `15a134c3c6c6320d74f153ce167f35d1b87ac093`, booted API 35 x86_64 and installed/launched a debug APK whose screen showed the “Unable to load script” redbox. Its old report incorrectly passed; run 19's bundled-JS correction addressed that failure mode.
- Real local persistence test: MariaDB 10.11.14; checked-in migrations applied; one integration test passed task create/read/update and case-sensitive cross-agent isolation. This is separate from unit mocks and does not imply production DB deployment.
- Runs 8, 9 and 11 built or attempted the platform APK but failed before successful install because the hosted emulator timed out. Run 11 retained no artifacts.
- [Run 16](https://github.com/greentube83-jpg/Emulator-/actions/runs/48934934832), commit `d4cadc5`, booted the emulator but its old inline install script passed an empty APK argument because assignments did not persist between action shells.
- [Run 17](https://github.com/greentube83-jpg/Emulator-/actions/runs/48935596983), commit `74718d8`, was cancelled after a later push superseded it.

## Preserved sample app

FrameCheck remains the sample target application, not a generic cross-app controller. Run 20 proves its startup surface renders after installation; it does not verify benchmark actions, functional workflows, actual S24 behavior or autonomous repair. The new test harness must pass on a subsequent hosted run before its functional assertions are considered verified.
