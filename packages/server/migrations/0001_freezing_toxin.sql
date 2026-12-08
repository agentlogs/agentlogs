DROP INDEX `idx_repo_transcript`;--> statement-breakpoint
ALTER TABLE `transcripts` ADD `storage_key` text;--> statement-breakpoint
CREATE UNIQUE INDEX `idx_repo_transcript` ON `transcripts` (`repo_id`,`transcript_id`) WHERE "transcripts"."storage_key" IS NULL;