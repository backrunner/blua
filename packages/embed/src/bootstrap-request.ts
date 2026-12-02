export function siteApiBase(endpoint: string, siteKey: string) {
  return `${endpoint.replace(/\/+$/, '')}/v1/sites/${encodeURIComponent(siteKey)}`;
}

export function bootstrapPath(
  pageKey: string,
  pageTitle: string | undefined,
  sort: string,
  view?: string,
) {
  const query = new URLSearchParams({ pageKey, sort });
  if (view) query.set('view', view);
  if (pageTitle !== undefined) query.set('pageTitle', pageTitle);
  return '/bootstrap?' + query.toString();
}

// The loader and the runtime are independent browser modules. Hand off only
// this element's anonymous GET, and only to an identical request.
const prepared = Symbol.for('blua.embed.prepared-bootstrap');
type Host = Element & {
  [prepared]?: { url: string; response: Promise<Response>; abort: AbortController };
};

export function prepareBootstrap(host: Host) {
  const endpoint = host.getAttribute('endpoint');
  const site = host.getAttribute('site-key');
  if (
    !endpoint ||
    !site ||
    host.hasAttribute('preview') ||
    host.querySelector('script[data-blua-bootstrap]')
  )
    return;
  const path = bootstrapPath(
    (host.getAttribute('page-key') ?? '') || location.pathname || '/',
    (host.getAttribute('page-title') ?? '') || undefined,
    host.getAttribute('sort') === 'oldest' ? 'oldest' : 'newest',
    'compact',
  );
  const url = siteApiBase(endpoint, site) + path;
  if (host[prepared]?.url === url) return;
  host[prepared]?.abort.abort();
  const abort = new AbortController();
  const response = fetch(url, { credentials: 'omit', signal: abort.signal });
  // The runtime handles errors after it arrives, including early rejections.
  void response.catch(() => undefined);
  const pending = { url, response, abort };
  host[prepared] = pending;
  return () => {
    if (host[prepared] === pending) {
      delete host[prepared];
      abort.abort();
    }
  };
}

export function takeBootstrap(host: Host, url: string, signal?: AbortSignal | null) {
  const pending = host[prepared];
  if (!pending) return;
  delete host[prepared];
  if (pending.url === url) {
    if (signal?.aborted) pending.abort.abort();
    else signal?.addEventListener('abort', () => pending.abort.abort(), { once: true });
    return pending.response;
  }
  pending.abort.abort();
  return undefined;
}
