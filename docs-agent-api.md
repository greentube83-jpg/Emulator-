# Agent REST/MCP API (partial integration)

The platform exposes scoped REST and stateless Streamable HTTP MCP operations for capability discovery and allowlisted GitHub Actions builds. A MySQL-backed task ledger and append-only audit table persist dispatched request inputs and GitHub workflow lifecycle metadata, with task and audit reads filtered by authenticated agent identity. GitHub Actions remains the executor; there is no platform queue/worker, agent registration UI, webhook delivery, agent coordination, interactive emulator control, or autonomous repair. The API fails closed when required persistence or credentials are unavailable.

## Required server-side configuration

All values belong in a managed secret/configuration store for an HTTPS server process, never an Android client or untrusted build job. Do not commit credentials.

- `DATABASE_URL`: MySQL-compatible connection URL for the platform database. Apply the checked-in Drizzle migrations before enabling dispatch: `pnpm exec drizzle-kit migrate`. Dispatch stores a task record before contacting GitHub; if the store is unavailable, it returns `503 agent_task_store_unavailable` and does not dispatch. The ledger is durable request state, not a queue or job scheduler.
- `PLATFORM_AGENT_TOKENS_JSON`: JSON object keyed by lowercase SHA-256 hashes of agent bearer tokens. Each value is `{ "agentId": "name", "scopes": ["build:dispatch", "build:read", "artifacts:read"] }`. Use high-entropy tokens of at least 32 characters. Generate one with `openssl rand -hex 32`; compute the hash with `printf %s "$TOKEN" | sha256sum`. Store the raw token only in the agent's secret store. Revocation currently means removing the hash and restarting/redeploying the API; registration, durable sessions and automated rotation are not implemented.
- `PLATFORM_GITHUB_ACTIONS_TOKEN`: GitHub token for workflow dispatch/read in the platform repository. Keep it out of logs and build environments.
- `PLATFORM_ALLOWED_REPOSITORIES`: comma-separated `owner/repository` allowlist. Empty/missing disables dispatch. The dispatched workflow accepts public GitHub repositories only.
- `PLATFORM_AGENT_REQUESTS_PER_MINUTE`: optional positive integer for the authenticated agent's fixed-window request budget; defaults to `120` if missing or invalid. REST and MCP share a process-local limiter.

The registry and limiter are process-local. Counters reset on restart and do not coordinate across replicas. Limiting occurs after successful authentication, so unauthenticated traffic needs edge/proxy protection. Audit events are durable once migration `0002_brave_mentallo.sql` is applied, but are not yet exported to an external immutable log sink. Production deployment must configure database backups, TLS, secret management, migrations and operational monitoring; the local MariaDB test is not production infrastructure.

## Endpoints

Capability discovery uses only these evidence statuses: `REAL + VERIFIED`, `UNVERIFIED`, `PARTIAL`, `MISSING`, and `BLOCKED`. A successful build or emulator startup smoke does not imply application functional verification. Protected endpoints use `Authorization: Bearer <agent-token>` and enforce the listed scope.

- `GET /api/platform/v1/capabilities` — public machine-readable capability/status discovery.
- `GET /api/platform/v1/builds/latest` — public summary of the platform repository's latest standard CI run.
- `POST /api/platform/v1/builds` — requires `build:dispatch`. Body: `{ "repository": "owner/repository", "ref": "main", "gradleTasks": "test lint assembleDebug" }`. The repository must be allowlisted. A successful response is HTTP 202 with a generated `requestId`; the owner, source inputs and initial dispatching state have already been written to MySQL. HTTP 202 means GitHub accepted the dispatch, **not** that the build passed.
- `GET /api/platform/v1/builds/{requestId}` — requires `build:read`. Only the owning agent can read the request; identity comparison is exact and case-sensitive, and a different agent receives 404. The API resolves the exact workflow run by request ID and updates persisted status/run metadata when visible. Before GitHub exposes the run, it returns HTTP 202 with the currently persisted state. On later reads, actual workflow status, conclusion, source commit and URL are returned. If database access is unavailable, it returns 503 rather than fabricating state.
- `GET /api/platform/v1/builds/{requestId}/audit` — requires `build:read`. Returns append-only lifecycle events for the owning agent after exact, case-sensitive identity filtering. Audit history records platform-observed actions; it is not proof that a build, emulator, release, or physical-device test passed.
- `GET /api/platform/v1/builds/{requestId}/artifacts` — requires `artifacts:read` and task ownership. Returns real metadata from the exact GitHub run, including a download path scoped to that request.
- `GET /api/platform/v1/builds/{requestId}/artifacts/{artifactId}/download` — requires `artifacts:read` and task ownership. Confirms artifact membership in the exact run and expiry, then returns a `302` to GitHub's short-lived signed HTTPS archive URL. The response uses `Cache-Control: no-store` and `Referrer-Policy: no-referrer`; the platform does not store or log the signed URL or proxy artifact bytes. Clients must not forward the agent bearer token to the different origin.
- `POST /api/platform/v1/mcp` — stateless Streamable HTTP MCP. Requires a configured bearer credential. `platform_capabilities` is available to authenticated agents; `platform_dispatch_build` requires `build:dispatch`; `platform_build_status`, `platform_build_audit`, and `platform_latest_build` require `build:read`; and `platform_build_artifacts` requires `artifacts:read`. Task status, audit history, and artifact metadata are owner-filtered. The artifact tool returns a relative REST download path, not artifact bytes. MCP is POST-only JSON-RPC and does not establish resumable sessions or server-initiated events.

## MCP client setup and example dispatch

Configure the MCP client URL as `$PLATFORM_URL/api/platform/v1/mcp` and supply the same bearer token as an HTTP Authorization header. The server responds using stateless Streamable HTTP JSON-RPC. Call `platform_capabilities` before selecting tools; unavailable tools are not advertised. `platform_dispatch_build` validates the repository allowlist and ref/task syntax, records a MySQL task, and reports only accepted dispatch. Poll `platform_build_status` with its UUID. `platform_build_artifacts` returns metadata and an authenticated REST `downloadPath`; it does not stream artifact bytes. MCP errors are returned as tool errors with machine-readable JSON text.

Example REST dispatch:

```sh
curl -sS -X POST "$PLATFORM_URL/api/platform/v1/builds" \
  -H "Authorization: Bearer $PLATFORM_AGENT_TOKEN" \
  -H 'Content-Type: application/json' \
  --data '{"repository":"example/mobile-app","ref":"main","gradleTasks":"test lint assembleDebug"}'
```

Poll the returned `statusUrl` using the same bearer credential. Task strings are restricted to Gradle task-name characters; shell operators and arbitrary command arguments are rejected. Avoid untrusted repositories: Gradle plugins/build scripts execute on an ephemeral GitHub runner. The workflow grants only `contents: read`, receives no signing keys, and does not publish releases.

## Persistence verification and evidence boundary

`tests/platform-agent-build-store.integration.test.ts` uses a real, already-migrated MySQL/MariaDB database when `PLATFORM_TEST_DATABASE_URL` is set. It verifies task creation, lifecycle update, owner reads and cross-agent isolation. Without that variable the integration suite is skipped; unit mocks remain a distinct test category. Run the integration test only against a disposable database, not production.

Hosted run 20 ([exact run and retained artifacts](https://github.com/greentube83-jpg/Emulator-/actions/runs/48941825459)), source `21dde193652ef6c3b1497d402f160ffcc2f453b2`, verified the self-contained debug APK build, install, launch, 30-second live process, rendered FrameCheck startup screen, evidence collection, and hosted TypeScript/unit-test/lint checks. Its report says `install-launch-smoke-only`; independently recomputed hashes for the install log, activity dump, UI hierarchy, screenshot and logcat match. The reported APK SHA-256 is `96b5587e33da77a0cc0359368a6303a63e4da76947c8de8d354eb2da0a09603a`, but the APK artifact archive download ended with `unexpected EOF`, so that digest is not independently verified. The screenshot showed the public GitHub Actions status card with run 20's ID, commit and `IN_PROGRESS` state at capture time. Run 20 did not perform functional UI automation. The current script adds a Sample Test benchmark/restart flow, but it still needs a hosted run against that exact source. Run 18's screenshot showed a genuine JavaScript-bundle redbox that the run 19 correction addressed. Emulator evidence does not establish physical Galaxy S24 compatibility.
