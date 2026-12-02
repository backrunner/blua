import type { MiddlewareHandler } from 'hono';
import type { AppEnvironment } from '../app.js';
import { resolveSiteContext } from './site.js';
import { GUEST_TOKEN_HEADER } from './guest.js';
import { bearerActor } from './site-session.js';

export async function networkScope(secret: string, site: string, ip: string) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const digest = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(site + '\n' + ip));
  return (
    'net:' +
    site +
    ':' +
    Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
  );
}
export const guardCommentWrite: MiddlewareHandler<AppEnvironment> = async (c, next) => {
  if (['GET', 'OPTIONS', 'HEAD'].includes(c.req.method)) return next();
  const key = c.req.param('siteKey');
  const site = key ? await resolveSiteContext(c.env, key, c.req.raw) : null;
  if (!site) return c.json({ code: 'site_not_found' }, 404);
  const ip = c.req.header('cf-connecting-ip');
  if (ip) {
    const scope = await networkScope(c.env.CURSOR_SECRET, site.site.id, ip);
    const block = await c.env.DATA_00.prepare(
      'select expires_at from abuse_blocks where scope=? and expires_at>?',
    )
      .bind(scope, Date.now())
      .first<{ expires_at: number }>();
    if (block) {
      c.header('Retry-After', String(Math.ceil((block.expires_at - Date.now()) / 1000)));
      return c.json({ code: 'network_blocked' }, 429);
    }
  }
  const token = c.req.header(GUEST_TOKEN_HEADER);
  if (token) {
    const actor = await bearerActor(c.env, site, c.req.raw, token);
    if (!actor) return c.json({ code: 'guest_session_invalid' }, 403);
    if (actor.status !== 'active') return c.json({ code: 'actor_blocked' }, 403);
    c.set('guestIdentity', { actorId: actor.id, sessionId: actor.session_id });
  }
  await next();
};
