ALTER TABLE `comments` ADD `image_key` text;--> statement-breakpoint
ALTER TABLE `comments` ADD `image_description` text;--> statement-breakpoint
CREATE INDEX `comments_image_key_idx` ON `comments` (`image_key`);--> statement-breakpoint
CREATE INDEX `comments_site_image_idx` ON `comments` (`site_id`,`image_key`);