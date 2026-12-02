import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const sites = sqliteTable(
  'sites',
  {
    id: text('id').primaryKey(),
    siteKey: text('site_key').notNull(),
    name: text('name').notNull(),
    policyJson: text('policy_json').notNull().default('{}'),
    status: text('status', {
      enum: ['unverified', 'probation', 'active', 'restricted', 'suspended', 'terminated'],
    })
      .notNull()
      .default('unverified'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [uniqueIndex('sites_site_key_unique').on(table.siteKey)],
);

export const siteOrigins = sqliteTable(
  'site_origins',
  {
    id: text('id').primaryKey(),
    siteId: text('site_id')
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    origin: text('origin').notNull(),
    status: text('status', { enum: ['pending', 'active', 'revoked'] })
      .notNull()
      .default('pending'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    uniqueIndex('site_origins_site_origin_unique').on(table.siteId, table.origin),
    index('site_origins_site_status_idx').on(table.siteId, table.status),
  ],
);

export const shardAssignments = sqliteTable('shard_assignments', {
  siteId: text('site_id')
    .primaryKey()
    .references(() => sites.id, { onDelete: 'cascade' }),
  shardKey: text('shard_key').notNull(),
  version: integer('version').notNull().default(1),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
});

// Better Auth maps model property names to these physical columns through Drizzle.
const timestamp = (name: string) => integer(name, { mode: 'timestamp_ms' });
export const user = sqliteTable('auth_users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: integer('email_verified', { mode: 'boolean' }).notNull().default(false),
  image: text('image'),
  createdAt: timestamp('created_at').notNull(),
  updatedAt: timestamp('updated_at').notNull(),
});
export const session = sqliteTable(
  'auth_sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    token: text('token').notNull().unique(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').notNull(),
    updatedAt: timestamp('updated_at').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
  },
  (t) => [index('auth_session_user_idx').on(t.userId)],
);
export const account = sqliteTable(
  'auth_accounts',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    password: text('password'),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at'),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
    scope: text('scope'),
    createdAt: timestamp('created_at').notNull(),
    updatedAt: timestamp('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('auth_provider_account_idx').on(t.providerId, t.accountId),
    index('auth_account_user_idx').on(t.userId),
  ],
);
export const verification = sqliteTable(
  'auth_verifications',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').notNull(),
    updatedAt: timestamp('updated_at').notNull(),
  },
  (t) => [index('auth_verification_identifier_idx').on(t.identifier)],
);
export const rateLimit = sqliteTable('auth_rate_limits', {
  id: text('id').primaryKey(),
  key: text('key').unique().notNull(),
  count: integer('count').notNull(),
  lastRequest: integer('last_request').notNull(),
});
