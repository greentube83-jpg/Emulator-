# Agent REST API (conditional integration)

This API exposes authenticated build dispatch/status operations through GitHub Actions. It is not the full autonomous platform: jobs execute the repository-configurable Gradle workflow only; runtime installation/UI testing, source repair, webhook delivery, and platform-owned durable jobs are not implemented. Authorized artifact downloads use a verified, short-lived HTTPS redirect; the platform does not proxy or retain artifact bytes. The partial MCP endpoint exposes capability discovery plus scope-gated build dispatch, exact request status, latest-build status, and artifact metadata with an authenticated REST download path.

## Required server-side configuration

The API deliberately fails closed until all write-side configuration is supplied to the **server process**, never to an Android client or build job:

- `PLATFORM_AGENT_TOKENS_JSON`: JSON object keyed by lowercase SHA-256 hashes of agent bearer tokens. Each value is `{ "agentId": "name", "scopes": ["build:dispatch", "build:read", "artifacts:read"] }`. Tokens must be high-entropy random values (at least 32 characters). Generate one with `openssl rand -hex 32`; compute its hash with `printf %s "$TOKEN" | sha256sum`. Keep the raw token only in the agent's secret store. Revocation currently means removing the hash and restarting/redeploying the API; there is no registration UI or session database.
- `PLATFORM_GITHUB_ACTIONS_TOKEN`: GitHub token for the platform repository, scoped to Actions workflow dispatch/read. Keep it out of logs and build environments.
- `PLATFORM_ALLOWED_REPOSITORIES`: comma-separated `owner/repository` allowlist. Empty/missing means build dispatch is disabled. The dispatched workflow independently accepts public GitHub repositories only.
- `PLATFORM_AGENT_REQUESTS_PER_MINUTE`: optional positive integer for an authenticated agent's fixed-window request budget; defaults to `120` if missing or invalid. REST and MCP share the same in-process limiter.

Do not commit any of these values. Deployment should use a managed secret store and HTTPS. The registry is an environment-configured static credential list; it is not a complete production identity/session-management service. The limiter is bounded and process-local: its counters reset on restart and are not coordinated across replicas. It runs after successful authentication, so unauthenticated traffic still needs edge/proxy rate limiting. No durable audit-log sink is implemented.

## Endpoints

Capability discovery uses only these evidence statuses: `REAL + VERIFIED`, `UNVERIFIED`, `PARTIAL`, `MISSING`, and `BLOCKED`. These labels report implementation and evidence boundaries; a successful build alone does not imply runtime verification.

All protected calls use `Authorization: Bearer <agent-token>`. JSON is used for build request and metadata responses; the artifact download route returns an HTTP 302 redirect after authorization. Authentication checks the SHA-256 digest against the configured registry and then enforces the endpoint scope.

- `GET /api/platform/v1/capabilities` — public capability/status discovery.
- `GET /api/platform/v1/builds/latest` — public summary of the platform repository's latest standard CI run.
- `POST /api/platform/v1/builds` — requires `build:dispatch`. Body: `{ "repository": "owner/repository", "ref": "main", "gradleTasks": "test lint assembleDebug" }`. The repository must be in the server-side allowlist. A successful response is HTTP 202 with a generated `requestId`; this means GitHub accepted a workflow dispatch, **not** that a build passed.
- `GET /api/platform/v1/builds/{requestId}` — requires `build:read`. Resolves the exact GitHub Actions run using its configured run name and returns the actual run status, result, source commit, and URL. A not-yet-visible run returns 404 with an explicit state rather than a fabricated queued status.
- `GET /api/platform/v1/builds/{requestId}/artifacts` — requires `artifacts:read`. Returns real artifact metadata from GitHub, including a `downloadPath` scoped to this build request.
- `GET /api/platform/v1/builds/{requestId}/artifacts/{artifactId}/download` — requires `artifacts:read`. Confirms the artifact belongs to the exact build run and is not expired, then returns a `302` to GitHub's short-lived signed HTTPS archive URL. The response is `Cache-Control: no-store` and `Referrer-Policy: no-referrer`; the platform does not store or log the signed URL or proxy artifact bytes. Clients should follow the redirect without forwarding the agent bearer token to the different origin.
- `POST /api/platform/v1/mcp` — stateless Streamable HTTP MCP. Requires a configured bearer credential. `platform_capabilities` is exposed to authenticated agents; `platform_dispatch_build` requires `build:dispatch`; `platform_build_status` and `platform_latest_build` require `build:read`; and `platform_build_artifacts` requires `artifacts:read`. The artifact tool returns the relative `downloadPath`; call it with the same bearer token and follow the redirect as described above. The endpoint currently implements POST-only JSON-RPC; it does not establish resumable sessions or server-initiated events.

Example MCP `initialize`/`tools/list` calls use the official MCP SDK transport. Configure the MCP client URL as `$PLATFORM_URL/api/platform/v1/mcp` and set the same bearer token as an HTTP Authorization header. The server responds using stateless Streamable HTTP JSON-RPC. Use capability discovery before choosing tools; unavailable tools are not advertised to the agent. Build dispatch validates the repository against `PLATFORM_ALLOWED_REPOSITORIES`, validates task/ref syntax, and reports only dispatch acceptance; poll `platform_build_status` with the returned UUID to retrieve the exact GitHub run state. `platform_build_artifacts` returns metadata and authenticated relative download paths, not artifact bytes in the MCP response. MCP errors are returned as tool errors with machine-readable JSON text.

The endpoint uses the official [TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) Node Streamable HTTP transport inside the Express route; the repository's protocol integration test uses the official SDK client. The tool set includes one restricted build-dispatch operation plus read/status/metadata tools, filtered by each token's scopes. See the SDK's [Express middleware documentation](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/packages/middleware/express/README.md) for the documented transport pattern.

Example dispatch:

```sh
curl -sS -X POST "$PLATFORM_URL/api/platform/v1/builds" \
  -H "Authorization: Bearer $PLATFORM_AGENT_TOKEN" \
  -H 'Content-Type: application/json' \
  --data '{"repository":"example/mobile-app","ref":"main","gradleTasks":"test lint assembleDebug"}'
```

Poll the returned `statusUrl` with the same bearer credential. Build task strings are restricted to Gradle task-name characters; shell operators and arbitrary command arguments are rejected. Avoid untrusted repositories: Gradle plugins and project build scripts execute code on an ephemeral GitHub runner. The workflow grants only `contents: read`, gets no signing keys, and does not publish releases.

## Evidence boundary

The API response separates accepted dispatch, active run, and actual completed conclusion. It does not convert a successful Gradle task into a runtime pass. Run 18 independently verified emulator boot, APK installation, process/activity presence, and retained evidence, but its screenshot and hierarchy show a fatal React Native “Unable to load script” screen because the generated debug APK lacked an embedded JavaScript bundle. Its old smoke report incorrectly returned `PASSED`; the corrective build configuration and redbox detector are pending a new exact-commit hosted run. Do not describe run 18 as a functioning-app test or as physical-device verification.
