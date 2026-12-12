# Emulator- — Android Engineering Platform (partial MVP)

Emulator- is an in-progress Android build and test platform. It is **not** the fully autonomous production platform required by the master specification. Hosted run 19 proves a debug APK can bundle its JavaScript, install, launch, and render FrameCheck on an Android Emulator. That result is an install/launch smoke only; it does not demonstrate application workflows, autonomous repair, or release readiness.

## Current evidence-based status

| Capability                                      | Status          | Evidence / limitation                                                                                                                                                                                                                                                                                                                |
| ----------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Android debug APK build                         | PARTIAL         | [Run 19](https://github.com/greentube83-jpg/Emulator-/actions/runs/48939605727), source `fc1cc284ebf446239c85aa8f61e7583b7d83e0bd`, built an APK of 201,862,196 bytes (SHA-256 `57771a5d5af6cb02b2378a55f9178c4144c433553af7159164e30cecf8929db2`). Debug compilation is not a production release.                                   |
| Emulator install and rendered-app startup smoke | REAL + VERIFIED | Run 19 booted API 35 x86_64, installed and launched the APK, kept its process alive for 30 seconds, captured the foreground activity/UI/screenshot/logcat, and detected no known startup error. The screenshot and hierarchy show the rendered FrameCheck interface.                                                                 |
| Smoke artifact integrity                        | REAL + VERIFIED | Independently recomputed APK, install-log, activity-dump, UI-hierarchy, screenshot, and logcat SHA-256 values all match run 19 `report.json`. The report explicitly limits this to `install-launch-smoke-only`.                                                                                                                      |
| Unit tests, TypeScript, lint                    | REAL + VERIFIED | Run 19's hosted TypeScript checks, unit tests, and lint steps all succeeded. Current local `pnpm check`, `pnpm test` (53 passed, 2 skipped), `pnpm lint`, syntax, targeted Prettier and diff checks passed; a separate real MariaDB 10.11.14 integration test passed.                                                                |
| Agent bearer authentication and MCP             | PARTIAL         | Hashed token registry, scopes, constant-time digest comparison, process-local rate limiting, REST, and stateless Streamable HTTP MCP exist. Durable identity/session lifecycle, distributed limiting, deployment credentials, and external-agent dispatch remain unverified.                                                         |
| Agent build dispatch/status/artifact access     | PARTIAL         | Allowlisted GitHub Actions dispatch, exact-run status, metadata and verified download redirect are implemented. No live dispatch through a configured deployed external-agent API has been demonstrated.                                                                                                                             |
| Durable build request ledger                    | PARTIAL         | MySQL-backed request records and agent-filtered reads are implemented. A checked-in Drizzle migration was applied to local MariaDB and a real integration test verified create/read/update and cross-agent isolation. No production DB is configured; durable queues/workers, cancellation, webhooks and coordination remain absent. |
| Functional Android QA and autonomous repair     | MISSING         | The current workflow only installs, launches and captures a startup smoke. It does not operate app controls, execute UIAutomator/instrumentation workflows, diagnose/fix real app defects, or retest repairs.                                                                                                                        |
| Signed release and publication                  | MISSING         | No managed signing credentials, approval gate, signed release APK/AAB, provenance policy, or GitHub Release publication workflow is configured.                                                                                                                                                                                      |
| Physical Galaxy S24 verification                | BLOCKED         | No handset or device bridge is connected. Emulator output does not establish S24 compatibility, rendering/performance, thermals, or battery behavior.                                                                                                                                                                                |

See [detailed status and run evidence](PROJECT_STATUS.md), [REST/MCP configuration and contract](docs-agent-api.md), [generic Android build guide](docs-external-android-pipeline.md), and the [acceptance roadmap](TODO.md).

## Run the project

Install with `pnpm install --frozen-lockfile`; run `pnpm check`, `pnpm test`, and `pnpm lint`. GitHub Actions prebuilds the Expo Android project, configures the generated debug variant to embed JavaScript, builds the APK, and attempts API 35 x86_64 emulator install/launch checks. Its evidence report starts in a non-success state and is only marked passed if the app process/activity, evidence capture, crash/ANR scan, and startup error-surface checks complete. A passing startup smoke is not comprehensive functional QA. Inspect the [exact run 19 result and artifacts](https://github.com/greentube83-jpg/Emulator-/actions/runs/48939605727); run 18's retained screenshot still documents the previously missed JavaScript-bundle error.

The external build workflow is manually dispatched through **Actions → External Android Project Pipeline**. It runs configured Gradle tasks and records build/APK/AAB metadata for public GitHub projects. Its `emulator_smoke` input does not yet install or operate that external project's app; do not report it as runtime verification.

### Real MySQL/MariaDB task-store check

The durable agent-build ledger requires `DATABASE_URL` pointing to a MySQL-compatible database and the checked-in Drizzle migrations applied with `pnpm exec drizzle-kit migrate`. To explicitly run the real-database integration test, set `PLATFORM_TEST_DATABASE_URL` to a migrated, isolated test database URL. Without that variable, Vitest skips only the database integration suite; it does not pretend that the mocks exercise persistence. Never point this destructive test at production data.

## S24 reference versus measurement

The FrameCheck profile retains the requested Galaxy S24 reference: 6.2-inch 1080 × 2340 adaptive 1–120 Hz display, Exynos 2400/Xclipse 940 (international variant), and 8 GB RAM. These are reference targets only. This app cannot replace a device's display, chipset, battery, cameras, thermal behavior, or OS-update support. No S24 hardware result is claimed without evidence from an attached S24.

## Next engineering milestones

1. Build real UIAutomator/instrumentation workflows against an application, including persistence/restart behavior, crash diagnosis, root-cause repair and verified retest.
2. Deploy the API with a production MySQL database and managed secrets; demonstrate a separately authenticated external agent dispatching, polling, and retrieving retained artifacts.
3. Add durable queue/worker semantics, cancellation, webhooks, audit history, agent coordination, registration and revocation.
4. Implement isolated workspaces and signed APK/AAB release generation with enforced human approval and publication policy.
5. Add an authorized physical-device bridge and verify the target Galaxy S24 on actual hardware.
