CREATE TABLE `platform_agent_audit_events` (
	`id` varchar(36) NOT NULL,
	`agentId` varchar(80) NOT NULL,
	`requestId` varchar(36),
	`action` varchar(80) NOT NULL,
	`outcome` enum('accepted','rejected','failed','observed') NOT NULL,
	`details` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `platform_agent_audit_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `platform_agent_audit_agent_created_idx` ON `platform_agent_audit_events` (`agentId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `platform_agent_audit_request_created_idx` ON `platform_agent_audit_events` (`requestId`,`createdAt`);