# Emulator- — Implementation Roadmap

Statuses describe only work present in the repository. A CI build passing is not evidence of full runtime QA; emulator evidence is not physical-device verification.

## Milestone 1 — Build and emulator evidence

- [x] GitHub Actions workflow builds the Android debug APK.
- [x] TypeScript checks, unit tests, and lint run before APK generation.
- [x] Workflow targets an Android Emulator with x86_64 APK support.
- [x] Workflow contains an install/launch/process/logcat/evidence step.
- [ ] Verify that step completes on a hosted emulator after boot-timeout remediation; runs 8 and 9 both failed with `Timeout waiting for emulator to boot`.
- [ ] Verify a real APK and evidence artifact exist for a successful exact-commit run; run 8 produced neither, and run 9's artifact API returned zero artifacts.

## Milestone 2 — Operator and discovery surfaces

- [x] Mobile Platform screen reads the latest public GitHub Actions run and links to source/run.
- [x] Read-only REST endpoint exposes capability states.
- [x] Read-only REST endpoint exposes latest public workflow-run metadata.
- [x] Public documentation distinguishes implemented, partial, and missing features.
- [ ] Operator screen for detailed build history, per-step logs, artifact listing, and evidence preview.

## Milestone 3 — Authenticated external-agent control

- [x] Static hashed bearer-token registry, constant-time digest matching, and per-token named scopes in API code.
- [ ] Production agent registration/session database, credential lifecycle/revocation, audit logging, and rate limits.
- [x] REST API code for allowlisted GitHub workflow dispatch, exact run status, artifact metadata, and run-verified artifact download redirects; requires server-side secrets and has not been end-to-end verified.
- [ ] Live verification of an authenticated artifact redirect and retained evidence retrieval.
- [ ] Persistent job/task records and event/webhook lifecycle updates.
- [ ] Rate limiting, audit log, branch allowlist, bounded artifact access, and request validation.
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
- [Run 11](https://github.com/greentube83-jpg/Emulator-/actions/runs/48932166924) for commit `12eef676` had successfully built the APK but remained in `Install, launch, and capture evidence on Android Emulator` at the 2026-12-12 05:06 UTC check; no runtime result is inferred.
- Runs 12 and 13 were cancelled after later pushes superseded their queue slots. Their exact run links are recorded in `PROJECT_STATUS.md`; the explicit KVM udev setup from the later workflow commit remains in the workflow.
- [Run 15](https://github.com/greentube83-jpg/Emulator-/actions/runs/48934393105) for commit `47f4f32` was pending at the 2026-12-12 05:06 UTC check. Later pushes may supersede this queued run; use the live Actions page for current status. Success is not claimed until the emulator boots, installs/launches the APK, and uploads evidence.
- The generic external-project workflow's multiline Gradle-task YAML was corrected; targeted Prettier parsing passes, but its GitHub runtime behavior has not been independently exercised.

## Preserved sample app

The existing FrameCheck workload remains as the sample target application. It is not itself an emulator or a cross-app controller. Keep that distinction in UI and reports.
