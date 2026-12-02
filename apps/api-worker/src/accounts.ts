import { base64 } from './lib/base64.js';
import { hashGuestToken } from '@blua/domain';
import { z } from 'zod';
import type { OpenAPIHono } from '@hono/zod-openapi';
import type { AppEnvironment } from './app.js';
import { currentSession, currentUser } from './auth.js';
import { buildNewGuestIdentity, GUEST_TOKEN_HEADER } from './lib/guest.js';
import { isActiveOrigin, resolveSiteContext } from './lib/site.js';
import { publicOrigin } from './settings.js';
import { readBody, eraseBodies, storedImageType } from './lib/content.js';
import { AVATAR_BYTES } from './lib/request-body.js';
import { readAvatar } from './lib/avatar.js';
import { bearerActor, type SiteActor as Actor } from './lib/site-session.js';
import { sha256Hex } from './lib/hash.js';

export async function siteActor(env: Env, key: string, request: Request) {
  const token = request.headers.get(GUEST_TOKEN_HEADER);

  const site = await resolveSiteContext(env, key, request);
  if (!site) return null;
  const origin = request.headers.get('Origin');
  if (!token) {
    if ((origin || request.method !== 'GET') && origin !== publicOrigin(env)) return null;
    const user = await currentUser(request, env);
    if (!user) return null;
    return env.DATA_00.prepare(
      `select a.id,a.site_id,a.user_id,a.display_name,a.avatar_key,a.notify,
      case when b.user_id is not null then 'blocked' else a.status end as status
      from site_actors a left join account_bans b on b.user_id=a.user_id where a.user_id=? and a.site_id=?`,
    )
      .bind(user.id, site.site.id)
      .first<Actor>();
  }
  return bearerActor(env, site, request, token);
}
const avatarPrefix = 'avatars/';
const pngMetadata = { httpMetadata: { contentType: 'image/png' } };
function actorProfile(actor: Actor) {
  return {
    name: actor.display_name,
    avatarKey: actor.avatar_key,
    notify: Boolean(actor.notify),
    registered: Boolean(actor.user_id),
  };
}
const profileKey = async (user: string) => 'profiles/' + (await sha256Hex(user));
function defaultName(user: { name: string; email: string }) {
  return user.name.trim() && user.name.trim().toLowerCase() !== user.email.toLowerCase()
    ? user.name.trim().slice(0, 80)
    : 'Member';
}
async function exportImage(env: Env, key: string) {
  const file = await env.CONTENT.get(key);
  if (!file) return null;
  const data = new Uint8Array(await file.arrayBuffer());
  return {
    type: storedImageType(key),
    base64: base64(data),
  };
}
async function personalData(env: Env, actor: Actor) {
  const db = env.DATA_00;
  const [comments, votes, reads] = await db.batch<Record<string, string | number | null>>([
    db
      .prepare(
        'select id,page_id,parent_id,content_key,image_key,image_description,source_markdown,status,created_at,updated_at from comments where site_id=? and actor_id=? order by created_at',
      )
      .bind(actor.site_id, actor.id),
    db
      .prepare(
        'select comment_id,value,created_at from comment_votes where site_id=? and actor_fingerprint=?',
      )
      .bind(actor.site_id, 'guest:' + actor.id),
    db.prepare('select comment_id,read_at from reply_reads where actor_id=?').bind(actor.id),
  ]);
  return {
    profile: {
      ...actorProfile(actor),
      avatar: actor.avatar_key ? await exportImage(env, avatarPrefix + actor.avatar_key) : null,
    },
    siteId: actor.site_id,
    comments: await Promise.all(
      (comments?.results ?? []).map(
        async ({ content_key, image_key, source_markdown, ...row }) => ({
          ...row,
          ...(typeof image_key === 'string' ? { image: await exportImage(env, image_key) } : {}),
          source_markdown: await readBody(
            env,
            typeof content_key === 'string' ? content_key : null,
            String(source_markdown ?? ''),
          ),
        }),
      ),
    ),
    votes: votes?.results,
    readReplies: reads?.results,
  };
}
async function requestErasure(env: Env, kind: 'site' | 'account', id: string) {
  const db = env.DATA_00;
  const subject = kind + '/' + id;
  await db
    .prepare(
      'insert into privacy_requests(id,subject,kind,created_at) values(?,?,?,?) on conflict(subject) do nothing',
    )
    .bind(crypto.randomUUID(), subject, kind, Date.now())
    .run();
  return db
    .prepare('select id,created_at,completed_at from privacy_requests where subject=?')
    .bind(subject)
    .first();
}
export async function completeErasure(env: Env, id: string) {
  const db = env.DATA_00;
  const ticket = await db
    .prepare('select subject,kind,completed_at from privacy_requests where id=?')
    .bind(id)
    .first<{ subject: string; kind: string; completed_at: number | null }>();
  if (!ticket || ticket.completed_at) return Boolean(ticket);
  const subject = ticket.subject.slice(ticket.kind.length + 1);
  const account = ticket.kind === 'account';
  await env.CONTENT.put(
    'erased/' + id,
    JSON.stringify({ id, kind: ticket.kind, subject: ticket.subject }),
  );
  const actors = (
    await db
      .prepare('select * from site_actors where ' + (account ? 'user_id' : 'id') + '=?')
      .bind(subject)
      .all<Actor>()
  ).results;
  for (const actor of actors) {
    // Erase bytes first. A failed SQL transaction can safely repeat the delete.
    const locked = await db
      .prepare("update site_actors set status='blocked' where id=? returning avatar_key")
      .bind(actor.id)
      .first<{ avatar_key: string | null }>();
    if (!locked) continue;
    await eraseBodies(env, actor.id);
    if (locked.avatar_key) await env.CONTENT.delete(avatarPrefix + locked.avatar_key);
    const fp = 'guest:' + actor.id;
    await db.batch([
      db
        .prepare(
          'delete from idempotency_records where resource_id in (select id from comments where actor_id=?)',
        )
        .bind(actor.id),
      db
        .prepare(
          'update pages set content_version=content_version+1 where id in (select page_id from comments where actor_id=? or id in (select comment_id from comment_votes where actor_fingerprint=?))',
        )
        .bind(actor.id, fp),
      db
        .prepare(
          'update comments set up_votes=(select count(*) from comment_votes v where v.comment_id=comments.id and value=1 and actor_fingerprint<>?),down_votes=(select count(*) from comment_votes v where v.comment_id=comments.id and value=-1 and actor_fingerprint<>?) where id in (select comment_id from comment_votes where actor_fingerprint=?)',
        )
        .bind(fp, fp, fp),
      db.prepare('delete from comment_votes where actor_fingerprint=?').bind(fp),
      db
        .prepare(
          "update comments set actor_id='erased',author_name='',author_url=null,avatar_key=null,content_key=null,image_key=null,image_description=null,image_width=null,image_height=null,source_markdown='',safe_html='',plain_text='',status_reason=null,status=case when status in ('published','deleted') then 'deleted' else 'rejected' end,deleted_at=?,version=version+1 where actor_id=?",
        )
        .bind(Date.now(), actor.id),
      db
        .prepare('delete from rate_limit_windows where scope in (?,?,?)')
        .bind('comment:create:actor:' + fp, 'comment:edit:actor:' + fp, 'comment:vote:actor:' + fp),
      db.prepare('delete from site_actors where id=?').bind(actor.id),
    ]);
  }
  if (account) await db.prepare('delete from account_bans where user_id=?').bind(subject).run();
  if (account) {
    await env.CONTROL.prepare('delete from auth_users where id=?').bind(subject).run();
    await env.CONTENT.delete(await profileKey(subject));
  }
  await db
    .prepare('update privacy_requests set completed_at=? where id=?')
    .bind(Date.now(), id)
    .run();
  return true;
}
export function registerAccounts(app: OpenAPIHono<AppEnvironment>) {
  app.get('/v1/me', async (c) => {
    const user = await currentUser(c.req.raw, c.env);
    const sites: string[] = [];
    if (user) {
      const actors = (
        await c.env.DATA_00.prepare('select site_id from site_actors where user_id=?')
          .bind(user.id)
          .all<{ site_id: string }>()
      ).results;
      for (const actor of actors) {
        const row = await c.env.CONTROL.prepare('select site_key from sites where id=?')
          .bind(actor.site_id)
          .first<{ site_key: string }>();
        if (row) sites.push(row.site_key);
      }
    }
    return c.json({
      sites,
      user: user
        ? {
            name: defaultName(user),
            email: user.email,
            admin: user.id === c.env.ADMIN_USER_ID,
            ...(c.req.query('profile') === '1'
              ? { hasAvatar: Boolean(await c.env.CONTENT.head(await profileKey(user.id))) }
              : {}),
          }
        : null,
      github: Boolean(c.env.GITHUB_CLIENT_ID && c.env.GITHUB_CLIENT_SECRET),
      // Public widget key, used when repeated failed sign-ins require a challenge.
      challengeSiteKey: (c.env.TURNSTILE_SECRET && c.env.TURNSTILE_SITE_KEY) || null,
    });
  });
  app.patch('/v1/me/profile', async (c) => {
    if (c.req.header('Origin') !== publicOrigin(c.env))
      return c.json({ code: 'origin_not_allowed' }, 403);
    const user = await currentUser(c.req.raw, c.env);
    if (!user) return c.json({ code: 'sign_in_required' }, 401);
    if (
      await c.env.DATA_00.prepare('select 1 from account_bans where user_id=?')
        .bind(user.id)
        .first()
    )
      return c.json({ code: 'account_blocked' }, 403);
    const { name } = z
      .strictObject({ name: z.string().trim().min(1).max(80) })
      .parse(await c.req.json());
    await c.env.CONTROL.prepare('update auth_users set name=?,updated_at=? where id=?')
      .bind(name, Date.now(), user.id)
      .run();
    return c.json({ ok: true });
  });
  app.put('/v1/me/avatar', async (c) => {
    if (c.req.header('Origin') !== publicOrigin(c.env))
      return c.json({ code: 'origin_not_allowed' }, 403);
    const user = await currentUser(c.req.raw, c.env);
    if (!user) return c.json({ code: 'sign_in_required' }, 401);
    if (
      await c.env.DATA_00.prepare('select 1 from account_bans where user_id=?')
        .bind(user.id)
        .first()
    )
      return c.json({ code: 'account_blocked' }, 403);
    const bytes = await readAvatar(c.req.raw);
    if (!bytes) return c.json({ code: 'invalid_avatar' }, 400);
    const key = await profileKey(user.id);
    await c.env.CONTENT.put(key, bytes, pngMetadata);
    if (
      !(await c.env.CONTROL.prepare('select id from auth_users where id=?').bind(user.id).first())
    ) {
      await c.env.CONTENT.delete(key);
      return c.json({ code: 'sign_in_required' }, 401);
    }
    return c.json({ ok: true });
  });
  app.delete('/v1/me/avatar', async (c) => {
    if (c.req.header('Origin') !== publicOrigin(c.env))
      return c.json({ code: 'origin_not_allowed' }, 403);
    const user = await currentUser(c.req.raw, c.env);
    if (!user) return c.json({ code: 'sign_in_required' }, 401);
    await c.env.CONTENT.delete(await profileKey(user.id));
    return c.body(null, 204);
  });
  app.get('/v1/me/avatar', async (c) => {
    const user = await currentUser(c.req.raw, c.env);
    if (!user) return c.json({ code: 'sign_in_required' }, 401);
    const file = await c.env.CONTENT.get(await profileKey(user.id));
    return file
      ? new Response(file.body, {
          headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private,no-store' },
        })
      : c.notFound();
  });
  app.get('/v1/me/export', async (c) => {
    const user = await currentUser(c.req.raw, c.env);
    if (!user) return c.json({ code: 'sign_in_required' }, 401);
    const { results } = await c.env.DATA_00.prepare('select * from site_actors where user_id=?')
      .bind(user.id)
      .all<Actor>();
    return c.json({
      name: user.name,
      email: user.email,
      avatar: await exportImage(c.env, await profileKey(user.id)),
      sites: await Promise.all(results.map((a) => personalData(c.env, a))),
    });
  });
  app.post('/v1/me/erasure', async (c) => {
    if (c.req.header('Origin') !== publicOrigin(c.env))
      return c.json({ code: 'origin_not_allowed' }, 403);
    const user = await currentUser(c.req.raw, c.env);
    if (!user) return c.json({ code: 'sign_in_required' }, 401);
    return c.json(await requestErasure(c.env, 'account', user.id), 202);
  });
  app.post('/v1/me/connect', async (c) => {
    if (c.req.header('Origin') !== publicOrigin(c.env))
      return c.json({ code: 'origin_not_allowed' }, 403);
    const session = await currentSession(c.req.raw, c.env);
    const user = session?.user;
    if (!session || !user) return c.json({ code: 'sign_in_required' }, 401);
    const { siteKey, origin } = z
      .strictObject({ siteKey: z.string().max(100), origin: z.url().max(300) })
      .parse(await c.req.json());
    const site = await resolveSiteContext(c.env, siteKey, c.req.raw);
    if (!site || !(await isActiveOrigin(site.controlDb, site.site.id, origin)))
      return c.json({ code: 'origin_not_allowed' }, 403);
    const db = c.env.DATA_00;
    if (await db.prepare('select user_id from account_bans where user_id=?').bind(user.id).first())
      return c.json({ code: 'account_blocked' }, 403);
    const pending = await db
      .prepare('select id from privacy_requests where subject=? and completed_at is null')
      .bind('account/' + user.id)
      .first();
    if (pending) return c.json({ code: 'erasure_pending' }, 403);
    const now = Date.now();
    const name = defaultName(user);
    const identity = await buildNewGuestIdentity(site.site.id, name, null, origin);
    // Check this again in each insert so a pending or fulfilled account erasure
    // also covers a connection that was waiting for its default avatar.
    const eligible =
      'not exists(select 1 from account_bans where user_id=?) and not exists(select 1 from privacy_requests where subject=?)';
    const subject = 'account/' + user.id;
    const findActor = () =>
      db
        .prepare('select * from site_actors where site_id=? and user_id=?')
        .bind(site.site.id, user.id)
        .first<Actor>();
    let actor = await findActor();
    if (!actor) {
      const defaultPhoto = await c.env.CONTENT.get(await profileKey(user.id));
      const avatarKey = defaultPhoto ? crypto.randomUUID() : null;
      if (defaultPhoto && avatarKey)
        await c.env.CONTENT.put(
          avatarPrefix + avatarKey,
          new Uint8Array(await defaultPhoto.arrayBuffer()),
          pngMetadata,
        );
      try {
        const inserted = await db
          .prepare(
            `insert into site_actors(id,site_id,kind,user_id,display_name,avatar_key,created_at,updated_at)
              select ?,?,'user',?,?,?,?,? where ${eligible}
              on conflict(site_id,user_id) do nothing returning id`,
          )
          .bind(
            identity.actorRow.id,
            site.site.id,
            user.id,
            name,
            avatarKey,
            now,
            now,
            user.id,
            subject,
          )
          .first();
        if (!inserted && avatarKey) await c.env.CONTENT.delete(avatarPrefix + avatarKey);
      } catch (error) {
        if (avatarKey) await c.env.CONTENT.delete(avatarPrefix + avatarKey);
        throw error;
      }
      actor = await findActor();
    }
    if (actor?.status !== 'active') return c.json({ code: 'actor_blocked' }, 403);
    const issued = await db
      .prepare(
        `insert into guest_sessions(id,site_id,actor_id,token_hash,origin_hash,auth_session_id,expires_at,created_at)
          select ?,site_id,id,?,?,?,?,? from site_actors
          where id=? and site_id=? and status='active' and ${eligible} returning id`,
      )
      .bind(
        identity.sessionRow.id,
        identity.sessionRow.tokenHash,
        identity.sessionRow.originHash,
        session.session.id,
        Math.min(now + 3600000, session.session.expiresAt.getTime()),
        now,
        actor.id,
        site.site.id,
        user.id,
        subject,
      )
      .first();
    if (!issued) return c.json({ code: 'connection_unavailable' }, 403);
    return c.json({ token: identity.token, name: actor.display_name });
  });
  const path = '/v1/sites/:siteKey/account';
  app.get('/v1/sites/:siteKey/comments/:id/source', async (c) => {
    const actor = await siteActor(c.env, c.req.param('siteKey'), c.req.raw);
    if (actor?.status !== 'active') return c.json({ code: 'forbidden' }, 403);
    const comment = await c.env.DATA_00.prepare(
      "select content_key,source_markdown,version from comments where id=? and site_id=? and actor_id=? and deleted_at is null and status<>'deleted'",
    )
      .bind(c.req.param('id'), actor.site_id, actor.id)
      .first<{ content_key: string | null; source_markdown: string; version: number }>();
    if (!comment) return c.notFound();
    return c.json({
      markdown: await readBody(c.env, comment.content_key, comment.source_markdown),
      version: comment.version,
    });
  });
  app.get(path, async (c) => {
    const actor = await siteActor(c.env, c.req.param('siteKey') ?? '', c.req.raw);
    if (!actor) return c.json({ code: 'sign_in_required' }, 401);
    return c.json(actorProfile(actor));
  });
  app.patch(path, async (c) => {
    const actor = await siteActor(c.env, c.req.param('siteKey') ?? '', c.req.raw);
    if (actor?.status !== 'active') return c.json({ code: 'forbidden' }, 403);
    const data = z
      .strictObject({ name: z.string().trim().min(1).max(80), notify: z.boolean() })
      .parse(await c.req.json());
    const [updated] = await c.env.DATA_00.batch([
      c.env.DATA_00.prepare(
        "update site_actors set display_name=?,notify=?,updated_at=? where id=? and status='active' and not exists(select 1 from account_bans b where b.user_id=site_actors.user_id) returning id",
      ).bind(data.name, Number(data.notify && Boolean(actor.user_id)), Date.now(), actor.id),
      c.env.DATA_00.prepare(
        "update comments set author_name=(select display_name from site_actors where id=?) where actor_id=? and status<>'deleted' and exists(select 1 from site_actors where id=? and status='active')",
      ).bind(actor.id, actor.id, actor.id),
      c.env.DATA_00.prepare(
        'update pages set content_version=content_version+1 where id in (select page_id from comments where actor_id=?)',
      ).bind(actor.id),
    ]);
    if (!updated?.results.length) return c.json({ code: 'forbidden' }, 403);
    return c.json({ ok: true });
  });
  app.on(['PUT', 'DELETE'], path + '/avatar', async (c) => {
    const actor = await siteActor(c.env, c.req.param('siteKey') ?? '', c.req.raw);
    if (actor?.status !== 'active') return c.json({ code: 'forbidden' }, 403);
    let key: string | null = null;
    if (c.req.method === 'PUT') {
      const bytes = await readAvatar(c.req.raw);
      if (!bytes) return c.json({ code: 'invalid_avatar' }, 400);
      key = crypto.randomUUID();
      await c.env.CONTENT.put(avatarPrefix + key, bytes, pngMetadata);
    }
    const db = c.env.DATA_00;
    try {
      const [updated] = await db.batch([
        db
          .prepare(
            "update site_actors set avatar_key=? where id=? and status='active' and not exists(select 1 from account_bans b where b.user_id=site_actors.user_id) and coalesce(avatar_key,'')=coalesce(?,'') returning id",
          )
          .bind(key, actor.id, actor.avatar_key),
        db
          .prepare(
            "update comments set avatar_key=? where actor_id=? and status<>'deleted' and exists (select 1 from site_actors where id=? and coalesce(avatar_key,'')=coalesce(?,''))",
          )
          .bind(key, actor.id, actor.id, key),
        db
          .prepare(
            'update pages set content_version=content_version+1 where id in (select page_id from comments where actor_id=?)',
          )
          .bind(actor.id),
      ]);
      if (!updated?.results.length) {
        if (key) await c.env.CONTENT.delete(avatarPrefix + key);
        return c.json({ code: 'profile_changed' }, 409);
      }
    } catch (error) {
      if (key) await c.env.CONTENT.delete(avatarPrefix + key);
      throw error;
    }
    if (actor.avatar_key) await c.env.CONTENT.delete(avatarPrefix + actor.avatar_key);
    return key ? c.json({ avatarKey: key }) : c.body(null, 204);
  });
  app.get('/v1/avatars/:key', async (c) => {
    const key = c.req.param('key');
    if (!z.uuid().safeParse(key).success) return c.notFound();
    const owner = await c.env.DATA_00.prepare(
      "select site_id from site_actors a where avatar_key=? and a.status='active' and not exists(select 1 from account_bans b where b.user_id=a.user_id) limit 1",
    )
      .bind(key)
      .first<{ site_id: string }>();
    if (
      !owner ||
      !(await c.env.CONTROL.prepare(
        "select id from sites where id=? and status in ('active','probation')",
      )
        .bind(owner.site_id)
        .first())
    )
      return c.notFound();
    const file = await c.env.CONTENT.get(avatarPrefix + key);
    if (!file || !Number.isSafeInteger(file.size) || file.size < 1 || file.size > AVATAR_BYTES)
      return c.notFound();
    return new Response(file.body, {
      headers: {
        'Content-Type': 'image/png',
        'Content-Length': String(file.size),
        'Cache-Control': 'private, max-age=0, must-revalidate',
        'Cross-Origin-Resource-Policy': 'cross-origin',
      },
    });
  });
  app.get(path + '/export', async (c) => {
    const actor = await siteActor(c.env, c.req.param('siteKey') ?? '', c.req.raw);
    if (!actor) return c.json({ code: 'sign_in_required' }, 401);
    return c.json(await personalData(c.env, actor));
  });
  app.post(path + '/erasure', async (c) => {
    const actor = await siteActor(c.env, c.req.param('siteKey') ?? '', c.req.raw);
    if (!actor) return c.json({ code: 'sign_in_required' }, 401);
    return c.json(await requestErasure(c.env, 'site', actor.id), 202);
  });
  app.delete(path + '/session', async (c) => {
    const token = c.req.header(GUEST_TOKEN_HEADER);
    const actor = await siteActor(c.env, c.req.param('siteKey') ?? '', c.req.raw);
    if (token && actor)
      await c.env.DATA_00.prepare('delete from guest_sessions where actor_id=? and token_hash=?')
        .bind(actor.id, await hashGuestToken(token))
        .run();
    return c.body(null, 204);
  });
}
