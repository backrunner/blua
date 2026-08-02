CREATE TABLE `rate_limit_windows` (
	`scope` text NOT NULL,
	`window_start` integer NOT NULL,
	`count` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`scope`, `window_start`)
);
