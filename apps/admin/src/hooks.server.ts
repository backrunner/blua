import { localeFor } from '@blua/embed';
import { apiFetch } from '#lib/server/gateway.js';
import { redirect } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';

export const handle: Handle = async ({ event, resolve }) => {
  const path = event.url.pathname;
  const isEmbed = path === '/embed' || path.startsWith('/embed/');
  const lang = event.url.searchParams.get('lang');
  event.locals.locale = localeFor(
    lang ??
      (isEmbed ? null : event.cookies.get('blua_lang')) ??
      event.request.headers.get('Accept-Language'),
  );
  const transformPageChunk = ({ html }: { html: string }) =>
    html.replace('%blua.locale%', event.locals.locale);
  if (isEmbed) return resolve(event, { transformPageChunk });
  if (lang)
    event.cookies.set('blua_lang', event.locals.locale, {
      path: '/',
      sameSite: 'lax',
      httpOnly: true,
      secure: event.url.protocol === 'https:',
    });
  const gateway =
    path === '/account/login' ||
    path.startsWith('/api/auth/') ||
    path.startsWith('/v1/') ||
    path === '/embed.js';
  if (gateway) return resolve(event, { transformPageChunk });
  if (path !== '/account') {
    let authorized = false;
    if (event.request.headers.has('cookie')) {
      const res = await apiFetch(
        event,
        new Request(new URL('/v1/me', event.url), {
          headers: { Cookie: event.request.headers.get('cookie') ?? '' },
        }),
      );
      if (res.ok)
        authorized = Boolean(((await res.json()) as { user?: { admin: boolean } }).user?.admin);
    }
    if (!authorized) redirect(303, '/account');
  }
  const response = await resolve(event, { transformPageChunk });
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set(
    'Cross-Origin-Opener-Policy',
    path === '/account' ? 'unsafe-none' : 'same-origin',
  );
  response.headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  response.headers.set('Permissions-Policy', 'camera=(), geolocation=(), microphone=()');
  response.headers.set('Referrer-Policy', path === '/account' ? 'same-origin' : 'no-referrer');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  return response;
};
