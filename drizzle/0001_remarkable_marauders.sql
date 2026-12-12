CREATE TABLE `platform_agent_build_tasks` (
	`requestId` varchar(36) NOT NULL,
	`agentId` varchar(80) NOT NULL,
	`repository` varchar(140) NOT NULL,
	`ref` varchar(200) NOT NULL,
	`gradleTasks` text NOT NULL,
	`state` enum('dispatching','accepted','dispatch_unknown','running','completed','failed','cancelled') NOT NULL DEFAULT 'dispatching',
	`githubRunId` varchar(32),
	`githubStatus` varchar(32),
	`conclusion` varchar(32),
	`sourceCommit` varchar(64),
	`runUrl` varchar(512),
	`failureReason` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `platform_agent_build_tasks_requestId` PRIMARY KEY(`requestId`)
);
--> statement-breakpoint
CREATE INDEX `platform_agent_build_tasks_agent_created_idx` ON `platform_agent_build_tasks` (`agentId`,`createdAt`);