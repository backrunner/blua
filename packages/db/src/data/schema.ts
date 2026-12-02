import { desc, sql } from 'drizzle-orm';
import {
  type AnySQLiteColumn,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

export const pages = sqliteTable(
  'pages',
  {
    id: text('id').primaryKey(),
    siteId: text('site_id').notNull(),
    pageKey: text('page_key').notNull(),
    canonicalUrl: text('canonical_url'),
    title: text('title'),
    status: text('status', { enum: ['active', 'locked', 'hidden'] })
      .notNull()
      .default('active'),
    contentVersion: integer('content_version').notNull().default(1),
    commentCount: integer('comment_count').notNull().default(0),
    rootCount: integer('root_count').notNull().default(0),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    lastCommentedAt: integer('last_commented_at', { mode: 'timestamp_ms' }),
  },
  (table) => [
    uniqueIndex('pages_site_page_key_unique').on(table.siteId, table.pageKey),
    index('pages_site_status_idx').on(table.siteId, table.status),
  ],
);

export const comments = sqliteTable(
  'comments',
  {
    id: text('id').primaryKey(),
    siteId: text('site_id').notNull(),
    pageId: text('page_id')
      .notNull()
      .references(() => pages.id, { onDelete: 'cascade' }),
    parentId: text('parent_id').references((): AnySQLiteColumn => comments.id),
    rootId: text('root_id').references((): AnySQLiteColumn => comments.id),
    replyToId: text('reply_to_id').references((): AnySQLiteColumn => comments.id),
    depth: integer('depth').notNull().default(0),
    actorId: text('actor_id').notNull(),
    authorName: text('author_name').notNull().default(''),
    authorUrl: text('author_url'),
    avatarKey: text('avatar_key'),
    contentKey: text('content_key'),
    imageKey: text('image_key'),
    imageDescription: text('image_description'),
    imageWidth: integer('image_width'),
    imageHeight: integer('image_height'),
    sourceMarkdown: text('source_markdown').notNull(),
    safeHtml: text('safe_html').notNull(),
    plainText: text('plain_text').notNull(),
    rendererVersion: integer('renderer_version').notNull().default(1),
    status: text('status', { enum: ['pending', 'published', 'rejected', 'spam', 'deleted'] })
      .notNull()
      .default('pending'),
    statusReason: text('status_reason'),
    upVotes: integer('up_votes').notNull().default(0),
    downVotes: integer('down_votes').notNull().default(0),
    replyCount: integer('reply_count').notNull().default(0),
    version: integer('version').notNull().default(1),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    publishedAt: integer('published_at', { mode: 'timestamp_ms' }),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
  },
  (table) => [
    index('comments_public_roots_idx')
      .on(table.siteId, table.pageId, table.createdAt, table.id)
      .where(sql`parent_id is null and status in ('published','deleted')`),
    index('comments_public_thread_idx')
      .on(table.siteId, table.pageId, table.rootId, table.createdAt, table.id)
      .where(sql`status in ('published','deleted')`),
    index('comments_image_key_idx').on(table.imageKey),
    index('comments_site_image_idx').on(table.siteId, table.imageKey),
    index('comments_content_key_idx').on(table.contentKey),
    index('comments_actor_idx').on(table.siteId, table.actorId),
    index('comments_reply_target_idx').on(table.replyToId),
    index('comments_parent_idx').on(table.parentId),
    index('comments_site_page_status_created_idx').on(
      table.siteId,
      table.pageId,
      table.status,
      desc(table.createdAt),
      desc(table.id),
    ),
    index('comments_site_page_root_status_created_idx').on(
      table.siteId,
      table.pageId,
      table.rootId,
      table.status,
      table.createdAt,
      table.id,
    ),
  ],
);

export const siteActors = sqliteTable(
  'site_actors',
  {
    id: text('id').primaryKey(),
    siteId: text('site_id').notNull(),
    kind: text('kind', { enum: ['user', 'guest', 'service'] })
      .notNull()
      .default('guest'),
    displayName: text('display_name').notNull(),
    userId: text('user_id'),
    avatarKey: text('avatar_key'),
    notify: integer('notify', { mode: 'boolean' }).notNull().default(false),
    websiteUrl: text('website_url'),
    status: text('status', { enum: ['active', 'restricted', 'blocked'] })
      .notNull()
      .default('active'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    index('site_actors_site_idx').on(table.siteId),
    index('site_actors_avatar_idx').on(table.avatarKey),
    uniqueIndex('site_actor_user_unique').on(table.siteId, table.userId),
  ],
);

export const guestSessions = sqliteTable(
  'guest_sessions',
  {
    id: text('id').primaryKey(),
    siteId: text('site_id').notNull(),
    actorId: text('actor_id')
      .notNull()
      .references(() => siteActors.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    originHash: text('origin_hash'),
    authSessionId: text('auth_session_id'),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    revokedAt: integer('revoked_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    uniqueIndex('guest_sessions_token_hash_unique').on(table.tokenHash),
    index('guest_sessions_site_actor_idx').on(table.siteId, table.actorId),
  ],
);

export const commentVotes = sqliteTable(
  'comment_votes',
  {
    id: text('id').primaryKey(),
    siteId: text('site_id').notNull(),
    commentId: text('comment_id')
      .notNull()
      .references(() => comments.id, { onDelete: 'cascade' }),
    actorFingerprint: text('actor_fingerprint').notNull(),
    value: integer('value').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    uniqueIndex('comment_votes_site_comment_fingerprint_unique').on(
      table.siteId,
      table.commentId,
      table.actorFingerprint,
    ),
    index('comment_votes_site_comment_idx').on(table.siteId, table.commentId),
  ],
);

export const outboxEvents = sqliteTable(
  'outbox_events',
  {
    id: text('id').primaryKey(),
    siteId: text('site_id').notNull(),
    aggregateType: text('aggregate_type').notNull(),
    aggregateId: text('aggregate_id').notNull(),
    eventType: text('event_type').notNull(),
    eventVersion: integer('event_version').notNull(),
    payloadJson: text('payload_json').notNull(),
    status: text('status', { enum: ['pending', 'dispatching', 'dispatched', 'failed'] })
      .notNull()
      .default('pending'),
    attemptCount: integer('attempt_count').notNull().default(0),
    availableAt: integer('available_at', { mode: 'timestamp_ms' }).notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    dispatchedAt: integer('dispatched_at', { mode: 'timestamp_ms' }),
  },
  (table) => [index('outbox_status_available_idx').on(table.status, table.availableAt, table.id)],
);

export const idempotencyRecords = sqliteTable(
  'idempotency_records',
  {
    siteId: text('site_id').notNull(),
    scope: text('scope').notNull(),
    key: text('key').notNull(),
    requestHash: text('request_hash').notNull(),
    resourceId: text('resource_id'),
    responseJson: text('response_json'),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.siteId, table.scope, table.key] }),
    index('idempotency_expires_idx').on(table.expiresAt),
  ],
);

// Fixed-window rate limiting counters; window_start is the epoch second of
// the containing window boundary (window-aligned, not per-request).
export const rateLimitWindows = sqliteTable(
  'rate_limit_windows',
  {
    scope: text('scope').notNull(),
    windowStart: integer('window_start').notNull(),
    count: integer('count').notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.scope, table.windowStart] })],
);

export const privacyRequests = sqliteTable('privacy_requests', {
  id: text('id').primaryKey(),
  subject: text('subject').notNull().unique(),
  kind: text('kind', { enum: ['site', 'account'] }).notNull(),
  createdAt: integer('created_at').notNull(),
  completedAt: integer('completed_at'),
});
export const abuseBlocks = sqliteTable('abuse_blocks', {
  scope: text('scope').primaryKey(),
  expiresAt: integer('expires_at').notNull(),
});
export const deliveries = sqliteTable(
  'deliveries',
  {
    eventId: text('event_id').notNull(),
    channel: text('channel').notNull(),
    sentAt: integer('sent_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.channel] })],
);

export const accountBans = sqliteTable('account_bans', {
  userId: text('user_id').primaryKey(),
  createdAt: integer('created_at').notNull(),
});

export const replyReads = sqliteTable(
  'reply_reads',
  {
    actorId: text('actor_id')
      .notNull()
      .references(() => siteActors.id, { onDelete: 'cascade' }),
    commentId: text('comment_id')
      .notNull()
      .references(() => comments.id, { onDelete: 'cascade' }),
    readAt: integer('read_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.actorId, t.commentId] })],
);
