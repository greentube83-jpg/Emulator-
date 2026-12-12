# Emulator- — Android Engineering Platform (incomplete MVP)

Emulator- is an in-progress Android build and test platform. **It is not the autonomous production system described in the master specification.** The latest hosted run proves the emulator can install and launch the APK, but also exposed that the app itself displayed a React Native JavaScript-bundle error. The workflow's earlier green result was too permissive; the new bundling and redbox-detection correction still needs a fresh hosted run.

## Current evidence-based status

| Capability                                            | Status          | Evidence / limitation                                                                                                                                                                                                                                                            |
| ----------------------------------------------------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Platform Android debug build                          | PARTIAL         | [Run 18](https://github.com/greentube83-jpg/Emulator-/actions/runs/48936388208) built and retained a real APK (SHA-256 `b571a0c9a4409f743fe19f1c63d827995e4eacc034e24deee837421257391e2e`). The APK installs, but the screenshot shows the app's “Unable to load script” redbox. |
| Hosted Android emulator install/launch                | PARTIAL         | API 35 x86_64 emulator booted; `adb install` returned success and the app process/activity were present. The actual UI was not usable, so this is not a functioning-app pass.                                                                                                    |
| Smoke test evidence/report                            | PARTIAL         | Run 18 retained a machine-readable report, installation log, activity dump, hierarchy, screenshot and logcat with matching SHA-256 values. The old report missed the redbox. New code detects bundle/redbox errors and fails the run, but has not yet run in hosted Actions.     |
| TypeScript, unit tests, lint                          | REAL + VERIFIED | Prior code snapshot passed `pnpm check`, tests (52 passed, 1 skipped), lint, shell/Python syntax, targeted Prettier, and `git diff --check`; rerun for the current correction before push.                                                                                       |
| Agent bearer authentication                           | PARTIAL         | Hashed token registry, scopes, constant-time digest comparison and bounded per-agent process-local REST/MCP rate limiting exist. No durable identity/session registry or audit sink is configured.                                                                               |
| Agent build dispatch/status                           | PARTIAL         | Allowlisted GitHub Actions REST/MCP code exists; no live external-agent dispatch is demonstrated because required production credentials and deployment configuration are absent.                                                                                                |
| MCP interface                                         | PARTIAL         | Stateless, scope-filtered capability discovery, build dispatch, status and artifact metadata/download path are present. It does not provide durable sessions/events or runtime-control/evidence tools.                                                                           |
| Persistent jobs, webhook delivery, agent coordination | MISSING         | No platform-owned persistent queue/job store, webhook delivery, audit system or agent-to-agent coordination is implemented.                                                                                                                                                      |
| Interactive UI testing and autonomous repair          | MISSING         | No functional UIAutomator/instrumentation workflows, navigation controls, regression exploration, repair loop or verified retest is implemented.                                                                                                                                 |
| Signed release and publication                        | MISSING         | No managed signing-key path, human approval gate, signed release APK/AAB, or GitHub Release publication workflow exists.                                                                                                                                                         |
| Physical Galaxy S24 verification                      | BLOCKED         | No S24 handset is connected and no device bridge is configured. Emulator evidence does not establish handset compatibility or performance.                                                                                                                                       |

See [detailed project status and run evidence](PROJECT_STATUS.md), [Agent API setup and contract](docs-agent-api.md), [generic external Android build guide](docs-external-android-pipeline.md), and [TODO roadmap](TODO.md).

## Run the project

Install with `pnpm install --frozen-lockfile`; run `pnpm check`, `pnpm test`, and `pnpm lint`. GitHub Actions prebuilds the Expo Android project, adjusts the generated Gradle debug variant to embed JavaScript for a self-contained test APK, builds it, and attempts API 35 x86_64 emulator install/launch smoke checks. A report is initialized to `BLOCKED` / `NOT_STARTED`; if emulator startup is not reached, that is not an application pass. If captured UI/logcat shows a known React Native redbox or bundle error, the smoke must fail and retain a reason plus evidence. Even a passing startup check is not comprehensive functional QA. Inspect the [exact Actions run and artifacts](https://github.com/greentube83-jpg/Emulator-/actions/runs/48936388208) for historic run 18; its screenshot shows the defect described above.

The external build workflow is manually dispatched through **Actions → External Android Project Pipeline**. It builds configured Gradle tasks and records APK/AAB metadata for public GitHub projects. Its `emulator_smoke` option does not perform runtime install/UI interaction; it must not be reported as runtime verification.

## S24 reference versus measurement

The FrameCheck profile retains the requested Galaxy S24 reference: 6.2-inch 1080 × 2340 adaptive 1–120 Hz display, Exynos 2400/Xclipse 940 (international variant), and 8 GB RAM. These are reference targets only. This application cannot replace a device's display, chipset, battery, cameras, thermal behaviour, or OS-update support. No S24 hardware result is claimed without evidence captured on an attached S24.

## Next engineering milestones

1. Verify the generated debug variant embeds JavaScript and the strengthened smoke test rejects the run-18 redbox; then inspect the new screenshot and report from the exact commit.
2. Add genuine app workflows using ADB/UIAutomator or instrumentation, including interaction, persistence/restart, crash analysis, repair and retest.
3. Configure production agent secrets in a real HTTPS deployment and demonstrate scoped dispatch, status and artifact download end to end.
4. Implement durable task/job records, queues, token lifecycle/revocation, audit, webhooks, and coordination with configured persistence.
5. Add isolated change workspaces, approval-gated signing/release publication, and optional authorized physical-device testing.
