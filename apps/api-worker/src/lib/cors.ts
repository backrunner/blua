import { controlSchema, createControlDatabase } from '@blua/db';
import { eq } from 'drizzle-orm';
import type { MiddlewareHandler } from 'hono';

import { isActiveOrigin } from './site.js';

const SITE_PATH_PATTERN = /^\/v1\/sites\/([^/]+)/;
const ALLOW_HEADERS = 'Content-Type, Idempotency-Key, Blua-Guest-Token, If-None-Match';
const ALLOW_METHODS = 'GET, POST, PATCH, PUT, DELETE, OPTIONS';

// CORS for the browser embed: the request Origin is echoed only when it
// matches an active site origin; unknown/absent origins get no CORS headers
// (mutations additionally reject unknown origins in their handlers).
export function embedCorsMiddleware(): MiddlewareHandler<{
  Bindings: Env;
  Variables: { requestId: string };
}> {
  return async (context, next) => {
    const origin = context.req.header('Origin');
    const siteKey = SITE_PATH_PATTERN.exec(new URL(context.req.url).pathname)?.[1];

    let allowedOrigin: string | null = null;
    if (origin && siteKey) {
      const controlDb = createControlDatabase(context.env.CONTROL);
      const [site] = await controlDb
        .select({ id: controlSchema.sites.id })
        .from(controlSchema.sites)
        .where(eq(controlSchema.sites.siteKey, siteKey))
        .limit(1);
      if (site && (await isActiveOrigin(controlDb, site.id, origin))) {
        allowedOrigin = origin;
      }
    }

    if (context.req.method === 'OPTIONS') {
      const headers = new Headers();
      if (allowedOrigin !== null) {
        headers.set('Access-Control-Allow-Origin', allowedOrigin);
        headers.set('Access-Control-Allow-Headers', ALLOW_HEADERS);
        headers.set('Access-Control-Allow-Methods', ALLOW_METHODS);
        headers.set('Vary', 'Origin');
      }
      return new Response(null, { status: 204, headers });
    }

    await next();

    if (allowedOrigin !== null) {
      context.res.headers.set('Access-Control-Allow-Origin', allowedOrigin);
      context.res.headers.set('Vary', 'Origin');
    }
    return undefined;
  };
}
