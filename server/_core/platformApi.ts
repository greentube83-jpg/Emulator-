import type { Express } from "express";

const REPOSITORY = "greentube83-jpg/Emulator-";
const WORKFLOW_FILE = "android-apk.yml";

export const PLATFORM_CAPABILITIES = {
  apiVersion: "v1",
  service: "Emulator- Android Engineering Platform",
  capabilities: [
    {
      id: "android-ci-build",
      status: "implemented",
      description: "GitHub Actions builds the Expo Android debug APK after pushes, pull requests, or manual dispatch.",
    },
    {
      id: "android-emulator-smoke-test",
      status: "implemented-in-ci",
      description: "CI installs and launches the built APK on a hosted Android Emulator, checks process and crash markers, and uploads evidence.",
    },
    {
      id: "rest-build-control",
      status: "read-only-partial",
      description: "Public capability discovery and latest workflow-run status are available; agent-authenticated build dispatch is not implemented yet.",
    },
    {
      id: "mcp-server",
      status: "not-implemented",
      description: "No MCP server or tool transport is registered yet.",
    },
    {
      id: "persistent-agent-jobs",
      status: "not-implemented",
      description: "No agent task database, worker queue, or webhooks are available yet.",
    },
    {
      id: "physical-device-verification",
      status: "not-implemented",
      description: "Hosted emulator runs do not verify Samsung Galaxy S24 hardware.",
    },
  ],
} as const;

type WorkflowRun = {
  id: number;
  html_url: string;
  status: string;
  conclusion: string | null;
  head_sha: string;
  created_at: string;
  event: string;
};

export function registerPlatformApi(app: Express) {
  app.get("/api/platform/v1/capabilities", (_req, res) => {
    res.setHeader("Cache-Control", "public, max-age=60");
    res.json(PLATFORM_CAPABILITIES);
  });

  app.get("/api/platform/v1/builds/latest", async (_req, res) => {
    try {
      const url = `https://api.github.com/repos/${REPOSITORY}/actions/workflows/${WORKFLOW_FILE}/runs?branch=main&per_page=1`;
      const response = await fetch(url, {
        headers: {
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "emulator-android-engineering-platform",
        },
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) {
        res.status(502).json({ error: "github_status_unavailable" });
        return;
      }
      const payload = (await response.json()) as { workflow_runs?: WorkflowRun[] };
      const run = payload.workflow_runs?.[0];
      res.setHeader("Cache-Control", "public, max-age=15");
      res.json({ run: run ? {
        id: run.id,
        url: run.html_url,
        status: run.status,
        conclusion: run.conclusion,
        commitSha: run.head_sha,
        createdAt: run.created_at,
        trigger: run.event,
      } : null });
    } catch {
      res.status(503).json({ error: "github_status_unavailable" });
    }
  });
}
