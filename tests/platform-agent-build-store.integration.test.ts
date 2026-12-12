import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const databaseUrl = process.env.PLATFORM_TEST_DATABASE_URL;
const databaseDescribe = databaseUrl ? describe : describe.skip;

// This suite uses a real migrated MySQL/MariaDB database. It is skipped unless
// PLATFORM_TEST_DATABASE_URL is explicitly provided; unit mocks are separate.
databaseDescribe("platform agent build task store (real MySQL)", () => {
  const requestId = randomUUID();
  const ownerAgentId = `integration-${randomUUID()}`;
  let originalDatabaseUrl: string | undefined;

  beforeAll(() => {
    if (!databaseUrl) throw new Error("PLATFORM_TEST_DATABASE_URL is required");
    originalDatabaseUrl = process.env.DATABASE_URL;
    process.env.DATABASE_URL = databaseUrl;
  });

  afterAll(async () => {
    const { closeDb, getDb } = await import("../server/db");
    const { platformAgentAuditEvents, platformAgentBuildTasks } =
      await import("../drizzle/schema");
    try {
      const db = await getDb();
      if (db) {
        await db
          .delete(platformAgentBuildTasks)
          .where(eq(platformAgentBuildTasks.requestId, requestId));
        await db
          .delete(platformAgentAuditEvents)
          .where(eq(platformAgentAuditEvents.requestId, requestId));
      }
    } finally {
      await closeDb();
      if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = originalDatabaseUrl;
    }
  });

  it("persists lifecycle updates and prevents cross-agent/case-variant access", async () => {
    const store = await import("../server/_core/platformAgentBuildStore");
    await store.createAgentBuildTask({
      requestId,
      agentId: ownerAgentId,
      repository: "example/android-app",
      ref: "main",
      gradleTasks: "test :app:assembleDebug",
    });

    const owned = await store.getAgentBuildTaskForAgent(
      requestId,
      ownerAgentId,
    );
    expect(owned).toMatchObject({
      requestId,
      agentId: ownerAgentId,
      repository: "example/android-app",
      ref: "main",
      gradleTasks: "test :app:assembleDebug",
      state: "dispatching",
    });
    expect(
      await store.getAgentBuildTaskForAgent(requestId, "unrelated-agent"),
    ).toBeNull();
    const createdAudit = await store.listAgentAuditEventsForAgent(
      requestId,
      ownerAgentId,
    );
    expect(createdAudit).toHaveLength(1);
    expect(createdAudit[0]).toMatchObject({
      requestId,
      agentId: ownerAgentId,
      action: "build.request.created",
      outcome: "accepted",
    });
    expect(
      await store.listAgentAuditEventsForAgent(requestId, "unrelated-agent"),
    ).toHaveLength(0);
    // MariaDB's default test-database collation is case-insensitive; ownership
    // predicates must nevertheless preserve the exact authenticated identity.
    expect(
      await store.getAgentBuildTaskForAgent(
        requestId,
        ownerAgentId.toUpperCase(),
      ),
    ).toBeNull();

    await store.updateAgentBuildTask(requestId, ownerAgentId, {
      state: "completed",
      githubRunId: "48939605727",
      githubStatus: "completed",
      conclusion: "success",
      sourceCommit: "fc1cc284ebf446239c85aa8f61e7583b7d83e0bd",
      runUrl:
        "https://github.com/greentube83-jpg/Emulator-/actions/runs/48939605727",
    });
    await store.updateAgentBuildTask(requestId, ownerAgentId.toUpperCase(), {
      state: "failed",
    });

    const updated = await store.getAgentBuildTaskForAgent(
      requestId,
      ownerAgentId,
    );
    expect(updated).toMatchObject({
      state: "completed",
      githubRunId: "48939605727",
      githubStatus: "completed",
      conclusion: "success",
      sourceCommit: "fc1cc284ebf446239c85aa8f61e7583b7d83e0bd",
    });
    expect(
      (await store.listAgentAuditEventsForAgent(requestId, ownerAgentId)).some(
        (event) => event.action === "build.request.updated",
      ),
    ).toBe(true);
    expect(
      await store.getAgentBuildTaskForAgent(requestId, "unrelated-agent"),
    ).toBeNull();
  });
});
