CREATE TABLE `shard_assignments` (
	`site_id` text PRIMARY KEY NOT NULL,
	`shard_key` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `site_origins` (
	`id` text PRIMARY KEY NOT NULL,
	`site_id` text NOT NULL,
	`origin` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `site_origins_site_origin_unique` ON `site_origins` (`site_id`,`origin`);--> statement-breakpoint
CREATE INDEX `site_origins_site_status_idx` ON `site_origins` (`site_id`,`status`);--> statement-breakpoint
CREATE TABLE `sites` (
	`id` text PRIMARY KEY NOT NULL,
	`site_key` text NOT NULL,
	`name` text NOT NULL,
	`status` text DEFAULT 'unverified' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sites_site_key_unique` ON `sites` (`site_key`);