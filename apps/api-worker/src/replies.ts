import { decodeCursor, encodeCursor } from '@blua/domain';
import { articleLink, replyRelations, visibleReply } from '@blua/services';
import type { OpenAPIHono } from '@hono/zod-openapi';
import { z } from 'zod';
import { siteActor } from './accounts.js';
import type { AppEnvironment } from './app.js';

const path = '/v1/sites/:siteKey/account/replies';
const toActor = `c.site_id=? and a.id=? and ${visibleReply}`;
const published = 'coalesce(c.published_at,c.created_at)';
interface Reply {
  id: string;
  name: string;
  excerpt: string;
  page: string;
  canonical_url: string | null;
  published: number;
  read_at: number | null;
}
export function registerReplyInbox(app: OpenAPIHono<AppEnvironment>) {
  app.get(path, async (c) => {
    const actor = await siteActor(c.env, c.req.param('siteKey'), c.req.raw);
    if (!actor) return c.json({ code: 'sign_in_required' }, 401);
    const cursor = c.req.query('cursor');
    const scope = c.env.CURSOR_SECRET + '\nreply-inbox\n' + actor.id;
    const position = cursor ? await decodeCursor(cursor, scope) : null;
    if (cursor && position?.sort !== 'newest') return c.json({ code: 'cursor_invalid' }, 400);
    const after = position ? `and (${published} < ? or (${published}=? and c.id<?))` : '';
    const rows = await c.env.DATA_00.prepare(
      `select c.id,c.author_name as name,substr(c.plain_text,1,240) as excerpt,
      coalesce(p.title,p.page_key) as page,p.canonical_url,${published} as published,seen.read_at
      ${replyRelations} left join reply_reads seen on seen.comment_id=c.id and seen.actor_id=a.id
      where ${toActor} ${after} order by ${published} desc,c.id desc limit 21`,
    )
      .bind(
        actor.site_id,
        actor.id,
        ...(position ? [position.lastCreatedAt, position.lastCreatedAt, position.lastId] : []),
      )
      .all<Reply>();
    const origins = new Set(
      (
        await c.env.CONTROL.prepare(
          "select origin from site_origins where site_id=? and status='active'",
        )
          .bind(actor.site_id)
          .all<{ origin: string }>()
      ).results.map((row) => row.origin),
    );
    const items = rows.results.slice(0, 20).map((r) => ({
      id: r.id,
      name: r.name,
      excerpt: r.excerpt,
      page: r.page,
      url: articleLink(r.canonical_url, origins),
      publishedAt: new Date(r.published).toISOString(),
      read: r.read_at !== null,
    }));
    const last = rows.results[19];
    const nextCursor =
      rows.results.length > 20 && last
        ? await encodeCursor(
            { sort: 'newest', lastCreatedAt: last.published, lastId: last.id },
            scope,
          )
        : null;
    return c.json({ items, nextCursor });
  });
  app.put(path + '/:id/read', async (c) => {
    const actor = await siteActor(c.env, c.req.param('siteKey') ?? '', c.req.raw);
    if (!actor) return c.json({ code: 'sign_in_required' }, 401);
    const result = await c.env.DATA_00.prepare(
      `insert into reply_reads(actor_id,comment_id,read_at)
      select a.id,c.id,? ${replyRelations} where ${toActor} and c.id=?
      on conflict(actor_id,comment_id) do update set read_at=reply_reads.read_at returning comment_id`,
    )
      .bind(Date.now(), actor.site_id, actor.id, c.req.param('id'))
      .first();
    return result ? c.body(null, 204) : c.notFound();
  });
  app.post('/v1/sites/:siteKey/account/comment-state', async (c) => {
    const actor = await siteActor(c.env, c.req.param('siteKey'), c.req.raw);
    if (!actor) return c.json({ code: 'sign_in_required' }, 401);
    const { ids } = z
      .strictObject({ ids: z.array(z.string().min(1).max(64)).min(1).max(80) })
      .parse(await c.req.json());
    const rows = await c.env.DATA_00.prepare(
      `select c.id,case when c.actor_id=? then 1 else 0 end as own,v.value
      from comments c join pages p on p.id=c.page_id and p.site_id=c.site_id
      join comments root on root.id=coalesce(c.root_id,c.id) and root.page_id=c.page_id and root.site_id=c.site_id
      left join comment_votes v on v.site_id=c.site_id and v.comment_id=c.id and v.actor_fingerprint=?
      where c.site_id=? and c.id in (${ids.map(() => '?').join(',')}) and c.status='published'
      and p.status<>'hidden' and root.status in ('published','deleted') and (c.actor_id=? or v.value is not null)`,
    )
      .bind(actor.id, 'guest:' + actor.id, actor.site_id, ...ids, actor.id)
      .all<{ id: string; own: number; value: number | null }>();
    return c.json({
      items: rows.results.map((r) => ({
        id: r.id,
        own: Boolean(r.own),
        vote: r.value === 1 ? 'up' : r.value === -1 ? 'down' : null,
      })),
    });
  });
}
