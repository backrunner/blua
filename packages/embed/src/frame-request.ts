// The gateway forwards only site API requests and uses the registered parent
// origin for the site's existing authorization and guest-capability checks.
export function frameSiteFetch(parentOrigin: string, url: string, init?: RequestInit) {
  const target = new URL(url);
  if (target.origin !== location.origin || !target.pathname.startsWith('/v1/sites/')) {
    throw new Error('Invalid framed site API URL.');
  }
  target.pathname = '/embed' + target.pathname;
  const headers = new Headers(init?.headers);
  headers.set('Blua-Frame-Origin', parentOrigin);
  return fetch(target, { ...init, headers, credentials: 'omit' });
}
