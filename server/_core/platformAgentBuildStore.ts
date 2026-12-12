import { and, eq, sql } from "drizzle-orm";
import {
  platformAgentBuildTasks,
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
  await db.insert(platformAgentBuildTasks).values(task);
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
}
