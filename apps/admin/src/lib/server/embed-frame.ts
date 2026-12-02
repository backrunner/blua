import { localeFor, serializeBluaBootstrap, translate } from '@blua/embed';
import { BLUA_FRAME_PLUGINS } from '$app/env/private';
import type { RequestEvent } from '@sveltejs/kit';
import { apiFetch } from './gateway.js';

type FrameEvent = Pick<RequestEvent, 'platform' | 'url' | 'request' | 'params'>;

// This value goes into frame-ancestors, which has its own wildcard and
// directive syntax. Accept only a literal HTTP(S) host and optional port.
function webOrigin(input: string | null): string | null {
  if (!input || !URL.canParse(input)) return null;
  const url = new URL(input);
  if (!/^https?:$/.test(url.protocol) || !/^(?:[\w.-]+|\[[0-9a-f:]+\])$/i.test(url.hostname))
    return null;
  return url.origin;
}

function denied(status: number) {
  return new Response(null, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
      'X-Frame-Options': 'DENY',
    },
  });
}

export async function frameDocument(event: FrameEvent) {
  const query = event.url.searchParams;
  const site = query.get('siteKey');
  const page = query.get('pageKey');
  if (
    !site ||
    !/^[\w-]{1,100}$/.test(site) ||
    !page ||
    page.length > 500 ||
    (query.get('pageTitle')?.length ?? 0) > 300
  )
    return denied(400);

  const explicit = query.get('parentOrigin');
  const parent = webOrigin(explicit ?? event.request.headers.get('referer'));
  if (!parent || (explicit !== null && explicit !== parent)) return denied(403);
  // The anonymous public read also carries the API's decision about this exact
  // parent. Adopt its first page so the frame needs no second round trip.
  const bootstrapUrl = new URL(`/v1/sites/${site}/bootstrap`, event.url);
  bootstrapUrl.search = new URLSearchParams({ pageKey: page, view: 'compact' }).toString();
  const title = query.get('pageTitle');
  if (title) bootstrapUrl.searchParams.set('pageTitle', title);
  const response = await apiFetch(
    event,
    new Request(bootstrapUrl, {
      credentials: 'omit',
      headers: { Origin: parent },
    }),
  );
  if (!response.ok || response.headers.get('Access-Control-Allow-Origin') !== parent)
    return denied(403);
  const initial =
    response.status === 200
      ? `<script type="application/json" data-blua-bootstrap>${serializeBluaBootstrap(await response.json())}</script>`
      : '';

  const locale = localeFor(query.get('locale') ?? event.request.headers.get('Accept-Language'));
  const installed = new Set([
    'callouts',
    ...(BLUA_FRAME_PLUGINS ?? '').split(',').map((name) => name.trim()),
  ]);
  const plugins = [
    ...new Set((query.get('plugins') ?? '').split(',').map((name) => name.trim())),
  ].filter((name) => /^[a-z][a-z0-9-]{0,63}$/.test(name) && installed.has(name));
  // Match the widget's scheme so browsers do not paint an opaque canvas of the
  // other scheme behind the transparent frame (visible at rounded corners).
  const theme = query.get('theme');
  const scheme = theme === 'dark' || theme === 'light' ? theme : 'light dark';
  const nonce = crypto.randomUUID();
  const csp = [
    "default-src 'none'",
    "base-uri 'none'",
    "object-src 'none'",
    "form-action 'none'",
    "script-src 'self' https://challenges.cloudflare.com",
    'frame-src https://challenges.cloudflare.com',
    "connect-src 'self' https://challenges.cloudflare.com",
    "img-src 'self' data:",
    "font-src 'self'",
    `style-src 'self' 'nonce-${nonce}'`,
    `frame-ancestors ${parent}`,
  ];
  return new Response(
    `<!doctype html>
<html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${translate(locale, 'Comments')}</title><style nonce="${nonce}">:root{color-scheme:${scheme}}body{margin:0;background:transparent}</style>
<script type="module" src="/embed.js"></script><script type="module" src="/embed/frame.js"></script>
</head><body data-parent-origin="${parent}" data-plugins="${plugins.join(',')}">${initial}</body></html>`,
    {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': csp.join('; '),
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
        'X-Robots-Tag': 'noindex, nofollow',
        'Permissions-Policy': 'camera=(), geolocation=(), microphone=()',
      },
    },
  );
}

// Only the same-origin frame runtime can use this transport in a browser.
// Forward site-scoped bearer credentials and the embedding origin to the usual
// site handlers. Account cookies and cross-origin response permissions stay out.
export async function frameSiteRequest(event: FrameEvent) {
  const { request, url, params } = event;
  const parent = request.headers.get('Blua-Frame-Origin');
  const origin = request.headers.get('Origin');
  if (
    !parent ||
    webOrigin(parent) !== parent ||
    (origin !== null
      ? origin !== url.origin
      : request.headers.get('Sec-Fetch-Site') !== 'same-origin')
  )
    return denied(403);
  const site = params.siteKey;
  const path = params.path;
  if (
    !site ||
    !/^[\w-]{1,100}$/.test(site) ||
    !path ||
    !/^(?:bootstrap|(?:comments|account)(?:\/[\w-]+)*)$/.test(path)
  )
    return denied(404);
  const target = new URL(`/v1/sites/${site}/${path}`, url);
  target.search = url.search;
  const forwarded = new Request(target, request);
  for (const name of [...forwarded.headers.keys()]) {
    if (!['content-type', 'blua-guest-token', 'idempotency-key', 'cf-connecting-ip'].includes(name))
      forwarded.headers.delete(name);
  }
  forwarded.headers.set('Origin', parent);
  const response = await apiFetch(event, forwarded);
  const headers = new Headers(response.headers);
  for (const name of [...headers.keys()]) {
    if (name.startsWith('access-control-') || name === 'set-cookie') headers.delete(name);
  }
  headers.set('Cache-Control', 'private, no-store');
  return new Response(response.body, { status: response.status, headers });
}
