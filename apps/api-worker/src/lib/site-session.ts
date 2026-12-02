import { hashGuestToken } from '@blua/domain';
import { publicOrigin } from '../settings.js';
import { sha256Hex } from './hash.js';
import { isActiveOrigin, type SiteContext } from './site.js';

export interface SiteActor {
  id: string;
  site_id: string;
  user_id: string | null;
  display_name: string;
  avatar_key: string | null;
  notify: number;
  status: string;
}

export async function bearerActor(env: Env, site: SiteContext, request: Request, token: string) {
  const actor = await env.DATA_00.prepare(
    `select a.*,s.id as session_id,s.origin_hash,s.auth_session_id,b.user_id as banned_user
     from guest_sessions s join site_actors a on a.id=s.actor_id and a.site_id=s.site_id
     left join account_bans b on b.user_id=a.user_id
     where s.site_id=? and s.token_hash=? and s.expires_at>? and s.revoked_at is null`,
  )
    .bind(site.site.id, await hashGuestToken(token), Date.now())
    .first<
      SiteActor & {
        session_id: string;
        origin_hash: string | null;
        auth_session_id: string | null;
        banned_user: string | null;
      }
    >();
  if (!actor) return null;
  const origin = request.headers.get('Origin');
  // Same-origin browser GETs may omit Origin. A bound capability still has
  // to match the configured first-party origin and a currently active site origin.
  const effective = origin ?? (actor.origin_hash ? publicOrigin(env) : null);
  if (actor.origin_hash && (!effective || (await sha256Hex(effective)) !== actor.origin_hash))
    return null;
  if (effective && !(await isActiveOrigin(site.controlDb, site.site.id, effective))) return null;
  if (
    actor.user_id &&
    (!actor.auth_session_id ||
      !(await env.CONTROL.prepare(
        'select id from auth_sessions where id=? and user_id=? and expires_at>?',
      )
        .bind(actor.auth_session_id, actor.user_id, Date.now())
        .first()))
  )
    return null;
  return actor.banned_user ? { ...actor, status: 'blocked' } : actor;
}
