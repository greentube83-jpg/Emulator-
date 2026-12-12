# Agent REST API (conditional integration)

This API exposes authenticated build dispatch/status operations through GitHub Actions. It is not the full autonomous platform: jobs execute the repository-configurable Gradle workflow only; runtime installation/UI testing, source repair, MCP, artifact-byte downloads, webhooks, and platform-owned durable jobs are not implemented.

## Required server-side configuration

The API deliberately fails closed until all write-side configuration is supplied to the **server process**, never to an Android client or build job:

- `PLATFORM_AGENT_TOKENS_JSON`: JSON object keyed by lowercase SHA-256 hashes of agent bearer tokens. Each value is `{ "agentId": "name", "scopes": ["build:dispatch", "build:read", "artifacts:read"] }`. Tokens must be high-entropy random values (at least 32 characters). Generate one with `openssl rand -hex 32`; compute its hash with `printf %s "$TOKEN" | sha256sum`. Keep the raw token only in the agent's secret store. Revocation currently means removing the hash and restarting/redeploying the API; there is no registration UI or session database.
- `PLATFORM_GITHUB_ACTIONS_TOKEN`: GitHub token for the platform repository, scoped to Actions workflow dispatch/read. Keep it out of logs and build environments.
- `PLATFORM_ALLOWED_REPOSITORIES`: comma-separated `owner/repository` allowlist. Empty/missing means build dispatch is disabled. The dispatched workflow independently accepts public GitHub repositories only.

Do not commit any of these values. Deployment should use a managed secret store and HTTPS. The registry is an environment-configured static credential list; it is not a complete production identity/session-management service and has no distributed rate limiting or audit-log sink yet.

## Endpoints

All protected calls use `Authorization: Bearer <agent-token>` and JSON. Authentication checks the SHA-256 digest against the configured registry and then enforces the endpoint scope.

- `GET /api/platform/v1/capabilities` — public capability/status discovery.
- `GET /api/platform/v1/builds/latest` — public summary of the platform repository's latest standard CI run.
- `POST /api/platform/v1/builds` — requires `build:dispatch`. Body: `{ "repository": "owner/repository", "ref": "main", "gradleTasks": "test lint assembleDebug" }`. The repository must be in the server-side allowlist. A successful response is HTTP 202 with a generated `requestId`; this means GitHub accepted a workflow dispatch, **not** that a build passed.
- `GET /api/platform/v1/builds/{requestId}` — requires `build:read`. Resolves the exact GitHub Actions run using its configured run name and returns the actual run status, result, source commit, and URL. A not-yet-visible run returns 404 with an explicit state rather than a fabricated queued status.
- `GET /api/platform/v1/builds/{requestId}/artifacts` — requires `artifacts:read`. Returns real artifact metadata from GitHub. It does not proxy artifact bytes; callers need authorized GitHub access to download.

Example dispatch:

```sh
curl -sS -X POST "$PLATFORM_URL/api/platform/v1/builds" \
  -H "Authorization: Bearer $PLATFORM_AGENT_TOKEN" \
  -H 'Content-Type: application/json' \
  --data '{"repository":"example/mobile-app","ref":"main","gradleTasks":"test lint assembleDebug"}'
```

Poll the returned `statusUrl` with the same bearer credential. Build task strings are restricted to Gradle task-name characters; shell operators and arbitrary command arguments are rejected. Avoid untrusted repositories: Gradle plugins and project build scripts execute code on an ephemeral GitHub runner. The workflow grants only `contents: read`, gets no signing keys, and does not publish releases.

## Evidence boundary

The API response separates accepted dispatch, active run, and actual completed conclusion. It does not convert a successful Gradle task into a runtime pass. The platform's latest hosted emulator run must independently complete installation and launch to provide runtime evidence. The most recent earlier run failed because the emulator timed out during boot; any later pass must identify its own source commit and artifacts.
