import { beforeAll, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { createApiApp } from '../src/app.js';
import { credentialStatements } from '../src/lib/credentials.js';
import { LOGIN_CHALLENGE_HEADER, LOGIN_LIMITS, loginBucketKeys } from '../src/lib/login-guard.js';

const origin = 'https://comments.example.test';
const config: Env = {
  ...env,
  PUBLIC_ORIGIN: origin,
  BETTER_AUTH_SECRET: 'fixture-session-key-with-at-least-32-characters',
  ADMIN_USER_ID: crypto.randomUUID(),
};
Object.assign(config, { TURNSTILE_SECRET: '', TURNSTILE_SITE_KEY: '' });
const challenged: Env = { ...config };
Object.assign(challenged, {
  TURNSTILE_SECRET: 'fixture-secret',
  TURNSTILE_SITE_KEY: 'fixture-site',
});
const verified: string[] = [];
const app = createApiApp({
  turnstileVerifier: ({ token, action }) => {
    verified.push(action ?? '');
    return Promise.resolve(token === 'good-token');
  },
});
const password = 'fixture-only-passphrase';
const email = 'guarded-' + crypto.randomUUID() + '@example.test';

function signIn(
  ip: string,
  options: { email?: string; password?: string; token?: string; bindings?: Env } = {},
) {
  const headers = new Headers({
    'cf-connecting-ip': ip,
    Origin: origin,
    'Content-Type': 'application/json',
  });
  if (options.token) headers.set(LOGIN_CHALLENGE_HEADER, options.token);
  return app.request(
    origin + '/api/auth/sign-in/email',
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        email: options.email ?? email,
        password: options.password ?? password,
      }),
    },
    options.bindings ?? config,
  );
}

async function seed(bucket: keyof typeof LOGIN_LIMITS, key: string | undefined, count?: number) {
  expect(key).toBeTruthy();
  await env.CONTROL.prepare(
    'insert into auth_rate_limits(id,key,count,last_request) values(?,?,?,?) on conflict(key) do update set count=excluded.count,last_request=excluded.last_request',
  )
    .bind(crypto.randomUUID(), key, count ?? LOGIN_LIMITS[bucket].failures, Date.now())
    .run();
}

async function failures(key: string | undefined) {
  const row = await env.CONTROL.prepare('select count from auth_rate_limits where key=?')
    .bind(key)
    .first<{ count: number }>();
  return row?.count ?? 0;
}

beforeAll(async () => {
  const statements = await credentialStatements(crypto.randomUUID(), email, password);
  await env.CONTROL.batch(
    statements.map(({ sql, params }) => env.CONTROL.prepare(sql).bind(...params)),
  );
});

describe('sign-in flood protection', () => {
  it('counts a wrong password in every bucket and clears the pair after success', async () => {
    const ip = '198.51.100.10';
    const keys = await loginBucketKeys(config.CURSOR_SECRET, email, ip);
    expect((await signIn(ip, { password: 'wrong-password-guess' })).status).toBe(401);
    expect(await failures(keys.pair)).toBe(1);
    expect(await failures(keys.network)).toBe(1);
    expect(await failures(keys.account)).toBe(1);
    expect((await signIn(ip)).status).toBe(200);
    expect(await failures(keys.pair)).toBe(0);
    expect(await failures(keys.network)).toBe(1);
  });

  it('pauses one email on one network without locking out other networks', async () => {
    const attacker = '198.51.100.20';
    const keys = await loginBucketKeys(config.CURSOR_SECRET, email.toUpperCase(), attacker);
    await seed('pair', keys.pair);
    const blocked = await signIn(attacker);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(await blocked.json()).toMatchObject({ code: 'login_throttled' });
    expect((await signIn('198.51.100.21')).status).toBe(200);
  });

  it('pauses a network that fails across many accounts', async () => {
    const ip = '198.51.100.30';
    const keys = await loginBucketKeys(config.CURSOR_SECRET, null, ip);
    await seed('network', keys.network);
    const other = 'someone-' + crypto.randomUUID() + '@example.test';
    expect((await signIn(ip, { email: other, password: 'whatever-guess' })).status).toBe(429);
    expect((await signIn(ip)).status).toBe(429);
  });

  it('ignores failures older than the window', async () => {
    const ip = '198.51.100.40';
    const keys = await loginBucketKeys(config.CURSOR_SECRET, email, ip);
    await env.CONTROL.prepare(
      'insert into auth_rate_limits(id,key,count,last_request) values(?,?,?,?)',
    )
      .bind(crypto.randomUUID(), keys.pair, 99, Date.now() - LOGIN_LIMITS.pair.windowMs - 1000)
      .run();
    expect((await signIn(ip)).status).toBe(200);
  });

  it('asks for a Turnstile challenge instead of pausing when keys are configured', async () => {
    const ip = '198.51.100.50';
    const keys = await loginBucketKeys(challenged.CURSOR_SECRET, email, ip);
    await seed('pair', keys.pair);
    const missing = await signIn(ip, { bindings: challenged });
    expect(missing.status).toBe(403);
    expect(await missing.json()).toMatchObject({
      code: 'challenge_required',
      siteKey: 'fixture-site',
    });
    const bad = await signIn(ip, { bindings: challenged, token: 'bad-token' });
    expect(bad.status).toBe(403);
    expect(await bad.json()).toMatchObject({ code: 'challenge_failed' });
    expect((await signIn(ip, { bindings: challenged, token: 'good-token' })).status).toBe(200);
    expect(verified).toContain('login');
  });

  it('asks for a challenge when one account is attacked from many networks', async () => {
    const keys = await loginBucketKeys(challenged.CURSOR_SECRET, email, null);
    await seed('account', keys.account);
    expect((await signIn('198.51.100.60', { bindings: challenged })).status).toBe(403);
    await env.CONTROL.prepare('delete from auth_rate_limits where key=?').bind(keys.account).run();
  });
});
