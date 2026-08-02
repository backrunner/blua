CREATE TABLE `comment_votes` (
	`id` text PRIMARY KEY NOT NULL,
	`site_id` text NOT NULL,
	`comment_id` text NOT NULL,
	`actor_fingerprint` text NOT NULL,
	`value` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`comment_id`) REFERENCES `comments`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `comment_votes_site_comment_fingerprint_unique` ON `comment_votes` (`site_id`,`comment_id`,`actor_fingerprint`);--> statement-breakpoint
CREATE INDEX `comment_votes_site_comment_idx` ON `comment_votes` (`site_id`,`comment_id`);--> statement-breakpoint
CREATE TABLE `guest_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`site_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`origin_hash` text,
	`expires_at` integer NOT NULL,
	`revoked_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`actor_id`) REFERENCES `site_actors`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `guest_sessions_token_hash_unique` ON `guest_sessions` (`token_hash`);--> statement-breakpoint
CREATE INDEX `guest_sessions_site_actor_idx` ON `guest_sessions` (`site_id`,`actor_id`);--> statement-breakpoint
CREATE TABLE `site_actors` (
	`id` text PRIMARY KEY NOT NULL,
	`site_id` text NOT NULL,
	`kind` text DEFAULT 'guest' NOT NULL,
	`display_name` text NOT NULL,
	`website_url` text,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `site_actors_site_idx` ON `site_actors` (`site_id`);--> statement-breakpoint
DROP INDEX `comments_site_root_created_idx`;--> statement-breakpoint
DROP INDEX `comments_site_page_status_created_idx`;--> statement-breakpoint
ALTER TABLE `comments` ADD `reply_to_id` text REFERENCES comments(id);--> statement-breakpoint
ALTER TABLE `comments` ADD `depth` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `comments` ADD `author_name` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `comments` ADD `author_url` text;--> statement-breakpoint
ALTER TABLE `comments` ADD `renderer_version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `comments` ADD `status_reason` text;--> statement-breakpoint
ALTER TABLE `comments` ADD `up_votes` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `comments` ADD `down_votes` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `comments` ADD `reply_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `comments` ADD `version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `comments` ADD `published_at` integer;--> statement-breakpoint
ALTER TABLE `comments` ADD `deleted_at` integer;--> statement-breakpoint
CREATE INDEX `comments_site_page_root_status_created_idx` ON `comments` (`site_id`,`page_id`,`root_id`,`status`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `comments_site_page_status_created_idx` ON `comments` (`site_id`,`page_id`,`status`,"created_at" desc,"id" desc);--> statement-breakpoint
ALTER TABLE `pages` ADD `comment_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `pages` ADD `root_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `pages` ADD `last_commented_at` integer;