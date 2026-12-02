import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { apiFetch } from '#lib/server/gateway.js';
export const load: PageServerLoad = async (event) => {
  const res = await apiFetch(
    event,
    new Request(new URL('/v1/me?profile=1', event.url), {
      headers: { Cookie: event.request.headers.get('cookie') ?? '' },
    }),
  );
  if (!res.ok) error(res.status, 'Request failed');
  const data = (await res.json()) as {
    user: { name: string; email: string; admin: boolean; hasAvatar?: boolean } | null;
    sites: string[];
    github: boolean;
    challengeSiteKey?: string | null;
  };
  const signin = event.url.searchParams.get('signin');
  const retry = Number(event.url.searchParams.get('retry'));
  return {
    ...data,
    signin: signin === 'failed' || signin === 'throttled' || signin === 'challenge' ? signin : null,
    // 0 means "under a minute" (Better Auth's short burst limiter).
    retryMinutes: Number.isFinite(retry) && retry >= 60 ? Math.min(60, Math.ceil(retry / 60)) : 0,
    challengeSiteKey: data.challengeSiteKey ?? null,
    siteKey: event.url.searchParams.get('site') ?? '',
    origin: event.url.searchParams.get('origin') ?? '',
    frame: event.url.searchParams.get('frame') === '1',
    oauthRelay: event.url.searchParams.get('oauth_relay') === '1',
  };
};
