import { apiFetch } from '#lib/server/gateway.js';
import type { RequestHandler } from './$types';

// A native POST also works before hydration or with JavaScript disabled.
export const POST: RequestHandler = async (event) => {
  const { request, url } = event;
  if (request.headers.get('origin') !== url.origin) return new Response(null, { status: 403 });
  if (!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))
    return new Response(null, { status: 415 });
  const reader = request.body?.getReader();
  if (!reader) return new Response(null, { status: 400 });
  const decoder = new TextDecoder();
  let encoded = '',
    size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 8192) {
      await reader.cancel();
      return new Response(null, { status: 413 });
    }
    encoded += decoder.decode(value, { stream: true });
  }
  const form = new URLSearchParams(encoded + decoder.decode());
  const headers = new Headers({ 'Content-Type': 'application/json', Origin: url.origin });
  const ip = request.headers.get('cf-connecting-ip');
  if (ip) headers.set('cf-connecting-ip', ip);
  // Turnstile's implicit widget adds this field once a challenge is required.
  const challenge = form.get('cf-turnstile-response');
  if (challenge && challenge.length <= 4096) headers.set('Blua-Challenge', challenge);
  const result = await apiFetch(
    event,
    new Request(new URL('/api/auth/sign-in/email', url), {
      method: 'POST',
      headers,
      body: JSON.stringify({ email: form.get('email'), password: form.get('password') }),
    }),
  );
  const next = new URL('/account', url);
  for (const key of ['site', 'origin', 'lang', 'frame']) {
    const value = form.get(key);
    if (value) next.searchParams.set(key, value);
  }
  if (result.status === 429) {
    // Repeated failures pause sign-in (Blua's guard sets Retry-After, Better
    // Auth's burst limiter sets X-Retry-After).
    const retry = Number(
      result.headers.get('Retry-After') ?? result.headers.get('X-Retry-After') ?? 60,
    );
    next.searchParams.set('signin', 'throttled');
    next.searchParams.set('retry', String(Number.isFinite(retry) && retry > 0 ? retry : 60));
  } else if (result.status === 403) {
    const body = (await result.json().catch(() => null)) as { code?: unknown } | null;
    next.searchParams.set(
      'signin',
      body?.code === 'challenge_required' || body?.code === 'challenge_failed'
        ? 'challenge'
        : 'failed',
    );
  } else if (!result.ok) next.searchParams.set('signin', 'failed');
  const output = new Headers({
    location: next.pathname + next.search,
    'Cache-Control': 'private,no-store',
    'Referrer-Policy': 'no-referrer',
  });
  for (const cookie of result.headers.getSetCookie()) output.append('Set-Cookie', cookie);
  return new Response(null, { status: 303, headers: output });
};
