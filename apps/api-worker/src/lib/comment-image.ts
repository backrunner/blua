import type { OpenAPIHono } from '@hono/zod-openapi';
import type { AppEnvironment } from '../app.js';
import { COMMENT_IMAGE_STORED_BYTES } from '@blua/contracts/comment-media';
import { storedImageType } from './content.js';
import { resolveSiteContext } from './site.js';

async function imageResponse(env: Env, key: string | null | undefined, publicImage: boolean) {
  if (!key) return new Response(null, { status: 404 });
  const object = await env.CONTENT.get(key);
  if (
    !object ||
    !Number.isSafeInteger(object.size) ||
    object.size < 1 ||
    object.size > COMMENT_IMAGE_STORED_BYTES
  )
    return new Response(null, { status: 404 });
  return new Response(object.body, {
    headers: {
      'Content-Type': storedImageType(key),
      'Content-Length': String(object.size),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
      'Cross-Origin-Resource-Policy': publicImage ? 'cross-origin' : 'same-origin',
    },
  });
}

export function registerCommentImages(app: OpenAPIHono<AppEnvironment>) {
  app.get('/v1/sites/:siteKey/comments/:id/image', async (c) => {
    const site = await resolveSiteContext(c.env, c.req.param('siteKey'), c.req.raw);
    if (!site) return c.notFound();
    const row = await c.env.DATA_00.prepare(
      `select c.image_key from comments c join pages p on p.id=c.page_id and p.site_id=c.site_id
       join comments root on root.id=coalesce(c.root_id,c.id) and root.site_id=c.site_id and root.page_id=c.page_id
       where c.site_id=? and c.id=? and c.status='published' and c.deleted_at is null
       and p.status<>'hidden' and root.status in ('published','deleted')`,
    )
      .bind(site.site.id, c.req.param('id'))
      .first<{ image_key: string | null }>();
    return imageResponse(c.env, row?.image_key, true);
  });
  app.get('/v1/admin/comments/:id/image', async (c) => {
    const row = await c.env.DATA_00.prepare(
      'select image_key from comments where id=? and deleted_at is null',
    )
      .bind(c.req.param('id'))
      .first<{ image_key: string | null }>();
    return imageResponse(c.env, row?.image_key, false);
  });
}
