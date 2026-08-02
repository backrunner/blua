import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const sites = sqliteTable(
  'sites',
  {
    id: text('id').primaryKey(),
    siteKey: text('site_key').notNull(),
    name: text('name').notNull(),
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
