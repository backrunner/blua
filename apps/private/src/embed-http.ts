import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';

type Encoding = 'br' | 'gzip' | 'identity';

function preferredEncoding(accept: string, supported: readonly Encoding[]) {
  const weights = new Map<string, number>();
  for (const item of accept.toLowerCase().split(',')) {
    const [name, q = '1'] = item.trim().split(/\s*;\s*q\s*=\s*/);
    if (name) weights.set(name, Number(q));
  }
  let choice: Encoding | undefined;
  let best = 0;
  for (const name of supported) {
    const wildcard = weights.get('*');
    const weight =
      weights.get(name) ?? (name === 'identity' && wildcard !== 0 ? 1 : (wildcard ?? 0));
    if (weight > best && weight <= 1) {
      choice = name;
      best = weight;
    }
  }
  return choice;
}

export async function loadEmbedAssets(directory: string) {
  const paths = [
    '/embed.js',
    ...['lazy', 'frame', 'host', 'account', 'callouts'].map((name) => '/embed/' + name + '.js'),
  ];
  const assets = new Map(
    await Promise.all(
      paths.map(async (path) => {
        const identity = await readFile(join(directory, path));
        return [
          path,
          { identity, br: brotliCompressSync(identity), gzip: gzipSync(identity) },
        ] as const;
      }),
    ),
  );
  return (path: string, req: IncomingMessage, res: ServerResponse): boolean => {
    const asset = assets.get(path);
    if (!asset) return false;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return true;
    }
    const encoding = preferredEncoding(req.headers['accept-encoding'] ?? '', [
      'br',
      'gzip',
      'identity',
    ]);
    if (!encoding) {
      res.writeHead(406, { Vary: 'Accept-Encoding' }).end();
      return true;
    }
    const body = asset[encoding];
    res.writeHead(200, {
      'Content-Type': 'text/javascript; charset=utf-8',
      'Content-Length': body.byteLength,
      ...(encoding !== 'identity' ? { 'Content-Encoding': encoding } : {}),
      Vary: 'Accept-Encoding',
      'Access-Control-Allow-Origin': '*',
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'Cache-Control': 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
    return true;
  };
}

export function compressPublicFeed(request: Request, response: Response) {
  if (
    request.method !== 'GET' ||
    (response.status !== 200 && response.status !== 304) ||
    !/^\/v1\/sites\/[^/]+\/(?:bootstrap|comments(?:\/[^/]+\/replies)?)$/.test(
      new URL(request.url).pathname,
    )
  )
    return response;
  const headers = new Headers(response.headers);
  headers.append('Vary', 'Accept-Encoding');
  if (!response.body) return new Response(null, { status: response.status, headers });
  const encoding = preferredEncoding(request.headers.get('Accept-Encoding') ?? '', [
    'gzip',
    'identity',
  ]);
  if (!encoding) return new Response(null, { status: 406, headers: { Vary: 'Accept-Encoding' } });
  if (encoding === 'identity') return new Response(response.body, { headers });
  headers.set('Content-Encoding', 'gzip');
  headers.delete('Content-Length');
  return new Response(response.body.pipeThrough(new CompressionStream('gzip')), { headers });
}
