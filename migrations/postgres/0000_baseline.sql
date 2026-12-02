create table "sites" (
  "id" text not null,
  "site_key" text not null,
  "name" text not null,
  "status" text not null default 'unverified',
  "created_at" bigint not null,
  "updated_at" bigint not null,
  "policy_json" text not null default '{}',
  primary key ("id")
);

CREATE UNIQUE INDEX "sites_site_key_unique" ON "sites" ("site_key");

create table "site_origins" (
  "id" text not null,
  "site_id" text not null,
  "origin" text not null,
  "status" text not null default 'pending',
  "created_at" bigint not null,
  primary key ("id"),
  foreign key ("site_id") references "sites"("id") on delete cascade
);

CREATE INDEX "site_origins_site_status_idx" ON "site_origins" ("site_id","status");

CREATE UNIQUE INDEX "site_origins_site_origin_unique" ON "site_origins" ("site_id","origin");

create table "shard_assignments" (
  "site_id" text not null,
  "shard_key" text not null,
  "version" integer not null default 1,
  "updated_at" bigint not null,
  primary key ("site_id"),
  foreign key ("site_id") references "sites"("id") on delete cascade
);

create table "auth_users" (
  "id" text not null,
  "name" text not null,
  "email" text not null,
  "email_verified" integer not null default 0,
  "image" text,
  "created_at" bigint not null,
  "updated_at" bigint not null,
  primary key ("id")
);

CREATE UNIQUE INDEX "auth_users_email_unique" ON "auth_users" ("email");

create table "auth_accounts" (
  "id" text not null,
  "user_id" text not null,
  "account_id" text not null,
  "provider_id" text not null,
  "password" text,
  "access_token" text,
  "refresh_token" text,
  "id_token" text,
  "access_token_expires_at" bigint,
  "refresh_token_expires_at" bigint,
  "scope" text,
  "created_at" bigint not null,
  "updated_at" bigint not null,
  primary key ("id"),
  foreign key ("user_id") references "auth_users"("id") on delete cascade
);

CREATE INDEX "auth_account_user_idx" ON "auth_accounts" ("user_id");

CREATE UNIQUE INDEX "auth_provider_account_idx" ON "auth_accounts" ("provider_id","account_id");

create table "auth_sessions" (
  "id" text not null,
  "user_id" text not null,
  "token" text not null,
  "expires_at" bigint not null,
  "created_at" bigint not null,
  "updated_at" bigint not null,
  "ip_address" text,
  "user_agent" text,
  primary key ("id"),
  foreign key ("user_id") references "auth_users"("id") on delete cascade
);

CREATE INDEX "auth_session_user_idx" ON "auth_sessions" ("user_id");

CREATE UNIQUE INDEX "auth_sessions_token_unique" ON "auth_sessions" ("token");

create table "auth_verifications" (
  "id" text not null,
  "identifier" text not null,
  "value" text not null,
  "expires_at" bigint not null,
  "created_at" bigint not null,
  "updated_at" bigint not null,
  primary key ("id")
);

CREATE INDEX "auth_verification_identifier_idx" ON "auth_verifications" ("identifier");

create table "auth_rate_limits" (
  "id" text not null,
  "key" text not null,
  "count" integer not null,
  "last_request" bigint not null,
  primary key ("id")
);

CREATE UNIQUE INDEX "auth_rate_limits_key_unique" ON "auth_rate_limits" ("key");

create table "pages" (
  "id" text not null,
  "site_id" text not null,
  "page_key" text not null,
  "canonical_url" text,
  "title" text,
  "status" text not null default 'active',
  "content_version" integer not null default 1,
  "created_at" bigint not null,
  "updated_at" bigint not null,
  "comment_count" integer not null default 0,
  "root_count" integer not null default 0,
  "last_commented_at" bigint,
  primary key ("id")
);

CREATE INDEX "pages_site_status_idx" ON "pages" ("site_id","status");

CREATE UNIQUE INDEX "pages_site_page_key_unique" ON "pages" ("site_id","page_key");

create table "comments" (
  "id" text not null,
  "site_id" text not null,
  "page_id" text not null,
  "parent_id" text,
  "root_id" text,
  "actor_id" text not null,
  "source_markdown" text not null,
  "safe_html" text not null,
  "plain_text" text not null,
  "status" text not null default 'pending',
  "created_at" bigint not null,
  "updated_at" bigint not null,
  "reply_to_id" text,
  "depth" integer not null default 0,
  "author_name" text not null default '',
  "author_url" text,
  "renderer_version" integer not null default 1,
  "status_reason" text,
  "up_votes" integer not null default 0,
  "down_votes" integer not null default 0,
  "reply_count" integer not null default 0,
  "version" integer not null default 1,
  "published_at" bigint,
  "deleted_at" bigint,
  "avatar_key" text,
  primary key ("id"),
  foreign key ("root_id") references "comments"("id") on delete no action,
  foreign key ("parent_id") references "comments"("id") on delete no action,
  foreign key ("page_id") references "pages"("id") on delete cascade,
  foreign key ("reply_to_id") references "comments"("id") on delete no action
);

CREATE INDEX "comments_site_page_status_created_idx" ON "comments" ("site_id","page_id","status","created_at" desc,"id" desc);

CREATE INDEX "comments_site_page_root_status_created_idx" ON "comments" ("site_id","page_id","root_id","status","created_at","id");

create table "site_actors" (
  "id" text not null,
  "site_id" text not null,
  "kind" text not null default 'guest',
  "display_name" text not null,
  "website_url" text,
  "status" text not null default 'active',
  "created_at" bigint not null,
  "updated_at" bigint not null,
  "user_id" text,
  "avatar_key" text,
  "notify" integer not null default 0,
  primary key ("id")
);

CREATE UNIQUE INDEX "site_actor_user_unique" ON "site_actors" ("site_id","user_id");

CREATE INDEX "site_actors_site_idx" ON "site_actors" ("site_id");

create table "guest_sessions" (
  "id" text not null,
  "site_id" text not null,
  "actor_id" text not null,
  "token_hash" text not null,
  "origin_hash" text,
  "expires_at" bigint not null,
  "revoked_at" bigint,
  "created_at" bigint not null,
  primary key ("id"),
  foreign key ("actor_id") references "site_actors"("id") on delete cascade
);

CREATE INDEX "guest_sessions_site_actor_idx" ON "guest_sessions" ("site_id","actor_id");

CREATE UNIQUE INDEX "guest_sessions_token_hash_unique" ON "guest_sessions" ("token_hash");

create table "comment_votes" (
  "id" text not null,
  "site_id" text not null,
  "comment_id" text not null,
  "actor_fingerprint" text not null,
  "value" integer not null,
  "created_at" bigint not null,
  "updated_at" bigint not null,
  primary key ("id"),
  foreign key ("comment_id") references "comments"("id") on delete cascade
);

CREATE INDEX "comment_votes_site_comment_idx" ON "comment_votes" ("site_id","comment_id");

CREATE UNIQUE INDEX "comment_votes_site_comment_fingerprint_unique" ON "comment_votes" ("site_id","comment_id","actor_fingerprint");

create table "idempotency_records" (
  "site_id" text not null,
  "scope" text not null,
  "key" text not null,
  "request_hash" text not null,
  "resource_id" text,
  "response_json" text,
  "expires_at" bigint not null,
  "created_at" bigint not null,
  primary key ("site_id", "scope", "key")
);

CREATE INDEX "idempotency_expires_idx" ON "idempotency_records" ("expires_at");

create table "outbox_events" (
  "id" text not null,
  "site_id" text not null,
  "aggregate_type" text not null,
  "aggregate_id" text not null,
  "event_type" text not null,
  "event_version" integer not null,
  "payload_json" text not null,
  "status" text not null default 'pending',
  "attempt_count" integer not null default 0,
  "available_at" bigint not null,
  "created_at" bigint not null,
  "dispatched_at" bigint,
  primary key ("id")
);

CREATE INDEX "outbox_status_available_idx" ON "outbox_events" ("status","available_at","id");

create table "rate_limit_windows" (
  "scope" text not null,
  "window_start" bigint not null,
  "count" integer not null default 0,
  primary key ("scope", "window_start")
);

create table "abuse_blocks" (
  "scope" text not null,
  "expires_at" bigint not null,
  primary key ("scope")
);

create table "deliveries" (
  "event_id" text not null,
  "channel" text not null,
  "sent_at" bigint not null,
  primary key ("event_id", "channel")
);

create table "privacy_requests" (
  "id" text not null,
  "subject" text not null,
  "kind" text not null,
  "created_at" bigint not null,
  "completed_at" bigint,
  primary key ("id")
);

CREATE UNIQUE INDEX "privacy_requests_subject_unique" ON "privacy_requests" ("subject");
