ALTER TABLE `comments` ADD `image_width` integer;--> statement-breakpoint
ALTER TABLE `comments` ADD `image_height` integer;--> statement-breakpoint
CREATE INDEX `comments_public_roots_idx` ON `comments` (`site_id`,`page_id`,`created_at`,`id`) WHERE parent_id is null and status in ('published','deleted');--> statement-breakpoint
CREATE INDEX `comments_public_thread_idx` ON `comments` (`site_id`,`page_id`,`root_id`,`created_at`,`id`) WHERE status in ('published','deleted');