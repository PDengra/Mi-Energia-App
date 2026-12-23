CREATE TABLE `gmail_config` (
	`user_id` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`client_secret_enc` text NOT NULL,
	`refresh_enc` text,
	`gmail_email` text
);
--> statement-breakpoint
CREATE TABLE `gmail_oauth_state` (
	`state_hash` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`verifier_enc` text NOT NULL,
	`expires_at` integer NOT NULL
);
