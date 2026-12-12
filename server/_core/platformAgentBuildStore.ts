import { randomUUID } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  platformAgentAuditEvents,
  platformAgentBuildTasks,
  type InsertPlatformAgentAuditEvent,
  type InsertPlatformAgentBuildTask,
} from "../../drizzle/schema";
import { getDb } from "../db";

export type AgentBuildTaskState =
  | "dispatching"
  | "accepted"
  | "dispatch_unknown"
  | "running"
  | "completed"
  | "failed"
  | "cancelled";

export type AgentBuildTaskPatch = Partial<
  Pick<
    InsertPlatformAgentBuildTask,
    | "state"
    | "githubRunId"
    | "githubStatus"
    | "conclusion"
    | "sourceCommit"
    | "runUrl"
    | "failureReason"
  >
>;

export class AgentBuildTaskStoreUnavailableError extends Error {
  constructor() {
    super("Persistent agent build task storage is unavailable");
    this.name = "AgentBuildTaskStoreUnavailableError";
  }
}

async function requireDb() {
  const db = await getDb();
  if (!db) throw new AgentBuildTaskStoreUnavailableError();
  return db;
}

export async function createAgentBuildTask(
  task: Pick<
    InsertPlatformAgentBuildTask,
    "requestId" | "agentId" | "repository" | "ref" | "gradleTasks"
  >,
): Promise<void> {
  const db = await requireDb();
  await db.transaction(async (tx) => {
    await tx.insert(platformAgentBuildTasks).values(task);
    await tx.insert(platformAgentAuditEvents).values({
      id: randomUUID(),
      agentId: task.agentId,
      requestId: task.requestId,
      action: "build.request.created",
      outcome: "accepted",
      details: JSON.stringify({
        repository: task.repository,
        ref: task.ref,
        gradleTasks: task.gradleTasks,
      }),
    });
  });
}

export async function getAgentBuildTaskForAgent(
  requestId: string,
  agentId: string,
) {
  const db = await requireDb();
  const rows = await db
    .select()
    .from(platformAgentBuildTasks)
    .where(
      and(
        eq(platformAgentBuildTasks.requestId, requestId),
        sql`BINARY ${platformAgentBuildTasks.agentId} = BINARY ${agentId}`,
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function updateAgentBuildTask(
  requestId: string,
  agentId: string,
  patch: AgentBuildTaskPatch,
): Promise<void> {
  const db = await requireDb();
  await db
    .update(platformAgentBuildTasks)
    .set(patch)
    .where(
      and(
        eq(platformAgentBuildTasks.requestId, requestId),
        sql`BINARY ${platformAgentBuildTasks.agentId} = BINARY ${agentId}`,
      ),
    );
  const updated = await db
    .select({ requestId: platformAgentBuildTasks.requestId })
    .from(platformAgentBuildTasks)
    .where(
      and(
        eq(platformAgentBuildTasks.requestId, requestId),
        sql`BINARY ${platformAgentBuildTasks.agentId} = BINARY ${agentId}`,
      ),
    )
    .limit(1);
  if (updated.length > 0) {
    await db.insert(platformAgentAuditEvents).values({
      id: randomUUID(),
      agentId,
      requestId,
      action: "build.request.updated",
      outcome: "observed",
      details: JSON.stringify(patch),
    });
  }
}

export async function recordAgentAuditEvent(
  event: Omit<InsertPlatformAgentAuditEvent, "id" | "createdAt">,
): Promise<void> {
  const db = await requireDb();
  await db.insert(platformAgentAuditEvents).values({
    ...event,
    id: randomUUID(),
  });
}

export async function listAgentAuditEventsForAgent(
  requestId: string,
  agentId: string,
  limit = 100,
) {
  const db = await requireDb();
  const boundedLimit = Math.max(1, Math.min(100, Math.floor(limit)));
  return db
    .select()
    .from(platformAgentAuditEvents)
    .where(
      and(
        eq(platformAgentAuditEvents.requestId, requestId),
        sql`BINARY ${platformAgentAuditEvents.agentId} = BINARY ${agentId}`,
      ),
    )
    .orderBy(desc(platformAgentAuditEvents.createdAt))
    .limit(boundedLimit);
}
