# Emulator- — Implementation Roadmap

Statuses describe only work present in the repository. A CI build passing is not evidence of full runtime QA; emulator evidence is not physical-device verification.

## Milestone 1 — Build and emulator evidence

- [x] GitHub Actions workflow builds the Android debug APK.
- [x] TypeScript checks, unit tests, and lint run before APK generation.
- [x] Workflow targets an Android Emulator with x86_64 APK support.
- [x] Emulator job installs/launches the APK, waits for process/foreground state, and scans logcat for basic crash/ANR patterns.
- [x] CI uploads APK and evidence artifacts with run-specific names.
- [ ] Verify the emulator workflow itself completes successfully after this workflow revision; do not mark it done until GitHub reports success and evidence artifacts exist.

## Milestone 2 — Operator and discovery surfaces

- [x] Mobile Platform screen reads the latest public GitHub Actions run and links to source/run.
- [x] Read-only REST endpoint exposes capability states.
- [x] Read-only REST endpoint exposes latest public workflow-run metadata.
- [x] Public documentation distinguishes implemented, partial, and missing features.
- [ ] Operator screen for detailed build history, per-step logs, artifact listing, and evidence preview.

## Milestone 3 — Authenticated external-agent control

- [ ] Scoped agent identities and revocable credentials with hashed-at-rest token storage.
- [ ] REST API to dispatch authorized build/test workflows, inspect status, and retrieve evidence.
- [ ] Persistent job/task records and event/webhook lifecycle updates.
- [ ] Rate limiting, audit log, branch allowlist, bounded artifact access, and request validation.
- [ ] Documented API schema, examples, and an external agent integration guide.

## Milestone 4 — MCP and interactive QA

- [ ] Authenticated MCP transport and capability/tool discovery.
- [ ] MCP tools for authorized builds, run status, logs, screenshots, and artifacts.
- [ ] UI Automator/Espresso or Appium flows for navigation and interaction, beyond install/start smoke checks.
- [ ] Capture and review screenshots, accessibility hierarchy, crash traces, and ANRs for every test run.
- [ ] Regression comparison across source commits and test artifacts.

## Milestone 5 — Release and physical-device validation

- [ ] Signed release APK/AAB pipeline with signing secrets isolated from source and public logs.
- [ ] Human approval gate before public release publication.
- [ ] Optional authorized physical-device bridge for ADB and handset-specific results.
- [ ] Explicit evidence labels for emulator-only and actual physical-device results.

## Preserved sample app

The existing FrameCheck workload remains as the sample target application. It is not itself an emulator or a cross-app controller. Keep that distinction in UI and reports.
