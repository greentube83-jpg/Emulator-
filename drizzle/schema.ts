import {
  index,
  int,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  varchar,
} from "drizzle-orm/mysql-core";

/**
 * Core user table backing auth flow.
 * Extend this file with additional tables as your product grows.
 * Columns use camelCase to match both database fields and generated types.
 */
export const users = mysqlTable("users", {
  /** Surrogate primary key. Auto-incremented numeric value managed by the database. */
  id: int("id").autoincrement().primaryKey(),
  /** Manus OAuth identifier (openId) returned from the OAuth callback. Unique per user. */
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

/**
 * Durable ownership and lifecycle record for an agent-dispatched Android build.
 * The GitHub Actions workflow remains the executor; this table is the platform's
 * persistent request ledger and prevents one agent from reading another's task.
 */
export const platformAgentBuildTasks = mysqlTable(
  "platform_agent_build_tasks",
  {
    requestId: varchar("requestId", { length: 36 }).primaryKey(),
    agentId: varchar("agentId", { length: 80 }).notNull(),
    repository: varchar("repository", { length: 140 }).notNull(),
    ref: varchar("ref", { length: 200 }).notNull(),
    gradleTasks: text("gradleTasks").notNull(),
    state: mysqlEnum("state", [
      "dispatching",
      "accepted",
      "dispatch_unknown",
      "running",
      "completed",
      "failed",
      "cancelled",
    ])
      .default("dispatching")
      .notNull(),
    githubRunId: varchar("githubRunId", { length: 32 }),
    githubStatus: varchar("githubStatus", { length: 32 }),
    conclusion: varchar("conclusion", { length: 32 }),
    sourceCommit: varchar("sourceCommit", { length: 64 }),
    runUrl: varchar("runUrl", { length: 512 }),
    failureReason: text("failureReason"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (table) => [
    index("platform_agent_build_tasks_agent_created_idx").on(
      table.agentId,
      table.createdAt,
    ),
  ],
);

export type PlatformAgentBuildTask =
  typeof platformAgentBuildTasks.$inferSelect;
export type InsertPlatformAgentBuildTask =
  typeof platformAgentBuildTasks.$inferInsert;

/** Append-only audit trail for agent-controlled build operations. */
export const platformAgentAuditEvents = mysqlTable(
  "platform_agent_audit_events",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    agentId: varchar("agentId", { length: 80 }).notNull(),
    requestId: varchar("requestId", { length: 36 }),
    action: varchar("action", { length: 80 }).notNull(),
    outcome: mysqlEnum("outcome", [
      "accepted",
      "rejected",
      "failed",
      "observed",
    ]).notNull(),
    details: text("details"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (table) => [
    index("platform_agent_audit_agent_created_idx").on(
      table.agentId,
      table.createdAt,
    ),
    index("platform_agent_audit_request_created_idx").on(
      table.requestId,
      table.createdAt,
    ),
  ],
);

export type PlatformAgentAuditEvent =
  typeof platformAgentAuditEvents.$inferSelect;
export type InsertPlatformAgentAuditEvent =
  typeof platformAgentAuditEvents.$inferInsert;
