import { controlSchema, dataSchema } from '@blua/db';
import { getTableColumns, getTableName } from 'drizzle-orm';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import { z } from 'zod';
import type { OpenAPIHono } from '@hono/zod-openapi';
import type { AppEnvironment } from './app.js';
import { completeErasure } from './accounts.js';
import { ARCHIVE_BYTES, readLimitedBody } from './lib/request-body.js';

const controlTables = [
  controlSchema.sites,
  controlSchema.siteOrigins,
  controlSchema.shardAssignments,
  controlSchema.user,
  controlSchema.account,
  controlSchema.session,
  controlSchema.verification,
  controlSchema.rateLimit,
];
const dataTables = [
  dataSchema.pages,
  dataSchema.siteActors,
  dataSchema.guestSessions,
  dataSchema.comments,
  dataSchema.commentVotes,
  dataSchema.outboxEvents,
  dataSchema.idempotencyRecords,
  dataSchema.rateLimitWindows,
  dataSchema.privacyRequests,
  dataSchema.abuseBlocks,
  dataSchema.accountBans,
  dataSchema.deliveries,
  dataSchema.replyReads,
];
const scalar = z.union([z.string(), z.number().finite(), z.null()]);
const records = z.record(z.string(), z.array(z.record(z.string(), scalar)));
const archiveSchema = z.strictObject({
  version: z.literal(1),
  id: z.uuid(),
  created: z.number(),
  control: records,
  data: records,
  objects: z.record(
    z
      .string()
      .regex(
        /^(?:(?:avatars|erased)\/[0-9a-f-]{36}|bodies\/[0-9a-f]{64}-[0-9a-f-]{36}|profiles\/[0-9a-f]{64})$/,
      ),
    z.string(),
  ),
});
type Archive = z.infer<typeof archiveSchema>;
function base64(bytes: Uint8Array) {
  let value = '';
  for (let i = 0; i < bytes.length; i += 8192)
    value += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(value);
}
const unbase64 = (s: string) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));
async function encryptionKey(secret: string) {
  const raw = unbase64(secret);
  if (raw.length !== 32) throw new Error('Expected a 256-bit backup key');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
const textEncoder = new TextEncoder();
async function readTables(db: D1Database, tables: SQLiteTable[], reserve: (size: number) => void) {
  const contents: Archive['data'] = {};
  for (const table of tables) {
    const name = getTableName(table);
    const columnCount = Object.keys(getTableColumns(table)).length;
    const orderBy = Array.from({ length: Math.min(3, columnCount) }, (_, i) => i + 1).join(',');
    const rows: Archive['data'][string] = [];
    for (;;) {
      const page = await db
        .prepare('select * from "' + name + '" order by ' + orderBy + ' limit 50 offset ?')
        .bind(rows.length)
        .all<Record<string, string | number | null>>();
      for (const row of page.results) {
        reserve(textEncoder.encode(JSON.stringify(row)).byteLength);
        rows.push(row);
      }
      if (page.results.length < 50) break;
    }
    contents[name] = rows;
  }
  return contents;
}
export async function snapshot(env: Env) {
  if (!env.BACKUP_KEY) throw new Error('Backup key required');
  const objects: Record<string, string> = {};
  let used = 28;
  function reserve(size: number) {
    used += size;
    if (used > ARCHIVE_BYTES)
      throw new RangeError('Archive exceeds the interactive restore size limit');
  }
  async function include(key: string, listedSize?: number) {
    if (Object.hasOwn(objects, key)) return;
    const size = listedSize ?? (await env.CONTENT.head(key))?.size;
    if (size === undefined || !Number.isSafeInteger(size) || size < 0)
      throw new Error('Missing object size during backup');
    reserve(4 * Math.ceil(size / 3) + key.length + 5);
    const obj = await env.CONTENT.get(key);
    if (!obj) throw new Error('Missing object during backup');
    objects[key] = base64(new Uint8Array(await obj.arrayBuffer()));
  }
  for (const prefix of ['avatars/', 'profiles/', 'erased/']) {
    let cursor: string | undefined;
    do {
      const page = await env.CONTENT.list({ prefix, ...(cursor ? { cursor } : {}) });
      for (const item of page.objects) {
        await include(item.key, item.size);
      }
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
  }
  const data = await readTables(env.DATA_00, dataTables, reserve);
  for (const row of data.comments ?? []) {
    for (const key of [row.content_key, row.image_key]) {
      if (typeof key !== 'string') continue;
      await include(key);
    }
  }
  const archive: Archive = {
    version: 1,
    id: crypto.randomUUID(),
    created: Date.now(),
    objects,
    control: await readTables(env.CONTROL, controlTables, reserve),
    data,
  };
  const encoded = new TextEncoder().encode(JSON.stringify(archive));
  if (encoded.byteLength + 28 > ARCHIVE_BYTES)
    throw new RangeError('Archive exceeds the interactive restore size limit');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    await encryptionKey(env.BACKUP_KEY),
    encoded,
  );
  const out = new Uint8Array(12 + cipher.byteLength);
  out.set(iv);
  out.set(new Uint8Array(cipher), 12);
  await env.CONTENT.put('backups/' + archive.id, out);
  return archive.id;
}
export function orderCommentsForRestore<T extends Record<string, unknown>>(
  rows: readonly T[],
): T[] {
  const sorted = [...rows].sort((a, b) => Number(a.depth) - Number(b.depth));
  const byId = new Map<string, T>();
  for (const row of sorted) {
    if (typeof row.id === 'string') byId.set(row.id, row);
  }
  const ordered: T[] = [];
  const state = new Map<string, 1 | 2>();
  const visit = (row: T) => {
    const id = typeof row.id === 'string' ? row.id : null;
    if (id !== null) {
      if (state.has(id)) return;
      state.set(id, 1);
    }
    for (const key of ['root_id', 'parent_id', 'reply_to_id'] as const) {
      const ref = row[key];
      if (typeof ref === 'string' && ref !== id) {
        const dep = byId.get(ref);
        if (dep) visit(dep);
      }
    }
    if (id !== null) state.set(id, 2);
    ordered.push(row);
  };
  for (const row of sorted) visit(row);
  return ordered;
}
function inserts(db: D1Database, tables: SQLiteTable[], contents: Archive['data']) {
  const statements: D1PreparedStatement[] = [];
  if (tables.includes(dataSchema.replyReads)) contents.reply_reads ??= [];
  if (Object.keys(contents).length !== tables.length)
    throw new Error('Archive table count mismatch');
  for (const table of tables) {
    const name = getTableName(table);
    const columns = Object.values(getTableColumns(table)).map((c) => c.name);
    const sourceRows = contents[name];
    if (!sourceRows) throw new Error('Missing table ' + name);
    // Every referenced root, structural parent, and addressed reply target must
    // be inserted before the row referencing it, independent of depth or clock.
    const rows = name === 'comments' ? orderCommentsForRestore(sourceRows) : sourceRows;
    for (const row of rows) {
      if (name === 'comments') {
        row.content_key ??= null;
        row.image_key ??= null;
        row.image_description ??= null;
        row.image_width ??= null;
        row.image_height ??= null;
      }
      if (name === 'guest_sessions' && !Object.hasOwn(row, 'auth_session_id'))
        row.auth_session_id = null;
      if (
        Object.keys(row).length !== columns.length ||
        !columns.every((c) => Object.hasOwn(row, c))
      )
        throw new Error('Archive column mismatch');
      statements.push(
        db
          .prepare(
            'insert into "' +
              name +
              '" (' +
              columns.map((c) => '"' + c + '"').join(',') +
              ') values (' +
              columns.map(() => '?').join(',') +
              ')',
          )
          .bind(...columns.map((c) => row[c])),
      );
    }
  }
  return statements;
}
export function registerArchives(app: OpenAPIHono<AppEnvironment>) {
  app.get('/v1/admin/backups', async (c) => {
    const cursor = c.req.query('cursor');
    const page = await c.env.CONTENT.list({
      prefix: 'backups/',
      ...(cursor ? { cursor } : {}),
    });
    return c.json({
      items: page.objects.map((o) => ({
        id: o.key.slice(8),
        created: o.uploaded.toISOString(),
        size: o.size,
      })),
      cursor: page.truncated ? page.cursor : null,
    });
  });
  app.post('/v1/admin/backups', async (c) => {
    if (!c.env.BACKUP_KEY || c.env.MAINTENANCE_MODE !== '1')
      return c.json({ code: 'backup_requires_maintenance_and_key' }, 409);
    try {
      return c.json({ id: await snapshot(c.env) }, 201);
    } catch (error) {
      if (error instanceof RangeError) return c.json({ code: 'archive_too_large' }, 413);
      throw error;
    }
  });
  app.get('/v1/admin/backups/:id', async (c) => {
    const key = z.uuid().parse(c.req.param('id'));
    const object = await c.env.CONTENT.get('backups/' + key);
    if (!object) return c.notFound();
    return new Response(object.body, {
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': 'attachment; filename="blua-' + key + '.backup"',
      },
    });
  });
  app.post('/v1/admin/restore', async (c) => {
    const env = c.env;
    if (!env.BACKUP_KEY || env.MAINTENANCE_MODE !== '1')
      return c.json({ code: 'restore_requires_maintenance_and_key' }, 409);
    const bytes = await readLimitedBody(c.req.raw, ARCHIVE_BYTES);
    let archive: Archive;
    try {
      const plaintext = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: bytes.slice(0, 12) },
        await encryptionKey(env.BACKUP_KEY),
        bytes.slice(12),
      );
      archive = archiveSchema.parse(JSON.parse(new TextDecoder().decode(plaintext)));
    } catch {
      return c.json({ code: 'invalid_archive' }, 400);
    }
    if (!archive.control.auth_users?.some((u) => u.id === env.ADMIN_USER_ID))
      return c.json({ code: 'archive_owner_mismatch' }, 409);
    // Restore into an isolated target. Mark each store in the same transaction
    // as its data; if a later store fails, only this archive may resume.
    const groups = [
      { db: env.DATA_00, tables: dataTables, contents: archive.data, group: 'data' },
      { db: env.CONTROL, tables: controlTables, contents: archive.control, group: 'control' },
    ];
    const ready = [];
    for (const { db, tables, contents, group } of groups) {
      await db
        .prepare(
          'create table if not exists restore_marker (store text primary key, archive text not null)',
        )
        .run();
      const marker = await db
        .prepare('select archive from restore_marker where store=?')
        .bind(group)
        .first<{ archive: string }>();
      if (marker && marker.archive !== archive.id)
        return c.json({ code: 'restore_target_in_use' }, 409);
      if (marker) continue;
      for (const table of tables) {
        const name = getTableName(table);
        // A fresh target may contain the locally provisioned recovery operator.
        if (
          [
            'auth_accounts',
            'auth_sessions',
            'auth_rate_limits',
            'auth_users',
            'privacy_requests',
          ].includes(name)
        )
          continue;
        if (await db.prepare('select 1 as occupied from "' + name + '" limit 1').first())
          return c.json({ code: 'restore_requires_empty_target' }, 409);
      }
      if (
        group === 'control' &&
        (await db
          .prepare('select id from auth_users where id<>? limit 1')
          .bind(env.ADMIN_USER_ID)
          .first())
      )
        return c.json({ code: 'restore_requires_empty_target' }, 409);
      const requests = inserts(db, tables, contents);
      if (group === 'control')
        for (const name of ['auth_users', 'auth_rate_limits'])
          requests.unshift(db.prepare('delete from ' + name));
      ready.push({
        db,
        statements: [
          ...requests,
          db
            .prepare('insert into restore_marker(store,archive) values(?,?)')
            .bind(group, archive.id),
        ],
      });
    }
    for (const [key, value] of Object.entries(archive.objects)) {
      // Preserve the current independently copied erasure record on recovery.
      if (key.startsWith('erased/') && (await env.CONTENT.head(key))) continue;
      await env.CONTENT.put(key, unbase64(value));
    }
    for (const { db, statements } of ready) await db.batch(statements);
    // The controller copies the current suppression ledger to the target bucket before restore.
    let cursor: string | undefined;
    do {
      const page = await env.CONTENT.list({ prefix: 'erased/', ...(cursor ? { cursor } : {}) });
      for (const obj of page.objects) {
        const ticket = await env.CONTENT.get(obj.key);
        if (!ticket) throw new Error('Missing erasure record');
        const entry = z
          .object({ id: z.uuid(), kind: z.enum(['site', 'account']), subject: z.string() })
          .parse(await ticket.json());
        await env.DATA_00.prepare(
          'insert into privacy_requests(id,kind,subject,created_at) values(?,?,?,?) on conflict(subject) do update set completed_at=null',
        )
          .bind(entry.id, entry.kind, entry.subject, Date.now())
          .run();
        const current = await env.DATA_00.prepare('select id from privacy_requests where subject=?')
          .bind(entry.subject)
          .first<{ id: string }>();
        if (current) await completeErasure(env, current.id);
      }
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    // Invalidate restored capabilities, including cached creation responses.
    await env.CONTROL.batch(
      ['auth_sessions', 'auth_verifications'].map((t) => env.CONTROL.prepare('delete from ' + t)),
    );
    await env.DATA_00.batch(
      ['guest_sessions', 'idempotency_records'].map((t) => env.DATA_00.prepare('delete from ' + t)),
    );
    return c.json({ id: archive.id });
  });
}
