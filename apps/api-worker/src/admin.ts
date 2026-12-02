import type { OpenAPIHono } from '@hono/zod-openapi';
import { z } from 'zod';
import { dataSchema, createDataDatabase } from '@blua/db';
import { sitePolicySchema } from '@blua/services';
import { eq, and, isNull, ne } from 'drizzle-orm';
import type { AppEnvironment } from './app.js';
import { adminGuard } from './auth.js';
import { completeErasure } from './accounts.js';
import { recountPage } from './lib/counts.js';
import { buildOutboxEventRow } from './lib/outbox.js';
import { registerArchives } from './archives.js';

const originSchema = z
  .url()
  .max(300)
  .refine((v) => {
    const url = new URL(v);
    return (
      url.origin === v &&
      (url.protocol === 'https:' ||
        (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
    );
  });
export function registerAdmin(app: OpenAPIHono<AppEnvironment>) {
  app.use('/v1/admin/*', adminGuard);
  app.get('/v1/admin/sites', async (c) => {
    const rows = await c.env.CONTROL.prepare(
      'select id,site_key,name,policy_json,status from sites order by name',
    ).all<{ id: string; site_key: string; name: string; policy_json: string; status: string }>();
    const origins = await c.env.CONTROL.prepare(
      "select site_id,origin from site_origins where status='active' order by origin",
    ).all<{ site_id: string; origin: string }>();
    const bySite = new Map<string, string[]>();
    for (const row of origins.results) {
      const values = bySite.get(row.site_id) ?? [];
      values.push(row.origin);
      bySite.set(row.site_id, values);
    }
    return c.json(
      rows.results.map((row) => ({
        key: row.site_key,
        origins: bySite.get(row.id) ?? [],
        name: row.name,
        status: row.status,
        policy: sitePolicySchema.parse(JSON.parse(row.policy_json)),
      })),
    );
  });
  app.post('/v1/admin/sites', async (c) => {
    const body = z
      .strictObject({
        key: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
        name: z.string().trim().min(1).max(200),
        origins: z.array(originSchema).min(1).max(50),
      })
      .parse(await c.req.json());
    const db = c.env.CONTROL;
    if (await db.prepare('select id from sites where site_key=?').bind(body.key).first())
      return c.json({ code: 'site_exists' }, 409);
    const id = crypto.randomUUID(),
      now = Date.now();
    await db.batch([
      db
        .prepare(
          "insert into sites(id,site_key,name,status,created_at,updated_at) values(?,?,?,'active',?,?)",
        )
        .bind(id, body.key, body.name, now, now),
      db
        .prepare(
          "insert into shard_assignments(site_id,shard_key,updated_at) values(?,'DATA_00',?)",
        )
        .bind(id, now),
      ...[...new Set(body.origins)].map((origin) =>
        db
          .prepare(
            "insert into site_origins(id,site_id,origin,status,created_at) values(?,?,?,'active',?)",
          )
          .bind(crypto.randomUUID(), id, origin, now),
      ),
    ]);
    return c.json({ key: body.key }, 201);
  });
  app.put('/v1/admin/sites/:key/origins', async (c) => {
    const { origins } = z
      .strictObject({ origins: z.array(originSchema).min(1).max(50) })
      .parse(await c.req.json());
    const db = c.env.CONTROL;
    const site = await db
      .prepare('select id from sites where site_key=?')
      .bind(c.req.param('key'))
      .first<{ id: string }>();
    if (!site) return c.notFound();
    const now = Date.now();
    await db.batch([
      db.prepare('delete from site_origins where site_id=?').bind(site.id),
      ...[...new Set(origins)].map((origin) =>
        db
          .prepare(
            "insert into site_origins(id,site_id,origin,status,created_at) values(?,?,?,'active',?)",
          )
          .bind(crypto.randomUUID(), site.id, origin, now),
      ),
      db.prepare('update sites set updated_at=? where id=?').bind(now, site.id),
    ]);
    return c.json({ ok: true });
  });
  app.put('/v1/admin/sites/:key/policy', async (c) => {
    const policy = sitePolicySchema.parse(await c.req.json());
    const changed = await c.env.CONTROL.prepare(
      'update sites set policy_json=?,updated_at=? where site_key=? returning id',
    )
      .bind(JSON.stringify(policy), Date.now(), c.req.param('key'))
      .first();
    return changed ? c.json(policy) : c.notFound();
  });
  app.get('/v1/admin/comments', async (c) => {
    const input = z
      .object({
        site: z.string().min(1),
        q: z.string().max(200).default(''),
        status: z.enum(['published', 'pending', 'spam', 'rejected', 'deleted']).optional(),
        before: z.string().max(64).optional(),
      })
      .parse(c.req.query());
    const site = await c.env.CONTROL.prepare('select id from sites where site_key=?')
      .bind(input.site)
      .first<{ id: string }>();
    if (!site) return c.notFound();
    const predicates = ['c.site_id=?'];
    const params: string[] = [site.id];
    if (input.q) {
      const term = '%' + input.q.toLowerCase().replace(/[!%_]/g, (m) => '!' + m) + '%';
      predicates.push(
        "(lower(c.plain_text) like ? escape '!' or lower(c.author_name) like ? escape '!' or lower(p.page_key) like ? escape '!')",
      );
      params.push(term, term, term);
    }
    if (input.before) {
      predicates.push('c.id<?');
      params.push(input.before);
    }
    if (input.status) {
      predicates.push('c.status=?');
      params.push(input.status);
    }
    const query =
      'select c.id,c.actor_id,c.author_name,c.plain_text,c.image_description,c.status,c.status_reason,c.created_at,c.version,p.page_key,a.status as actor_status from comments c join pages p on p.id=c.page_id left join site_actors a on a.id=c.actor_id where ' +
      predicates.join(' and ') +
      ' order by c.id desc limit 51';
    const rows = (
      await c.env.DATA_00.prepare(query)
        .bind(...params)
        .all<{ id: string }>()
    ).results;
    return c.json({ items: rows.slice(0, 50), next: rows.length > 50 ? rows[49]?.id : null });
  });
  app.patch('/v1/admin/comments/:id', async (c) => {
    const input = z
      .strictObject({
        status: z.enum(['published', 'rejected', 'spam', 'pending']),
        version: z.number().int().positive(),
      })
      .parse(await c.req.json());
    const db = createDataDatabase(c.env.DATA_00),
      table = dataSchema.comments;
    const [row] = await db
      .select()
      .from(table)
      .where(eq(table.id, c.req.param('id')))
      .limit(1);
    if (!row || row.deletedAt || row.status === 'deleted' || row.actorId === 'erased')
      return c.notFound();
    const now = new Date();
    const condition = and(
      eq(table.id, row.id),
      eq(table.version, input.version),
      ne(table.status, 'deleted'),
      isNull(table.deletedAt),
    );
    const [changed] = await db.batch([
      db
        .update(table)
        .set({
          status: input.status,
          ...(['rejected', 'spam'].includes(input.status)
            ? { imageKey: null, imageDescription: null, imageWidth: null, imageHeight: null }
            : {}),
          statusReason: 'operator',
          version: row.version + 1,
          publishedAt: input.status === 'published' ? (row.publishedAt ?? now) : null,
          updatedAt: now,
        })
        .where(condition)
        .returning({ id: table.id }),
      ...recountPage(db, row.pageId),
      ...(row.version === input.version &&
      row.status !== 'published' &&
      input.status === 'published' &&
      row.parentId
        ? [
            db.insert(dataSchema.outboxEvents).values(
              buildOutboxEventRow(row.siteId, c.get('requestId'), 'comment.created.v1', row.id, {
                commentId: row.id,
              }),
            ),
          ]
        : []),
    ]);
    if (!changed.length) return c.json({ code: 'version_conflict' }, 409);
    if (row.imageKey && ['rejected', 'spam'].includes(input.status))
      await c.env.CONTENT.delete(row.imageKey);
    return c.json({ ok: true });
  });
  app.put('/v1/admin/actors/:id/status', async (c) => {
    const { status } = z
      .strictObject({ status: z.enum(['active', 'blocked']) })
      .parse(await c.req.json());
    const row = await c.env.DATA_00.prepare(
      'update site_actors set status=?,updated_at=? where id=? returning id',
    )
      .bind(status, Date.now(), c.req.param('id'))
      .first();
    return row ? c.json({ ok: true }) : c.notFound();
  });
  app.get('/v1/admin/erasure', async (c) =>
    c.json(
      (
        await c.env.DATA_00.prepare(
          'select id,kind,created_at from privacy_requests where completed_at is null order by created_at limit 100',
        ).all()
      ).results,
    ),
  );
  app.post('/v1/admin/erasure/:id/complete', async (c) =>
    (await completeErasure(c.env, c.req.param('id'))) ? c.json({ ok: true }) : c.notFound(),
  );
  app.get('/v1/admin/accounts', async (c) => {
    const email = z
      .string()
      .trim()
      .max(254)
      .parse(c.req.query('email') ?? '');
    if (!email) return c.json([]);
    const user = await c.env.CONTROL.prepare('select id,email,name from auth_users where email=?')
      .bind(email.toLowerCase())
      .first<{ id: string; email: string; name: string }>();
    if (!user) return c.json([]);
    const blocked = await c.env.DATA_00.prepare('select user_id from account_bans where user_id=?')
      .bind(user.id)
      .first();
    return c.json([{ ...user, blocked: Boolean(blocked) }]);
  });
  app.put('/v1/admin/accounts/:id/ban', async (c) => {
    const { blocked } = z.strictObject({ blocked: z.boolean() }).parse(await c.req.json());
    const id = c.req.param('id');
    if (!(await c.env.CONTROL.prepare('select id from auth_users where id=?').bind(id).first()))
      return c.notFound();
    if (blocked)
      await c.env.DATA_00.prepare(
        'insert into account_bans(user_id,created_at) values(?,?) on conflict do nothing',
      )
        .bind(id, Date.now())
        .run();
    else await c.env.DATA_00.prepare('delete from account_bans where user_id=?').bind(id).run();
    return c.json({ ok: true });
  });
  app.get('/v1/admin/blocks', async (c) =>
    c.json(
      (
        await c.env.DATA_00.prepare(
          'select scope,expires_at from abuse_blocks where expires_at>? order by expires_at limit 100',
        )
          .bind(Date.now())
          .all()
      ).results,
    ),
  );
  app.delete('/v1/admin/blocks/:scope', async (c) => {
    await c.env.DATA_00.prepare('delete from abuse_blocks where scope=?')
      .bind(c.req.param('scope'))
      .run();
    return c.body(null, 204);
  });
  registerArchives(app);
}
