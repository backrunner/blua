CREATE TABLE `abuse_blocks` (
	`scope` text PRIMARY KEY NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `deliveries` (
	`event_id` text NOT NULL,
	`channel` text NOT NULL,
	`sent_at` integer NOT NULL,
	PRIMARY KEY(`event_id`, `channel`)
);
--> statement-breakpoint
CREATE TABLE `privacy_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`subject` text NOT NULL,
	`kind` text NOT NULL,
	`created_at` integer NOT NULL,
	`completed_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `privacy_requests_subject_unique` ON `privacy_requests` (`subject`);--> statement-breakpoint
ALTER TABLE `comments` ADD `avatar_key` text;--> statement-breakpoint
ALTER TABLE `site_actors` ADD `user_id` text;--> statement-breakpoint
ALTER TABLE `site_actors` ADD `avatar_key` text;--> statement-breakpoint
ALTER TABLE `site_actors` ADD `notify` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `site_actor_user_unique` ON `site_actors` (`site_id`,`user_id`);