import {
  commentListResponseSchema,
  commentRepliesResponseSchema,
  publicBootstrapResponseSchema,
} from '@blua/contracts';
import { dataSchema } from '@blua/db';
import { decodeCursor, encodeCursor } from '@blua/domain';
import { createRoute, type OpenAPIHono } from '@hono/zod-openapi';
import { and, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { AppEnvironment } from './app.js';
import { sha256Hex } from './lib/hash.js';
import { createApiProblem, problemResponses } from './lib/problem.js';
import { toPagePublic, toSitePublic } from './lib/projections.js';
import { resolveOrCreatePage, resolveSiteContext } from './lib/site.js';
import {
  buildThreadPage,
  readRepliesPage,
  readRootsPage,
  type ThreadSort,
} from './lib/thread-read.js';

const ROOTS_PAGE_SIZE = 20;
const REPLIES_PER_ROOT = 3;
const REPLIES_PAGE_SIZE = 20;

const siteParamsSchema = z.object({
  siteKey: z.string().min(1).max(100),
});

const commentParamsSchema = siteParamsSchema.extend({
  commentId: z.string().min(1).max(64),
});

const sortSchema = z.enum(['newest', 'oldest']).default('newest');

const bootstrapRoute = createRoute({
  method: 'get',
  path: '/v1/sites/{siteKey}/bootstrap',
  tags: ['Comments'],
  summary: 'Load the public site/page/thread bootstrap for an embed page',
  request: {
    params: siteParamsSchema,
    query: z.object({
      pageKey: z.string().min(1).max(500),
      pageTitle: z.string().max(300).optional(),
      view: z.enum(['full', 'compact']).default('full'),
      sort: sortSchema,
    }),
  },
  responses: {
    200: {
      description: 'Public bootstrap payload',
      content: { 'application/json': { schema: publicBootstrapResponseSchema } },
    },
    304: { description: 'Unchanged since the provided ETag' },
    ...problemResponses(400, 404),
  },
});

const listCommentsRoute = createRoute({
  method: 'get',
  path: '/v1/sites/{siteKey}/comments',
  tags: ['Comments'],
  summary: 'Paginate root comments of a page with a signed keyset cursor',
  request: {
    params: siteParamsSchema,
    query: z.object({
      pageKey: z.string().min(1).max(500),
      sort: sortSchema,
      cursor: z.string().optional(),
    }),
  },
  responses: {
    200: {
      description: 'A page of root threads',
      content: { 'application/json': { schema: commentListResponseSchema } },
    },
    ...problemResponses(400, 404),
  },
});

const listRepliesRoute = createRoute({
  method: 'get',
  path: '/v1/sites/{siteKey}/comments/{commentId}/replies',
  tags: ['Comments'],
  summary: 'Paginate replies of a root comment (or children of a comment)',
  request: {
    params: commentParamsSchema,
    query: z.object({
      cursor: z.string().optional(),
    }),
  },
  responses: {
    200: {
      description: 'A page of replies, oldest first',
      content: { 'application/json': { schema: commentRepliesResponseSchema } },
    },
    ...problemResponses(400, 404),
  },
});

async function cursorForLastRow(
  sort: ThreadSort,
  row: { createdAt: Date; id: string },
  secret: string,
): Promise<string> {
  return encodeCursor({ sort, lastCreatedAt: row.createdAt.getTime(), lastId: row.id }, secret);
}

export function registerPublicReadRoutes(app: OpenAPIHono<AppEnvironment>): void {
  app.openapi(bootstrapRoute, async (context) => {
    const { siteKey } = context.req.valid('param');
    const { pageKey, pageTitle, sort, view } = context.req.valid('query');

    const resolved = await resolveSiteContext(context.env, siteKey, context.req.raw);
    if (!resolved) {
      return context.json(
        createApiProblem(context, {
          status: 404,
          code: 'site_not_found',
          title: 'Site not found',
          detail: 'No site exists for the given site key.',
        }),
        404,
      );
    }

    const page = await resolveOrCreatePage(
      resolved.dataDb,
      resolved.site.id,
      pageKey,
      {
        title: pageTitle,
      },
      false,
    );
    if (page.status === 'hidden')
      return context.json(
        createApiProblem(context, {
          status: 404,
          code: 'page_hidden',
          title: 'Page unavailable',
          detail: 'Page unavailable',
        }),
        404,
      );

    const etag = `W/"${await sha256Hex(
      `${siteKey}|${pageKey}|${sort}|${view}|${page.contentVersion}|${resolved.site.updatedAt.getTime()}|${context.env.TURNSTILE_SITE_KEY}`,
    )}"`;
    context.header('ETag', etag);
    context.header('Cache-Control', 'public, max-age=0, must-revalidate');
    const ifNoneMatch = context.req.header('If-None-Match');
    if (ifNoneMatch?.includes(etag)) {
      return context.body(null, 304);
    }

    const rootsPage = await readRootsPage(
      resolved.dataDb,
      resolved.site.id,
      page.id,
      sort,
      null,
      view === 'compact' ? 8 : ROOTS_PAGE_SIZE,
      view === 'compact' ? 1 : REPLIES_PER_ROOT,
    );
    const nextCursor =
      rootsPage.hasMore && rootsPage.lastRoot
        ? await cursorForLastRow(sort, rootsPage.lastRoot, context.env.CURSOR_SECRET)
        : null;

    const body = {
      site: toSitePublic(
        resolved.site,
        context.env.TURNSTILE_SITE_KEY || undefined,
        resolved.policy.privacyUrl,
        resolved.policy.imagesPerSite > 0,
      ),
      page: toPagePublic(page),
      threads: buildThreadPage(rootsPage, nextCursor, page.rootCount),
      serverTime: new Date().toISOString(),
    };
    return context.json(body, 200);
  });

  app.openapi(listCommentsRoute, async (context) => {
    const { siteKey } = context.req.valid('param');
    const { pageKey, sort, cursor } = context.req.valid('query');

    const resolved = await resolveSiteContext(context.env, siteKey, context.req.raw);
    if (!resolved) {
      return context.json(
        createApiProblem(context, {
          status: 404,
          code: 'site_not_found',
          title: 'Site not found',
          detail: 'No site exists for the given site key.',
        }),
        404,
      );
    }

    let position = null;
    if (cursor !== undefined) {
      position = await decodeCursor(cursor, context.env.CURSOR_SECRET);
      if (position?.sort !== sort) {
        return context.json(
          createApiProblem(context, {
            status: 400,
            code: 'cursor_invalid',
            title: 'Invalid cursor',
            detail: 'The pagination cursor is invalid, expired, or does not match the query.',
          }),
          400,
        );
      }
    }

    const page = await resolveOrCreatePage(resolved.dataDb, resolved.site.id, pageKey, {}, false);
    if (page.status === 'hidden')
      return context.json(
        createApiProblem(context, {
          status: 404,
          code: 'page_hidden',
          title: 'Page unavailable',
          detail: 'Page unavailable',
        }),
        404,
      );
    const rootsPage = await readRootsPage(
      resolved.dataDb,
      resolved.site.id,
      page.id,
      sort,
      position,
      ROOTS_PAGE_SIZE,
      REPLIES_PER_ROOT,
    );
    const nextCursor =
      rootsPage.hasMore && rootsPage.lastRoot
        ? await cursorForLastRow(sort, rootsPage.lastRoot, context.env.CURSOR_SECRET)
        : null;

    const body = {
      threads: buildThreadPage(rootsPage, nextCursor, page.rootCount),
      page: toPagePublic(page),
    };
    return context.json(body, 200);
  });

  app.openapi(listRepliesRoute, async (context) => {
    const { siteKey, commentId } = context.req.valid('param');
    const { cursor } = context.req.valid('query');

    const resolved = await resolveSiteContext(context.env, siteKey, context.req.raw);
    if (!resolved) {
      return context.json(
        createApiProblem(context, {
          status: 404,
          code: 'site_not_found',
          title: 'Site not found',
          detail: 'No site exists for the given site key.',
        }),
        404,
      );
    }

    let position = null;
    if (cursor !== undefined) {
      position = await decodeCursor(cursor, context.env.CURSOR_SECRET);
      if (position?.sort !== 'oldest') {
        return context.json(
          createApiProblem(context, {
            status: 400,
            code: 'cursor_invalid',
            title: 'Invalid cursor',
            detail: 'The pagination cursor is invalid, expired, or does not match the query.',
          }),
          400,
        );
      }
    }

    const [comment] = await resolved.dataDb
      .select()
      .from(dataSchema.comments)
      .where(
        and(
          eq(dataSchema.comments.siteId, resolved.site.id),
          eq(dataSchema.comments.id, commentId),
          sql`exists (select 1 from pages where pages.id = ${dataSchema.comments.pageId} and ${ne(dataSchema.pages.status, 'hidden')})`,
          sql`exists (select 1 from comments root where root.id = coalesce(${dataSchema.comments.rootId}, ${dataSchema.comments.id}) and root.status in ('published','deleted'))`,
        ),
      )
      .limit(1);
    if (!comment || !['published', 'deleted'].includes(comment.status)) {
      return context.json(
        createApiProblem(context, {
          status: 404,
          code: 'comment_not_found',
          title: 'Comment not found',
          detail: 'The requested comment does not exist.',
        }),
        404,
      );
    }

    const repliesPage = await readRepliesPage(
      resolved.dataDb,
      resolved.site.id,
      comment,
      position,
      REPLIES_PAGE_SIZE,
    );
    const nextCursor =
      repliesPage.hasMore && repliesPage.lastReply
        ? await cursorForLastRow('oldest', repliesPage.lastReply, context.env.CURSOR_SECRET)
        : null;

    const body = { replies: repliesPage.replies, nextCursor };
    return context.json(body, 200);
  });
}
