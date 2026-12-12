# Emulator- — Android Engineering Platform (incomplete MVP)

Emulator- is an in-progress Android build and test platform. **It is not the autonomous production system described in the specification.** The status below distinguishes code paths from operational proof; a configured workflow is not a passed test.

## Current evidence-based status

| Capability                             | Status                               | Evidence / limitation                                                                                                                                                                                                                                                       |
| -------------------------------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Platform debug APK build               | PARTIAL                              | GitHub Actions successfully built the APK for commit `5db6161`; latest build outcome must be checked in Actions.                                                                                                                                                            |
| Hosted Android Emulator install/launch | BLOCKED / UNVERIFIED                 | Run 8 failed with `Timeout waiting for emulator to boot`; run 9 with a longer timeout is also marked failed. Its exact failing step could not be retrieved after the public API rate limit. No successful runtime evidence is currently claimed.                            |
| TypeScript, unit tests, lint           | REAL + VERIFIED locally              | Latest local run passed `pnpm lint`, `pnpm check`, and tests (43 passed, 1 skipped). Changed files pass targeted Prettier checks; whole-repository Prettier still flags unrelated existing files.                                                                           |
| Agent bearer authentication            | PARTIAL, code implemented            | SHA-256 token-hash registry, constant-time digest comparison, and named scopes are implemented. No production token registry is configured here; registration UI, durable sessions, distributed revocation, audit sink, and distributed rate limiting are absent.           |
| Agent build dispatch/status            | CONDITIONAL, code implemented        | Requires `PLATFORM_AGENT_TOKENS_JSON`, `PLATFORM_GITHUB_ACTIONS_TOKEN`, and `PLATFORM_ALLOWED_REPOSITORIES`. No such live server configuration is present in this repository checkout, so end-to-end dispatch is not verified.                                              |
| Agent artifact metadata                | CONDITIONAL, metadata only           | Requires configured credentials. Artifact byte download/proxy is not implemented.                                                                                                                                                                                           |
| Generic external Android build         | PARTIAL                              | Manually dispatched workflow supports public GitHub repositories, selected ref, and Gradle task names; handles a Gradle wrapper and records source commit/checksum metadata. It does not edit/repair code or install/test external APKs.                                    |
| MCP interface                          | PARTIAL, protocol integration-tested | Stateless Streamable HTTP endpoint uses the official SDK. An authenticated MCP client integration test lists tools and calls capability discovery. Only capability and latest-build read tools exist; no MCP writes, sessions, server-sent events, or remote runtime tools. |
| Persistent job database/webhooks       | MISSING/PARTIAL                      | GitHub Actions retains workflow run state; no platform-owned durable orchestration, cancellation, webhook delivery, or agent coordination exists.                                                                                                                           |
| Remote UI/runtime exploration          | MISSING                              | No interactive emulator control, app exploration, regression generation, screen streaming, or remote interaction API.                                                                                                                                                       |
| Signed release and publication         | MISSING                              | No managed signing key, approval policy, release build, or publishing pipeline is configured.                                                                                                                                                                               |
| Physical Galaxy S24 verification       | MISSING                              | No S24 is connected. Emulator or web runs are not handset verification.                                                                                                                                                                                                     |

See [Agent API setup and contract](docs-agent-api.md), [generic build pipeline guide](docs-external-android-pipeline.md), and [TODO roadmap](TODO.md). The app's FrameCheck tab remains a sample workload, not an emulator or cross-app controller.

## Run the project

Install with `pnpm install --frozen-lockfile`; run `pnpm check`, `pnpm test`, and `pnpm lint`. The platform repository workflow on GitHub builds the Expo Android debug APK and attempts an API 35 x86_64 emulator smoke test. Inspect [GitHub Actions](https://github.com/greentube83-jpg/Emulator-/actions) for the run tied to the exact commit. Only a completed successful run with the install/launch step and uploaded evidence can verify that smoke test.

The external build workflow is manually dispatched through **Actions → External Android Project Pipeline**. It builds/test tasks and records APK/AAB metadata for public GitHub projects. Its `emulator_smoke` option currently does not perform runtime install/UI interaction; the workflow says this explicitly and must not be reported as runtime verification.

## S24 reference versus measurement

The FrameCheck profile retains the requested Galaxy S24 reference: 6.2-inch 1080 × 2340 adaptive 1–120 Hz display, Exynos 2400/Xclipse 940 (international variant), and 8 GB RAM. These are reference targets only. This application cannot replace a device's display, chipset, battery, cameras, thermal behavior, or OS-update support. No S24 hardware result is claimed without evidence captured on an attached S24.

## Next engineering milestones

1. Complete and verify a hosted emulator boot, APK install, launch, process check, crash/ANR scan, and evidence artifact on the exact source commit.
2. Configure agent secrets in a real HTTPS deployment and prove scoped workflow dispatch/status end to end against an allowlisted test repository.
3. Implement authenticated artifact-byte downloads, audit logging, persistent agent sessions/tasks, and distributed rate limiting.
4. Add MCP tools that call only fully implemented and authorized APIs.
5. Build safe interactive emulator UI automation and evidence retrieval beyond startup.
6. Add isolated change workspaces/PR workflows, repair loops, signed release approvals/publication, and optional authorized physical-device testing.
