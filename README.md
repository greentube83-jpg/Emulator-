# Emulator- — Android Engineering Platform (incomplete MVP)

Emulator- is an in-progress Android build and test platform. **It is not the autonomous production system described in the specification.** The status below distinguishes code paths from operational proof; a configured workflow is not a passed test.

## Current evidence-based status

| Capability                             | Status          | Evidence / limitation                                                                                                                                                                                                                                                                       |
| -------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Platform debug APK build               | PARTIAL         | Run 11 built the debug APK, but emulator boot then timed out before installation or launch; compilation is not a runtime pass.                                                                                                                                                              |
| Hosted Android Emulator install/launch | BLOCKED         | Runs 8, 9 and 11 failed with `Timeout waiting for emulator to boot`; run 11's ADB log reports no `emulator-5554` device and its artifact API returned zero artifacts. Run 16 was still in progress and run 17 pending at 2026-12-12 05:27 UTC. No successful runtime evidence is claimed.   |
| Machine-readable smoke evidence        | PARTIAL         | Workflow source prewrites a `BLOCKED` report with `testOutcome: NOT_STARTED` and captures metadata/checksums if the emulator script runs. The collector has not yet executed in hosted Actions and covers startup smoke only, not full functional QA.                                       |
| TypeScript, unit tests, lint           | REAL + VERIFIED | Local checks passed `pnpm check`, lint, tests (52 passed, 1 skipped), shell/embedded-Python syntax, targeted Prettier, and `git diff --check`. Hosted Android execution of the new collector is not yet verified. Whole-repository Prettier still flags unrelated existing files.           |
| Agent bearer authentication            | PARTIAL         | SHA-256 token-hash registry, constant-time digest comparison, named scopes, and a bounded process-local REST/MCP rate limiter are implemented. No production token registry is configured; registration, durable sessions, distributed revocation/limits, and audit sink remain absent.     |
| Agent build dispatch/status            | PARTIAL         | Requires `PLATFORM_AGENT_TOKENS_JSON`, `PLATFORM_GITHUB_ACTIONS_TOKEN`, and `PLATFORM_ALLOWED_REPOSITORIES`. No such live server configuration is present in this repository checkout, so end-to-end dispatch is not verified.                                                              |
| Agent artifact metadata/download       | PARTIAL         | Metadata includes a `downloadPath`; the scoped endpoint verifies run membership and redirects to a short-lived GitHub HTTPS archive URL. Live credentials are not configured here, and artifact bytes are not proxied.                                                                      |
| Generic external Android build         | PARTIAL         | Manually dispatched workflow supports public GitHub repositories, selected ref, and Gradle task names; handles a Gradle wrapper and records source commit/checksum metadata. It does not edit/repair code or install/test external APKs.                                                    |
| MCP interface                          | PARTIAL         | Official stateless Streamable HTTP MCP provides capability discovery, scope-gated build dispatch, exact/latest build status, and artifact metadata with authorized REST download paths. MCP does not stream artifact bytes; durable sessions/events, logs, and runtime tools remain absent. |
| Persistent job database/webhooks       | PARTIAL         | GitHub Actions retains workflow run state; no platform-owned durable orchestration, cancellation, webhook delivery, or agent coordination exists.                                                                                                                                           |
| Remote UI/runtime exploration          | MISSING         | No interactive emulator control, app exploration, regression generation, screen streaming, or remote interaction API.                                                                                                                                                                       |
| Signed release and publication         | MISSING         | No managed signing key, approval policy, release build, or publishing pipeline is configured.                                                                                                                                                                                               |
| Physical Galaxy S24 verification       | BLOCKED         | No S24 is connected. Emulator or web runs are not handset verification.                                                                                                                                                                                                                     |

See [project status and evidence](PROJECT_STATUS.md), [Agent API setup and contract](docs-agent-api.md), [generic build pipeline guide](docs-external-android-pipeline.md), and [TODO roadmap](TODO.md). The app's FrameCheck tab remains a sample workload, not an emulator or cross-app controller.

## Run the project

Install with `pnpm install --frozen-lockfile`; run `pnpm check`, `pnpm test`, and `pnpm lint`. The platform repository workflow on GitHub builds the Expo Android debug APK and attempts an API 35 x86_64 emulator smoke test. If the smoke script is never entered, its report remains `status: BLOCKED` and `testOutcome: NOT_STARTED`; a completed smoke writes `REAL + VERIFIED` only for the explicitly limited startup checks and records evidence hashes. Inspect [GitHub Actions](https://github.com/greentube83-jpg/Emulator-/actions) for the run tied to the exact commit. This does not verify comprehensive functional QA.

The external build workflow is manually dispatched through **Actions → External Android Project Pipeline**. It builds/test tasks and records APK/AAB metadata for public GitHub projects. Its `emulator_smoke` option currently does not perform runtime install/UI interaction; the workflow says this explicitly and must not be reported as runtime verification.

## S24 reference versus measurement

The FrameCheck profile retains the requested Galaxy S24 reference: 6.2-inch 1080 × 2340 adaptive 1–120 Hz display, Exynos 2400/Xclipse 940 (international variant), and 8 GB RAM. These are reference targets only. This application cannot replace a device's display, chipset, battery, cameras, thermal behavior, or OS-update support. No S24 hardware result is claimed without evidence captured on an attached S24.

## Next engineering milestones

1. Complete and verify a hosted emulator boot, APK install, launch, process check, crash/ANR scan, and evidence artifact on the exact source commit.
2. Configure agent secrets in a real HTTPS deployment and prove scoped workflow dispatch/status end to end against an allowlisted test repository.
3. Verify scoped artifact redirects with live credentials; implement audit logging, persistent agent sessions/tasks, and distributed rate limiting.
4. Extend MCP with persistent job/session controls, webhooks and runtime tools only as their backing APIs are implemented.
5. Build safe interactive emulator UI automation and evidence retrieval beyond startup.
6. Add isolated change workspaces/PR workflows, repair loops, signed release approvals/publication, and optional authorized physical-device testing.
