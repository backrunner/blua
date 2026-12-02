import { beforeEach, describe, expect, it, vi } from 'vitest';
import { frameDocument, frameSiteRequest } from './embed-frame.js';
import { apiFetch } from './gateway.js';

vi.mock('./gateway.js', () => ({ apiFetch: vi.fn() }));
vi.mock('$app/env/private', () => ({ BLUA_FRAME_PLUGINS: 'inline-code' }));
const gateway = 'https://comments.example.org';
const parent = 'https://blog.example.org';
const documentUrl = gateway + '/embed?siteKey=blog&pageKey=article';
function event(request: Request, path = 'comments') {
  return {
    request,
    url: new URL(request.url),
    params: { siteKey: 'blog', path },
    platform: undefined,
  };
}

describe('hosted discussion frame', () => {
  beforeEach(() => vi.mocked(apiFetch).mockReset());

  it('uses the active embedding origin for frame-ancestors without sharing gateway cookies', async () => {
    vi.mocked(apiFetch).mockResolvedValue(
      Response.json(
        { site: { key: 'blog' }, threads: { roots: [] }, page: { title: '</script><img>' } },
        { headers: { 'Access-Control-Allow-Origin': parent } },
      ),
    );
    const result = await frameDocument(
      event(
        new Request(documentUrl + '&locale=ja', {
          headers: { Referer: parent + '/article', Cookie: 'session=private' },
        }),
      ),
    );
    const probe = vi.mocked(apiFetch).mock.calls[0]?.[1];
    expect(probe?.method).toBe('GET');
    expect(new URL(probe?.url ?? '').searchParams.get('view')).toBe('compact');
    expect(probe?.headers.get('Origin')).toBe(parent);
    expect(probe?.headers.has('Cookie')).toBe(false);
    expect(result.status).toBe(200);
    expect(result.headers.get('Content-Security-Policy')).toContain('frame-ancestors ' + parent);
    expect(result.headers.has('X-Frame-Options')).toBe(false);
    const html = await result.text();
    expect(html).toContain('<title>コメント</title>');
    expect(html).toContain('data-blua-bootstrap');
    expect(html).not.toContain('</script><img>');
  });

  it('selects installed renderer modules in the order requested by the host', async () => {
    vi.mocked(apiFetch).mockResolvedValue(
      Response.json(
        { site: { key: 'blog' }, threads: { roots: [] } },
        {
          headers: { 'Access-Control-Allow-Origin': parent },
        },
      ),
    );
    const url = new URL(documentUrl);
    url.searchParams.set('parentOrigin', parent);
    url.searchParams.set('plugins', 'inline-code,unknown,callouts,inline-code');
    const result = await frameDocument(event(new Request(url)));
    expect(await result.text()).toContain('data-plugins="inline-code,callouts"');
  });

  it('requires an active exact origin, including when the host suppresses its referrer', async () => {
    vi.mocked(apiFetch).mockResolvedValue(new Response(null, { status: 204 }));
    for (const suffix of [
      '',
      '&parentOrigin=null',
      '&parentOrigin=https://*.example.org',
      '&parentOrigin=' + parent,
    ]) {
      const result = await frameDocument(event(new Request(documentUrl + suffix)));
      expect(result.status).toBe(403);
      expect(result.headers.get('X-Frame-Options')).toBe('DENY');
    }
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it('forwards a framed site action with the same guest identity and origin checks as a direct embed', async () => {
    vi.mocked(apiFetch).mockResolvedValue(
      new Response('updated', {
        headers: {
          'Access-Control-Allow-Origin': parent,
          'Set-Cookie': 'session=private',
        },
      }),
    );
    const request = new Request(gateway + '/embed/v1/sites/blog/account/replies/item/read', {
      method: 'PUT',
      headers: {
        Origin: gateway,
        'Blua-Frame-Origin': parent,
        'Blua-Guest-Token': 'site-token',
        Cookie: 'session=private',
        'Idempotency-Key': 'operation',
      },
    });
    const result = await frameSiteRequest(event(request, 'account/replies/item/read'));
    const forwarded = vi.mocked(apiFetch).mock.calls[0]?.[1];
    expect(forwarded?.url).toBe(gateway + '/v1/sites/blog/account/replies/item/read');
    expect(forwarded?.method).toBe('PUT');
    expect(forwarded?.headers.get('Origin')).toBe(parent);
    expect(forwarded?.headers.get('Blua-Guest-Token')).toBe('site-token');
    expect(forwarded?.headers.get('Idempotency-Key')).toBe('operation');
    expect(forwarded?.headers.has('Cookie')).toBe(false);
    expect(result.headers.has('Access-Control-Allow-Origin')).toBe(false);
    expect(result.headers.has('Set-Cookie')).toBe(false);
    expect(await result.text()).toBe('updated');
  });

  it('accepts same-origin frame reads and rejects cross-origin callers and non-site paths', async () => {
    vi.mocked(apiFetch).mockResolvedValue(Response.json({}));
    const read = (site: string, path = 'bootstrap') =>
      frameSiteRequest(
        event(
          new Request(documentUrl, {
            headers: { 'Sec-Fetch-Site': site, 'Blua-Frame-Origin': parent },
          }),
          path,
        ),
      );
    expect((await read('same-origin')).status).toBe(200);
    expect((await read('cross-site')).status).toBe(403);
    expect((await read('same-origin', 'admin/sites')).status).toBe(404);
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });
});
