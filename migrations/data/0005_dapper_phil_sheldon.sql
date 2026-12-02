ALTER TABLE `comments` ADD `content_key` text;--> statement-breakpoint
CREATE INDEX `comments_content_key_idx` ON `comments` (`content_key`);