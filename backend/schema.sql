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

CREATE TABLE `app_attempts` (
	`user_id` text PRIMARY KEY NOT NULL,
	`count` integer NOT NULL,
	`window_end` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `app_security` (
	`user_id` text PRIMARY KEY NOT NULL,
	`totp_enc` text NOT NULL,
	`recovery_hash` text,
	`data_key_enc` text NOT NULL,
	`last_step` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `app_security_events` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`event` text NOT NULL,
	`at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `app_security_pending` (
	`user_id` text PRIMARY KEY NOT NULL,
	`totp_enc` text NOT NULL,
	`recovery_hash` text NOT NULL,
	`expires_at` integer NOT NULL,
	`session_hash` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `app_sessions` (
	`session_hash` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`idle_until` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `gmail_access_cache` (
	`user_id` text PRIMARY KEY NOT NULL,
	`refresh_enc` text NOT NULL,
	`access_enc` text NOT NULL,
	`expires_at` integer NOT NULL
);
