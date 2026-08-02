import {
  commentResponseSchema,
  createCommentRequestSchema,
  createCommentResponseSchema,
  updateCommentRequestSchema,
  voteRequestSchema,
  type CommentPublic,
  type CreateCommentResponse,
} from '@blua/contracts';
import { dataSchema } from '@blua/db';
import {
  MARKDOWN_RENDERER_VERSION,
  generateGuestToken,
  guestActorFingerprint,
  renderMarkdown,
  toCommentPublic,
  type CommentRow,
} from '@blua/domain';
import { createRoute, type OpenAPIHono } from '@hono/zod-openapi';
import { and, eq, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { z } from 'zod';

import type { AppEnvironment } from './app.js';
import {
  GUEST_TOKEN_HEADER,
  buildNewGuestIdentity,
  resolveGuestIdentity,
  type GuestIdentity,
  type NewGuestIdentity,
} from './lib/guest.js';
import { canonicalJson, sha256Hex } from './lib/hash.js';
import { uuidv7 } from './lib/ids.js';
import { buildOutboxEventRow } from './lib/outbox.js';
import { createApiProblem, problemResponses } from './lib/problem.js';
import { RATE_LIMITS, evaluateRateLimit } from './lib/rate-limit.js';
import { siteverifyTurnstile, type TurnstileVerifier } from './lib/turnstile.js';
import {
  isActiveOrigin,
  resolveOrCreatePage,
  resolveSiteContext,
  type SiteContext,
} from './lib/site.js';
import { toPublicCommentRow, type CommentDbRow } from './lib/thread-read.js';

const comments = dataSchema.comments;

const COMMENT_IDEMPOTENCY_SCOPE = 'comment:create';
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const EDIT_WINDOW_MS = 15 * 60 * 1000;
const IDEMPOTENCY_KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const siteParamsSchema = z.object({
  siteKey: z.string().min(1).max(100),
});

const commentParamsSchema = siteParamsSchema.extend({
  commentId: z.string().min(1).max(64),
});

const createCommentRoute = createRoute({
  method: 'post',
  path: '/v1/sites/{siteKey}/comments',
  tags: ['Comments'],
  summary: 'Create a comment or reply (idempotent)',
  request: {
    params: siteParamsSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: createCommentRequestSchema } },
    },
  },
  responses: {
    201: {
      description: 'Comment created (or idempotent replay)',
      content: { 'application/json': { schema: createCommentResponseSchema } },
    },
    ...problemResponses(400, 403, 404, 409, 429),
  },
});

const updateCommentRoute = createRoute({
  method: 'patch',
  path: '/v1/sites/{siteKey}/comments/{commentId}',
  tags: ['Comments'],
  summary: 'Edit an own comment within the edit window',
  request: {
    params: commentParamsSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: updateCommentRequestSchema } },
    },
  },
  responses: {
    200: {
      description: 'The updated comment',
      content: { 'application/json': { schema: commentResponseSchema } },
    },
    ...problemResponses(400, 403, 404, 409),
  },
});

const deleteCommentRoute = createRoute({
  method: 'delete',
  path: '/v1/sites/{siteKey}/comments/{commentId}',
  tags: ['Comments'],
  summary: 'Delete an own comment (tombstone when it has replies)',
  request: { params: commentParamsSchema },
  responses: {
    204: { description: 'Comment deleted or tombstoned' },
    ...problemResponses(403, 404),
  },
});

const putVoteRoute = createRoute({
  method: 'put',
  path: '/v1/sites/{siteKey}/comments/{commentId}/vote',
  tags: ['Comments'],
  summary: 'Set or switch the caller vote on a comment',
  request: {
    params: commentParamsSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: voteRequestSchema } },
    },
  },
  responses: {
    200: {
      description: 'The comment with updated counters and viewer vote',
      content: { 'application/json': { schema: commentResponseSchema } },
    },
    ...problemResponses(400, 403, 404, 429),
  },
});

const deleteVoteRoute = createRoute({
  method: 'delete',
  path: '/v1/sites/{siteKey}/comments/{commentId}/vote',
  tags: ['Comments'],
  summary: 'Remove the caller vote from a comment (idempotent)',
  request: { params: commentParamsSchema },
  responses: {
    200: {
      description: 'The comment with updated counters',
      content: { 'application/json': { schema: commentResponseSchema } },
    },
    ...problemResponses(403, 404),
  },
});

// Minimal structural context shape shared by the mutation helpers; the hono
// route context satisfies it structurally.
interface MutationContext {
  get(key: 'requestId'): string;
  req: {
    url: string;
    header(name: string): string | undefined;
  };
}

type Problem = ReturnType<typeof createApiProblem>;

type BatchStatement = BatchItem<'sqlite'>;

// D1 batch requires a non-empty statement list; the dynamic mutation batches
// always contain at least the comment write, so this just proves it to TS.
function asBatch(statements: BatchStatement[]): [BatchStatement, ...BatchStatement[]] {
  const [first, ...rest] = statements;
  if (!first) {
    throw new Error('empty mutation batch');
  }
  return [first, ...rest];
}

function siteNotFoundProblem(context: MutationContext): Problem {
  return createApiProblem(context, {
    status: 404,
    code: 'site_not_found',
    title: 'Site not found',
    detail: 'No site exists for the given site key.',
  });
}

function commentNotFoundProblem(context: MutationContext): Problem {
  return createApiProblem(context, {
    status: 404,
    code: 'comment_not_found',
    title: 'Comment not found',
    detail: 'The requested comment does not exist.',
  });
}

function guestSessionInvalidProblem(context: MutationContext): Problem {
  return createApiProblem(context, {
    status: 403,
    code: 'guest_session_invalid',
    title: 'Guest session invalid',
    detail: 'A valid guest token is required for this operation.',
  });
}

// Browser mutations must come from an active site origin; requests without an
// Origin header are treated as non-browser clients and allowed for now.
async function disallowedOriginProblem(
  context: MutationContext,
  resolved: SiteContext,
): Promise<Problem | null> {
  const origin = context.req.header('Origin');
  if (!origin) {
    return null;
  }
  const allowed = await isActiveOrigin(resolved.controlDb, resolved.site.id, origin);
  if (allowed) {
    return null;
  }
  return createApiProblem(context, {
    status: 403,
    code: 'origin_not_allowed',
    title: 'Origin not allowed',
    detail: 'The request origin is not an active origin of this site.',
  });
}

async function findComment(
  resolved: SiteContext,
  commentId: string,
): Promise<CommentDbRow | undefined> {
  const [comment] = await resolved.dataDb
    .select()
    .from(comments)
    .where(and(eq(comments.siteId, resolved.site.id), eq(comments.id, commentId)))
    .limit(1);
  return comment;
}

type GuestAuth = { readonly identity: GuestIdentity } | { readonly problem: Problem };

// Author-scoped mutations require a valid guest session.
async function requireGuest(context: MutationContext, resolved: SiteContext): Promise<GuestAuth> {
  const token = context.req.header(GUEST_TOKEN_HEADER);
  if (!token) {
    return { problem: guestSessionInvalidProblem(context) };
  }
  const identity = await resolveGuestIdentity(resolved.dataDb, resolved.site.id, token);
  if (!identity) {
    return { problem: guestSessionInvalidProblem(context) };
  }
  return { identity };
}

function projectComment(row: CommentDbRow, viewerVote?: 'up' | 'down' | null): CommentPublic {
  const publicRow = toPublicCommentRow(row);
  if (publicRow === null) {
    throw new Error('comment is not publicly visible');
  }
  return viewerVote === undefined
    ? toCommentPublic(publicRow)
    : toCommentPublic(publicRow, { viewerVote });
}

export interface CommentMutationDeps {
  readonly turnstileVerifier: TurnstileVerifier;
}

export function registerCommentMutationRoutes(
  app: OpenAPIHono<AppEnvironment>,
  deps: CommentMutationDeps = { turnstileVerifier: siteverifyTurnstile },
): void {
  app.openapi(createCommentRoute, async (context) => {
    const { siteKey } = context.req.valid('param');
    const body = context.req.valid('json');

    const resolved = await resolveSiteContext(context.env, siteKey);
    if (!resolved) {
      return context.json(siteNotFoundProblem(context), 404);
    }
    const originProblem = await disallowedOriginProblem(context, resolved);
    if (originProblem) {
      return context.json(originProblem, 403);
    }

    const idempotencyKey = context.req.header('Idempotency-Key');
    if (!idempotencyKey) {
      return context.json(
        createApiProblem(context, {
          status: 400,
          code: 'validation_failed',
          title: 'Validation failed',
          detail: 'The Idempotency-Key header is required.',
          fields: [{ path: ['Idempotency-Key'], reason: 'required' }],
        }),
        400,
      );
    }
    if (!IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey)) {
      return context.json(
        createApiProblem(context, {
          status: 400,
          code: 'validation_failed',
          title: 'Validation failed',
          detail: 'The Idempotency-Key header must be a UUID.',
          fields: [{ path: ['Idempotency-Key'], reason: 'not_uuid' }],
        }),
        400,
      );
    }

    const page = await resolveOrCreatePage(resolved.dataDb, resolved.site.id, body.page.key, {
      title: body.page.title,
      canonicalUrl: body.page.canonicalUrl,
    });
    if (page.status === 'locked') {
      return context.json(
        createApiProblem(context, {
          status: 403,
          code: 'page_locked',
          title: 'Page locked',
          detail: 'Comments are locked for this page.',
        }),
        403,
      );
    }

    // Honeypot: pretend success without persisting anything.
    if (body.client.honeypot !== undefined && body.client.honeypot.length > 0) {
      const now = new Date();
      const rendered = renderMarkdown(body.content.value);
      const fabricatedId = uuidv7();
      const fabricated: CommentRow = {
        id: fabricatedId,
        pageId: page.id,
        parentId: body.parentId ?? null,
        rootId: body.parentId ?? fabricatedId,
        replyToId: body.replyToId ?? null,
        depth: 0,
        authorName: body.author?.displayName ?? 'Guest',
        authorUrl: body.author?.websiteUrl ?? null,
        safeHtml: rendered.html,
        plainText: rendered.plainText,
        status: 'published',
        upVotes: 0,
        downVotes: 0,
        replyCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      const responseBody: CreateCommentResponse = {
        comment: toCommentPublic(fabricated),
        disposition: 'published',
        guestToken: generateGuestToken(),
      };
      context.header('Cache-Control', 'private, no-store');
      return context.json(responseBody, 201);
    }

    const requestHash = await sha256Hex(canonicalJson(body));
    const idempotencyRecords = dataSchema.idempotencyRecords;
    const [record] = await resolved.dataDb
      .select()
      .from(idempotencyRecords)
      .where(
        and(
          eq(idempotencyRecords.siteId, resolved.site.id),
          eq(idempotencyRecords.scope, COMMENT_IDEMPOTENCY_SCOPE),
          eq(idempotencyRecords.key, idempotencyKey),
        ),
      )
      .limit(1);
    const nowMs = Date.now();
    let deleteExpiredRecord = false;
    if (record) {
      if (record.expiresAt.getTime() > nowMs) {
        if (record.requestHash !== requestHash) {
          return context.json(
            createApiProblem(context, {
              status: 409,
              code: 'idempotency_conflict',
              title: 'Idempotency conflict',
              detail: 'The Idempotency-Key was already used with a different request body.',
            }),
            409,
          );
        }
        if (record.responseJson !== null) {
          context.header('Cache-Control', 'private, no-store');
          context.header('Idempotency-Replayed', 'true');
          return context.json(JSON.parse(record.responseJson) as CreateCommentResponse, 201);
        }
      } else {
        deleteExpiredRecord = true;
      }
    }

    // Turnstile challenge: required for guest creates whenever a secret is
    // configured. Runs after idempotency so replays of an already-verified
    // request do not burn a second token, and after the honeypot so silent
    // drops never verify.
    if (context.env.TURNSTILE_SECRET) {
      if (!body.challenge) {
        return context.json(
          createApiProblem(context, {
            status: 403,
            code: 'challenge_required',
            title: 'Challenge required',
            detail: 'A Turnstile challenge token is required to post a comment.',
          }),
          403,
        );
      }
      // The default verifier already fails closed; the guard keeps any
      // verifier implementation from ever failing open.
      let verified: boolean;
      try {
        verified = await deps.turnstileVerifier({
          secret: context.env.TURNSTILE_SECRET,
          token: body.challenge.token,
          remoteIp: context.req.header('cf-connecting-ip') ?? null,
          requestId: context.get('requestId'),
        });
      } catch {
        verified = false;
      }
      if (!verified) {
        return context.json(
          createApiProblem(context, {
            status: 403,
            code: 'challenge_failed',
            title: 'Challenge failed',
            detail: 'The challenge could not be verified. Please try again.',
          }),
          403,
        );
      }
    }

    let parent: CommentDbRow | undefined;
    if (body.parentId) {
      parent = await findComment(resolved, body.parentId);
      if (parent?.pageId !== page.id) {
        return context.json(commentNotFoundProblem(context), 404);
      }
    }

    // Guest identity: a valid token reuses its actor; an absent or invalid
    // token on comment create falls back to minting a fresh guest session.
    const guestToken = context.req.header(GUEST_TOKEN_HEADER);
    let identity: GuestIdentity | null = guestToken
      ? await resolveGuestIdentity(resolved.dataDb, resolved.site.id, guestToken)
      : null;
    let newGuest: NewGuestIdentity | null = null;
    if (!identity) {
      newGuest = await buildNewGuestIdentity(
        resolved.site.id,
        body.author?.displayName ?? 'Guest',
        body.author?.websiteUrl ?? null,
        context.req.header('Origin') ?? null,
      );
      identity = { actorId: newGuest.actorRow.id, sessionId: newGuest.sessionRow.id };
    }

    // Fixed-window rate limits, evaluated before the write batch is built:
    // per-actor (always) and per-IP hash (when the edge provides one).
    const actorScope = `comment:create:actor:${guestActorFingerprint(identity.actorId, resolved.site.id)}`;
    let limited = await evaluateRateLimit(
      resolved.dataDb,
      actorScope,
      RATE_LIMITS.commentCreateActor.limit,
      RATE_LIMITS.commentCreateActor.windowSeconds,
    );
    const clientIp = context.req.header('cf-connecting-ip');
    if (limited.allowed && clientIp) {
      const ipScope = `comment:create:ip:${await sha256Hex(clientIp)}`;
      limited = await evaluateRateLimit(
        resolved.dataDb,
        ipScope,
        RATE_LIMITS.commentCreateIp.limit,
        RATE_LIMITS.commentCreateIp.windowSeconds,
      );
    }
    if (!limited.allowed) {
      context.header('Retry-After', String(limited.retryAfterSeconds));
      return context.json(
        createApiProblem(context, {
          status: 429,
          code: 'rate_limited',
          title: 'Rate limit exceeded',
          detail: 'Please wait before posting again.',
          retryAfter: limited.retryAfterSeconds,
        }),
        429,
      );
    }

    let authorName: string;
    let authorUrl: string | null;
    if (body.author) {
      authorName = body.author.displayName;
      authorUrl = body.author.websiteUrl ?? null;
    } else if (newGuest) {
      authorName = newGuest.actorRow.displayName;
      authorUrl = newGuest.actorRow.websiteUrl;
    } else {
      const [actor] = await resolved.dataDb
        .select()
        .from(dataSchema.siteActors)
        .where(eq(dataSchema.siteActors.id, identity.actorId))
        .limit(1);
      authorName = actor?.displayName ?? 'Guest';
      authorUrl = actor?.websiteUrl ?? null;
    }

    const now = new Date();
    const rendered = renderMarkdown(body.content.value);
    const commentId = uuidv7();
    const rootId = parent ? (parent.rootId ?? parent.id) : commentId;
    const commentRow: CommentDbRow = {
      id: commentId,
      siteId: resolved.site.id,
      pageId: page.id,
      parentId: parent?.id ?? null,
      rootId,
      replyToId: body.replyToId ?? null,
      depth: parent ? parent.depth + 1 : 0,
      actorId: identity.actorId,
      authorName,
      authorUrl,
      sourceMarkdown: body.content.value,
      safeHtml: rendered.html,
      plainText: rendered.plainText,
      rendererVersion: MARKDOWN_RENDERER_VERSION,
      status: 'published',
      statusReason: null,
      upVotes: 0,
      downVotes: 0,
      replyCount: 0,
      version: 1,
      createdAt: now,
      updatedAt: now,
      publishedAt: now,
      deletedAt: null,
    };

    const responseBody: CreateCommentResponse = {
      comment: toCommentPublic({ ...commentRow, rootId, status: 'published' }),
      disposition: 'published',
      ...(newGuest ? { guestToken: newGuest.token } : {}),
    };
    const responseJson = JSON.stringify(responseBody);
    const requestId = context.get('requestId');

    // All-or-nothing write: comment, counters, outbox event, and the
    // idempotency record land in one D1 batch.
    const statements: BatchStatement[] = [];
    if (deleteExpiredRecord) {
      statements.push(
        resolved.dataDb
          .delete(idempotencyRecords)
          .where(
            and(
              eq(idempotencyRecords.siteId, resolved.site.id),
              eq(idempotencyRecords.scope, COMMENT_IDEMPOTENCY_SCOPE),
              eq(idempotencyRecords.key, idempotencyKey),
            ),
          ),
      );
    }
    if (newGuest) {
      statements.push(resolved.dataDb.insert(dataSchema.siteActors).values(newGuest.actorRow));
      statements.push(resolved.dataDb.insert(dataSchema.guestSessions).values(newGuest.sessionRow));
    }
    statements.push(resolved.dataDb.insert(comments).values(commentRow));
    if (parent) {
      statements.push(
        resolved.dataDb
          .update(comments)
          .set({ replyCount: sql`${comments.replyCount} + 1`, updatedAt: now })
          .where(eq(comments.id, parent.id)),
      );
    }
    statements.push(
      resolved.dataDb
        .update(dataSchema.pages)
        .set({
          commentCount: sql`${dataSchema.pages.commentCount} + 1`,
          ...(parent ? {} : { rootCount: sql`${dataSchema.pages.rootCount} + 1` }),
          lastCommentedAt: now,
          contentVersion: sql`${dataSchema.pages.contentVersion} + 1`,
          updatedAt: now,
        })
        .where(eq(dataSchema.pages.id, page.id)),
    );
    statements.push(
      resolved.dataDb.insert(idempotencyRecords).values({
        siteId: resolved.site.id,
        scope: COMMENT_IDEMPOTENCY_SCOPE,
        key: idempotencyKey,
        requestHash,
        resourceId: commentId,
        responseJson,
        expiresAt: new Date(nowMs + IDEMPOTENCY_TTL_MS),
        createdAt: now,
      }),
    );
    statements.push(
      resolved.dataDb.insert(dataSchema.outboxEvents).values(
        buildOutboxEventRow(resolved.site.id, requestId, 'comment.created.v1', commentId, {
          commentId,
          pageId: page.id,
          rootId,
          parentId: commentRow.parentId,
        }),
      ),
    );
    await resolved.dataDb.batch(asBatch(statements));

    context.header('Cache-Control', 'private, no-store');
    return context.json(responseBody, 201);
  });

  app.openapi(updateCommentRoute, async (context) => {
    const { siteKey, commentId } = context.req.valid('param');
    const body = context.req.valid('json');

    const resolved = await resolveSiteContext(context.env, siteKey);
    if (!resolved) {
      return context.json(siteNotFoundProblem(context), 404);
    }
    const originProblem = await disallowedOriginProblem(context, resolved);
    if (originProblem) {
      return context.json(originProblem, 403);
    }

    const auth = await requireGuest(context, resolved);
    if ('problem' in auth) {
      return context.json(auth.problem, 403);
    }
    const comment = await findComment(resolved, commentId);
    if (!comment || comment.status === 'deleted') {
      return context.json(commentNotFoundProblem(context), 404);
    }
    if (comment.actorId !== auth.identity.actorId) {
      return context.json(
        createApiProblem(context, {
          status: 403,
          code: 'forbidden',
          title: 'Forbidden',
          detail: 'Only the author can edit this comment.',
        }),
        403,
      );
    }
    if (Date.now() - comment.createdAt.getTime() > EDIT_WINDOW_MS) {
      return context.json(
        createApiProblem(context, {
          status: 403,
          code: 'edit_window_expired',
          title: 'Edit window expired',
          detail: 'This comment can no longer be edited.',
        }),
        403,
      );
    }
    if (body.version !== comment.version) {
      return context.json(
        createApiProblem(context, {
          status: 409,
          code: 'version_conflict',
          title: 'Version conflict',
          detail: `The stored version is ${comment.version}.`,
        }),
        409,
      );
    }

    const now = new Date();
    const rendered = renderMarkdown(body.content.value);
    const nextVersion = comment.version + 1;
    await resolved.dataDb.batch([
      resolved.dataDb
        .update(comments)
        .set({
          sourceMarkdown: body.content.value,
          safeHtml: rendered.html,
          plainText: rendered.plainText,
          rendererVersion: MARKDOWN_RENDERER_VERSION,
          version: nextVersion,
          updatedAt: now,
        })
        .where(eq(comments.id, comment.id)),
      resolved.dataDb
        .update(dataSchema.pages)
        .set({
          contentVersion: sql`${dataSchema.pages.contentVersion} + 1`,
          updatedAt: now,
        })
        .where(eq(dataSchema.pages.id, comment.pageId)),
      resolved.dataDb.insert(dataSchema.outboxEvents).values(
        buildOutboxEventRow(
          resolved.site.id,
          context.get('requestId'),
          'comment.edited.v1',
          comment.id,
          {
            commentId: comment.id,
            pageId: comment.pageId,
            rootId: comment.rootId,
            parentId: comment.parentId,
          },
        ),
      ),
    ]);

    const fresh = await findComment(resolved, comment.id);
    if (!fresh) {
      throw new Error('comment vanished after update');
    }
    context.header('Cache-Control', 'private, no-store');
    return context.json({ comment: projectComment(fresh) }, 200);
  });

  app.openapi(deleteCommentRoute, async (context) => {
    const { siteKey, commentId } = context.req.valid('param');

    const resolved = await resolveSiteContext(context.env, siteKey);
    if (!resolved) {
      return context.json(siteNotFoundProblem(context), 404);
    }
    const originProblem = await disallowedOriginProblem(context, resolved);
    if (originProblem) {
      return context.json(originProblem, 403);
    }

    const auth = await requireGuest(context, resolved);
    if ('problem' in auth) {
      return context.json(auth.problem, 403);
    }
    const comment = await findComment(resolved, commentId);
    if (!comment || comment.status === 'deleted') {
      return context.json(commentNotFoundProblem(context), 404);
    }
    if (comment.actorId !== auth.identity.actorId) {
      return context.json(
        createApiProblem(context, {
          status: 403,
          code: 'forbidden',
          title: 'Forbidden',
          detail: 'Only the author can delete this comment.',
        }),
        403,
      );
    }

    const now = new Date();
    const tombstone = comment.replyCount > 0;
    const statements: BatchStatement[] = [];
    if (tombstone) {
      statements.push(
        resolved.dataDb
          .update(comments)
          .set({
            status: 'deleted' as const,
            safeHtml: '',
            plainText: '',
            authorName: '',
            authorUrl: null,
            deletedAt: now,
            version: comment.version + 1,
            updatedAt: now,
          })
          .where(eq(comments.id, comment.id)),
      );
      statements.push(
        resolved.dataDb
          .update(dataSchema.pages)
          .set({
            contentVersion: sql`${dataSchema.pages.contentVersion} + 1`,
            updatedAt: now,
          })
          .where(eq(dataSchema.pages.id, comment.pageId)),
      );
    } else {
      statements.push(resolved.dataDb.delete(comments).where(eq(comments.id, comment.id)));
      if (comment.parentId !== null) {
        statements.push(
          resolved.dataDb
            .update(comments)
            .set({ replyCount: sql`max(${comments.replyCount} - 1, 0)`, updatedAt: now })
            .where(eq(comments.id, comment.parentId)),
        );
      }
      statements.push(
        resolved.dataDb
          .update(dataSchema.pages)
          .set({
            commentCount: sql`max(${dataSchema.pages.commentCount} - 1, 0)`,
            ...(comment.parentId === null
              ? { rootCount: sql`max(${dataSchema.pages.rootCount} - 1, 0)` }
              : {}),
            contentVersion: sql`${dataSchema.pages.contentVersion} + 1`,
            updatedAt: now,
          })
          .where(eq(dataSchema.pages.id, comment.pageId)),
      );
    }
    statements.push(
      resolved.dataDb.insert(dataSchema.outboxEvents).values(
        buildOutboxEventRow(
          resolved.site.id,
          context.get('requestId'),
          'comment.deleted.v1',
          comment.id,
          {
            commentId: comment.id,
            pageId: comment.pageId,
            rootId: comment.rootId,
            parentId: comment.parentId,
          },
        ),
      ),
    );
    await resolved.dataDb.batch(asBatch(statements));

    context.header('Cache-Control', 'private, no-store');
    return context.body(null, 204);
  });

  app.openapi(putVoteRoute, async (context) => {
    const { siteKey, commentId } = context.req.valid('param');
    const body = context.req.valid('json');

    const resolved = await resolveSiteContext(context.env, siteKey);
    if (!resolved) {
      return context.json(siteNotFoundProblem(context), 404);
    }
    const originProblem = await disallowedOriginProblem(context, resolved);
    if (originProblem) {
      return context.json(originProblem, 403);
    }

    const auth = await requireGuest(context, resolved);
    if ('problem' in auth) {
      return context.json(auth.problem, 403);
    }
    const comment = await findComment(resolved, commentId);
    if (!comment || comment.status === 'deleted') {
      return context.json(commentNotFoundProblem(context), 404);
    }

    const fingerprint = guestActorFingerprint(auth.identity.actorId, resolved.site.id);
    const voteLimit = await evaluateRateLimit(
      resolved.dataDb,
      `comment:vote:actor:${fingerprint}`,
      RATE_LIMITS.voteActor.limit,
      RATE_LIMITS.voteActor.windowSeconds,
    );
    if (!voteLimit.allowed) {
      context.header('Retry-After', String(voteLimit.retryAfterSeconds));
      return context.json(
        createApiProblem(context, {
          status: 429,
          code: 'rate_limited',
          title: 'Rate limit exceeded',
          detail: 'Please wait before voting again.',
          retryAfter: voteLimit.retryAfterSeconds,
        }),
        429,
      );
    }

    const value = body.value === 'up' ? 1 : -1;
    const votes = dataSchema.commentVotes;
    const [existing] = await resolved.dataDb
      .select()
      .from(votes)
      .where(
        and(
          eq(votes.siteId, resolved.site.id),
          eq(votes.commentId, comment.id),
          eq(votes.actorFingerprint, fingerprint),
        ),
      )
      .limit(1);

    const now = new Date();
    const upDelta = existing ? (existing.value === value ? 0 : value) : value === 1 ? 1 : 0;
    const downDelta = existing ? (existing.value === value ? 0 : -value) : value === -1 ? 1 : 0;
    const statements: BatchStatement[] = [];
    if (!existing) {
      statements.push(
        resolved.dataDb.insert(votes).values({
          id: uuidv7(),
          siteId: resolved.site.id,
          commentId: comment.id,
          actorFingerprint: fingerprint,
          value,
          createdAt: now,
          updatedAt: now,
        }),
      );
    } else if (existing.value !== value) {
      statements.push(
        resolved.dataDb
          .update(votes)
          .set({ value, updatedAt: now })
          .where(eq(votes.id, existing.id)),
      );
    }
    if (upDelta !== 0 || downDelta !== 0) {
      statements.push(
        resolved.dataDb
          .update(comments)
          .set({
            upVotes: sql`max(${comments.upVotes} + ${upDelta}, 0)`,
            downVotes: sql`max(${comments.downVotes} + ${downDelta}, 0)`,
            updatedAt: now,
          })
          .where(eq(comments.id, comment.id)),
        resolved.dataDb
          .update(dataSchema.pages)
          .set({
            contentVersion: sql`${dataSchema.pages.contentVersion} + 1`,
            updatedAt: now,
          })
          .where(eq(dataSchema.pages.id, comment.pageId)),
      );
    }
    if (statements.length > 0) {
      await resolved.dataDb.batch(asBatch(statements));
    }

    const fresh = await findComment(resolved, comment.id);
    if (!fresh) {
      throw new Error('comment vanished after vote');
    }
    context.header('Cache-Control', 'private, no-store');
    return context.json({ comment: projectComment(fresh, body.value) }, 200);
  });

  app.openapi(deleteVoteRoute, async (context) => {
    const { siteKey, commentId } = context.req.valid('param');

    const resolved = await resolveSiteContext(context.env, siteKey);
    if (!resolved) {
      return context.json(siteNotFoundProblem(context), 404);
    }
    const originProblem = await disallowedOriginProblem(context, resolved);
    if (originProblem) {
      return context.json(originProblem, 403);
    }

    const auth = await requireGuest(context, resolved);
    if ('problem' in auth) {
      return context.json(auth.problem, 403);
    }
    const comment = await findComment(resolved, commentId);
    if (!comment || comment.status === 'deleted') {
      return context.json(commentNotFoundProblem(context), 404);
    }

    const fingerprint = guestActorFingerprint(auth.identity.actorId, resolved.site.id);
    const votes = dataSchema.commentVotes;
    const [existing] = await resolved.dataDb
      .select()
      .from(votes)
      .where(
        and(
          eq(votes.siteId, resolved.site.id),
          eq(votes.commentId, comment.id),
          eq(votes.actorFingerprint, fingerprint),
        ),
      )
      .limit(1);

    if (existing) {
      const now = new Date();
      await resolved.dataDb.batch([
        resolved.dataDb.delete(votes).where(eq(votes.id, existing.id)),
        resolved.dataDb
          .update(comments)
          .set({
            upVotes: sql`max(${comments.upVotes} - ${existing.value === 1 ? 1 : 0}, 0)`,
            downVotes: sql`max(${comments.downVotes} - ${existing.value === -1 ? 1 : 0}, 0)`,
            updatedAt: now,
          })
          .where(eq(comments.id, comment.id)),
        resolved.dataDb
          .update(dataSchema.pages)
          .set({
            contentVersion: sql`${dataSchema.pages.contentVersion} + 1`,
            updatedAt: now,
          })
          .where(eq(dataSchema.pages.id, comment.pageId)),
      ]);
    }

    const fresh = await findComment(resolved, comment.id);
    if (!fresh) {
      throw new Error('comment vanished after vote removal');
    }
    context.header('Cache-Control', 'private, no-store');
    return context.json({ comment: projectComment(fresh, null) }, 200);
  });
}
