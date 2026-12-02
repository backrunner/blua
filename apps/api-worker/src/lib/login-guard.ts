import type { Context } from 'hono';
import type { AppEnvironment } from '../app.js';
import { networkScope } from './abuse.js';
import type { TurnstileVerifier } from './turnstile.js';

// Failed password sign-ins are counted in three independent buckets. Only
// failures count, so a legitimate user is never slowed by their own successes.
//
// - pair: one email from one network. Stops a single attacker guessing one
//   account without letting them lock the owner out from the owner's network.
// - network: every email from one network. Stops credential stuffing.
// - account: one email from every network. Stops distributed guessing; set
//   high so it takes many networks to trip it.
//
// A tripped pair/account bucket asks for a Turnstile challenge when the
// installation has Turnstile keys, and otherwise pauses sign-in for that
// bucket until its window passes. A tripped network bucket always pauses.
export const LOGIN_LIMITS = {
  pair: { failures: 5, windowMs: 15 * 60_000 },
  network: { failures: 20, windowMs: 60 * 60_000 },
  account: { failures: 50, windowMs: 60 * 60_000 },
} as const;
type Bucket = keyof typeof LOGIN_LIMITS;

export const LOGIN_CHALLENGE_HEADER = 'Blua-Challenge';
export const LOGIN_CHALLENGE_ACTION = 'login';

// Keys are HMACs, so neither email addresses nor IP addresses are stored.
export async function loginBucketKeys(secret: string, email: string | null, ip: string | null) {
  const keys: Partial<Record<Bucket, string>> = {};
  const normalized = email?.trim().toLowerCase();
  if (ip) keys.network = await networkScope(secret, 'login-network', ip);
  if (normalized) {
    keys.account = await networkScope(secret, 'login-account', normalized);
    if (ip) keys.pair = await networkScope(secret, 'login-pair', normalized + '\n' + ip);
  }
  return keys;
}

async function readEmail(request: Request): Promise<string | null> {
  try {
    const body: unknown = await request.clone().json();
    if (typeof body === 'object' && body !== null && 'email' in body) {
      const email = body.email;
      return typeof email === 'string' && email.length <= 320 ? email : null;
    }
  } catch {
    // Better Auth answers malformed bodies itself.
  }
  return null;
}

/** Seconds until each tripped bucket's window ends; 0 when not tripped. */
async function trippedBuckets(db: D1Database, keys: Partial<Record<Bucket, string>>, now: number) {
  const entries = Object.entries(keys) as [Bucket, string][];
  const result: Record<Bucket, number> = { pair: 0, network: 0, account: 0 };
  if (!entries.length) return result;
  const rows = (
    await db
      .prepare(
        'select key,count,last_request from auth_rate_limits where key in (' +
          entries.map(() => '?').join(',') +
          ')',
      )
      .bind(...entries.map(([, key]) => key))
      .all<{ key: string; count: number; last_request: number }>()
  ).results;
  for (const [bucket, key] of entries) {
    const row = rows.find((candidate) => candidate.key === key);
    const { failures, windowMs } = LOGIN_LIMITS[bucket];
    const ends = (row?.last_request ?? 0) + windowMs;
    if (row && row.count >= failures && ends > now)
      result[bucket] = Math.max(1, Math.ceil((ends - now) / 1000));
  }
  return result;
}

async function recordFailure(db: D1Database, keys: Partial<Record<Bucket, string>>, now: number) {
  const statements = (Object.entries(keys) as [Bucket, string][]).map(([bucket, key]) =>
    db
      .prepare(
        'insert into auth_rate_limits(id,key,count,last_request) values(?,?,1,?) on conflict(key) do update set count=case when auth_rate_limits.last_request<=? then 1 else auth_rate_limits.count+1 end,last_request=excluded.last_request',
      )
      .bind(crypto.randomUUID(), key, now, now - LOGIN_LIMITS[bucket].windowMs),
  );
  // Occasionally drop expired login buckets so random emails cannot grow the
  // table without bound.
  if (Math.random() < 1 / 32)
    statements.push(
      db
        .prepare("delete from auth_rate_limits where key like 'net:login-%' and last_request<?")
        .bind(now - 60 * 60_000),
    );
  if (statements.length) await db.batch(statements);
}

function throttled(c: Context<AppEnvironment>, seconds: number) {
  c.header('Retry-After', String(seconds));
  return c.json({ code: 'login_throttled', retryAfterSeconds: seconds }, 429);
}

export async function guardedSignIn(
  c: Context<AppEnvironment>,
  handler: (request: Request) => Promise<Response>,
  verifier: TurnstileVerifier,
): Promise<Response> {
  const now = Date.now();
  const ip = c.req.header('cf-connecting-ip') ?? null;
  const keys = await loginBucketKeys(c.env.CURSOR_SECRET, await readEmail(c.req.raw), ip);
  const tripped = await trippedBuckets(c.env.CONTROL, keys, now);
  if (tripped.network) return throttled(c, tripped.network);
  if (tripped.pair || tripped.account) {
    const secret = c.env.TURNSTILE_SECRET,
      siteKey = c.env.TURNSTILE_SITE_KEY;
    if (!secret || !siteKey) return throttled(c, Math.max(tripped.pair, tripped.account));
    const token = c.req.header(LOGIN_CHALLENGE_HEADER);
    if (!token) return c.json({ code: 'challenge_required', siteKey }, 403);
    let verified: boolean;
    try {
      verified = await verifier({
        secret,
        token,
        remoteIp: ip,
        requestId: c.get('requestId'),
        action: LOGIN_CHALLENGE_ACTION,
      });
    } catch {
      verified = false;
    }
    if (!verified) return c.json({ code: 'challenge_failed', siteKey }, 403);
  }
  const response = await handler(c.req.raw);
  // Better Auth answers 401 for an unknown email and a wrong password alike.
  if (response.status === 401) await recordFailure(c.env.CONTROL, keys, now);
  else if (response.ok && keys.pair)
    await c.env.CONTROL.prepare('delete from auth_rate_limits where key=?').bind(keys.pair).run();
  return response;
}
