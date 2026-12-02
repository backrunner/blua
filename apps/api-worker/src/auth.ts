import { controlSchema, createControlDatabase } from '@blua/db';
import { betterAuth } from 'better-auth/minimal';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import type { MiddlewareHandler } from 'hono';
import type { AppEnvironment } from './app.js';
import { networkScope } from './lib/abuse.js';
import { publicOrigin } from './settings.js';

function buildAuth(env: Env) {
  const origin = publicOrigin(env);
  if (!origin || !env.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRET.length < 32) return null;
  return betterAuth({
    baseURL: origin,
    secret: env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(createControlDatabase(env.CONTROL), {
      provider: 'sqlite',
      schema: controlSchema,
    }),
    emailAndPassword: { enabled: true, disableSignUp: true },
    socialProviders:
      env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET
        ? { github: { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET } }
        : {},
    account: { encryptOAuthTokens: true, accountLinking: { enabled: false } },
    trustedOrigins: [origin],
    databaseHooks: {
      session: {
        create: {
          before: (session) =>
            Promise.resolve({ data: { ...session, ipAddress: null, userAgent: null } }),
        },
      },
    },
    rateLimit: {
      enabled: true,
      customStorage: {
        async consume(rawKey, rule) {
          const key = await networkScope(env.CURSOR_SECRET, 'auth', rawKey);
          const now = Date.now(),
            cutoff = now - rule.window * 1000;
          const row = await env.CONTROL.prepare(
            'insert into auth_rate_limits(id,key,count,last_request) values(?,?,1,?) on conflict(key) do update set count=case when auth_rate_limits.last_request<=? then 1 else auth_rate_limits.count+1 end,last_request=excluded.last_request where auth_rate_limits.last_request<=? or auth_rate_limits.count<? returning count',
          )
            .bind(crypto.randomUUID(), key, now, cutoff, cutoff, rule.max)
            .first();
          if (row) return { allowed: true, retryAfter: null };
          const bucket = await env.CONTROL.prepare(
            'select last_request from auth_rate_limits where key=?',
          )
            .bind(key)
            .first<{ last_request: number }>();
          return {
            allowed: false,
            retryAfter: Math.max(1, Math.ceil(((bucket?.last_request ?? now) - cutoff) / 1000)),
          };
        },
      },
    },
    advanced: { ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] } },
    telemetry: { enabled: false },
  });
}
const authByEnvironment = new WeakMap<Env, ReturnType<typeof buildAuth>>();
export function authService(env: Env) {
  const cached = authByEnvironment.get(env);
  if (cached) return cached;
  const instance = buildAuth(env);
  if (instance) authByEnvironment.set(env, instance);
  return instance;
}
export async function currentSession(request: Request, env: Env) {
  if (!request.headers.has('Cookie')) return null;
  return (await authService(env)?.api.getSession({ headers: request.headers })) ?? null;
}
export async function currentUser(request: Request, env: Env) {
  return (await currentSession(request, env))?.user ?? null;
}
export const adminGuard: MiddlewareHandler<AppEnvironment> = async (c, next) => {
  if (c.req.method !== 'GET' && c.req.header('Origin') !== publicOrigin(c.env))
    return c.json({ code: 'origin_not_allowed' }, 403);
  const user = await currentUser(c.req.raw, c.env);
  if (!user || user.id !== c.env.ADMIN_USER_ID) return c.json({ code: 'admin_required' }, 403);
  return next();
};
