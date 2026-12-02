import { createServer, type RequestListener } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { getRequestListener } from '@hono/node-server';
import nodemailer from 'nodemailer';
import { processOutbox, type DeliverySettings } from '@blua/services';
import { createApiApp } from '../../api-worker/src/app.js';
import { COMMENT_UPLOAD_BYTES } from '../../api-worker/src/lib/image-upload.js';
import { openPrivateCommentImage } from './comment-image.js';
import { clientAddress, resolveOriginPath, trustedProxyAddresses } from './client-address.js';
import { fileBucket } from './objects.js';
import { configuredR2 } from './r2.js';
import { compressPublicFeed, loadEmbedAssets } from './embed-http.js';
import { postgresDatabase, sqliteDatabase } from './database.js';

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : undefined;
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const directory = resolve(nonEmpty(process.env.BLUA_DATA_DIR) ?? join(root, '.blua'));
await mkdir(directory, { recursive: true, mode: 0o700 });
const origin = nonEmpty(process.env.PUBLIC_ORIGIN) ?? 'http://localhost:8080';
process.env.ORIGIN = nonEmpty(process.env.ORIGIN) ?? origin;
process.env.BLUA_TARGET = 'node';
// The iframe gateway also goes through adapter-node's incoming body limit.
process.env.BODY_SIZE_LIMIT ??= String(COMMENT_UPLOAD_BYTES);
for (const key of ['CURSOR_SECRET', 'BETTER_AUTH_SECRET']) {
  if ((process.env[key]?.length ?? 0) < 32)
    throw new Error('Set ' + key + ' to a secret of at least 32 characters');
}
const databaseUrl = process.env.DATABASE_URL?.trim();
const database = databaseUrl
  ? await postgresDatabase(databaseUrl, root)
  : await sqliteDatabase(join(directory, 'blua.sqlite'), root);
const env = {
  ...process.env,
  PUBLIC_ORIGIN: origin,
  CONTROL: database,
  DATA_00: database,
  CONTENT: configuredR2(process.env) ?? fileBucket(join(directory, 'objects')),
  TURNSTILE_SECRET: process.env.TURNSTILE_SECRET?.trim() ?? '',
  TURNSTILE_SITE_KEY: process.env.TURNSTILE_SITE_KEY?.trim() ?? '',
  ENVIRONMENT: 'private',
  APP_VERSION: '0.0.0',
} as unknown as Env & DeliverySettings;
if (Boolean(env.TURNSTILE_SITE_KEY) !== Boolean(env.TURNSTILE_SECRET))
  throw new Error('Set both Turnstile keys');
const app = createApiApp({ openCommentImage: openPrivateCommentImage });
const proxies = trustedProxyAddresses(process.env.TRUSTED_PROXY_IPS);
function dispatch(request: Request, address: string | undefined) {
  // Set the Fetch headers that both Hono and Better Auth read and clone.
  if (address) request.headers.set('cf-connecting-ip', address);
  else request.headers.delete('cf-connecting-ip');
  return app.fetch(request, env);
}
const api = getRequestListener(async (request, { incoming }) =>
  compressPublicFeed(
    request,
    await dispatch(
      request,
      clientAddress(proxies, incoming.socket.remoteAddress, incoming.headers['x-real-ip']),
    ),
  ),
);
const serveEmbed = await loadEmbedAssets(join(root, 'packages/embed/dist/browser'));
const adminBuild = pathToFileURL(join(root, 'apps/admin/build/handler.js')).href;
const admin = ((await import(adminBuild)) as { handler: RequestListener }).handler;
const server = createServer((request, response) => {
  const path = resolveOriginPath(request.url, origin);
  if (path === null) {
    response.writeHead(400).end();
    return;
  }
  if (serveEmbed(path, request, response)) return;
  if (/^\/(v1\/|health\/|api\/auth\/|openapi\.json$)/.test(path)) {
    void api(request, response);
    return;
  }
  const address = clientAddress(
    proxies,
    request.socket.remoteAddress,
    request.headers['x-real-ip'],
  );
  // adapter-node exposes this particular incoming request as event.platform.req.
  // A portal request can call the API directly with its original socket identity.
  Object.assign(request, { bluaApiFetch: (internal: Request) => dispatch(internal, address) });
  admin(request, response);
});
const port = Number(nonEmpty(process.env.PORT) ?? 8080);
server.listen(port, nonEmpty(process.env.HOST) ?? '0.0.0.0', () =>
  console.log('Blua listening on port ' + port),
);
const smtpPort = Number(nonEmpty(env.SMTP_PORT) ?? 465);
const smtp = nodemailer.createTransport({
  host: env.SMTP_HOST?.trim(),
  port: smtpPort,
  secure: smtpPort === 465,
  requireTLS: true,
  connectionTimeout: 10000,
  socketTimeout: 10000,
  ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } } : {}),
});
let processing: Promise<void> | null = null;
let stopping = false;
function tick() {
  if (processing || stopping) return;
  processing = processOutbox(env, async (message) => {
    if (!env.SMTP_HOST?.trim()) throw new Error('Missing SMTP_HOST');
    await smtp.sendMail(message);
  })
    .catch(() => {
      console.error('Outbox poll failed');
    })
    .finally(() => {
      processing = null;
    });
}
const timer = setInterval(tick, 30000).unref();
tick();

async function shutdown() {
  if (stopping) return;
  stopping = true;
  clearInterval(timer);
  await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
  await processing;
  smtp.close();
  await database.close();
  process.exit(0);
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void shutdown());
}
