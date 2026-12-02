import {
  commentResponseSchema,
  createCommentRequestSchema,
  createCommentResponseSchema,
  updateCommentRequestSchema,
  voteRequestSchema,
  type CommentPublic,
  type CreateCommentResponse,
} from '@blua/contracts';
import { moderate } from '@blua/services';
import { sanitizePng } from './lib/avatar.js';
import { encodeCommentImage, type OpenCommentImage } from './lib/encode-comment-image.js';
import { writeCommentObject } from './lib/content.js';
import { bearerActor } from './lib/site-session.js';
import { networkScope } from './lib/abuse.js';
import { recountPage } from './lib/counts.js';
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
import { and, eq, isNull, lte, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { z } from 'zod';

import type { Context } from 'hono';
import type { AppEnvironment } from './app.js';
import {
  GUEST_TOKEN_HEADER,
  buildNewGuestIdentity,
  type GuestIdentity,
  type NewGuestIdentity,
} from './lib/guest.js';
import { canonicalJson, sha256Hex } from './lib/hash.js';
import { openReplay, sealReplay } from './lib/replay.js';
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
      content: {
        'application/json': { schema: createCommentRequestSchema },
        'multipart/mixed': {
          schema: z.object({
            comment: z.string().describe('JSON CreateCommentRequest without an image field'),
            description: z.string().trim().min(1).max(160),
            image: z.string().openapi({
              format: 'binary',
              description: 'JPEG, PNG or WebP, up to 16 MiB and 50 megapixels',
            }),
          }),
        },
      },
    },
  },
  responses: {
    201: {
      description: 'Comment created (or idempotent replay)',
      content: { 'application/json': { schema: createCommentResponseSchema } },
    },
    413: { description: 'Upload exceeds the comment or image size limit' },
    503: { description: 'Image processing is temporarily unavailable' },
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
    ...problemResponses(400, 403, 404, 409, 429),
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
  publicInteraction = false,
): Promise<CommentDbRow | undefined> {
  const [comment] = await resolved.dataDb
    .select()
    .from(comments)
    .where(
      and(
        eq(comments.siteId, resolved.site.id),
        eq(comments.id, commentId),
        publicInteraction
          ? sql`exists (select 1 from pages p where p.id=${comments.pageId} and p.site_id=${comments.siteId} and p.status='active')
        and exists (select 1 from comments root where root.id=coalesce(${comments.rootId},${comments.id})
          and root.site_id=${comments.siteId} and root.page_id=${comments.pageId} and root.status in ('published','deleted'))`
          : undefined,
      ),
    )
    .limit(1);
  return comment;
}

type GuestAuth = { readonly identity: GuestIdentity } | { readonly problem: Problem };

// Author-scoped mutations require a valid guest session.
function requireGuest(context: Context<AppEnvironment>): GuestAuth {
  const identity = context.get('guestIdentity');
  return identity ? { identity } : { problem: guestSessionInvalidProblem(context) };
}

// Moderation can wait on an upstream provider. Refresh a registered writer's
// first-party session before publishing its result.
async function stillAuthorized(context: Context<AppEnvironment>, site: SiteContext) {
  const token = context.req.header(GUEST_TOKEN_HEADER);
  return (
    token && (await bearerActor(context.env, site, context.req.raw, token))?.status === 'active'
  );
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
  readonly openCommentImage?: OpenCommentImage;
}

export function registerCommentMutationRoutes(
  app: OpenAPIHono<AppEnvironment>,
  deps: CommentMutationDeps = { turnstileVerifier: siteverifyTurnstile },
): void {
  app.openapi(createCommentRoute, async (context) => {
    const { siteKey } = context.req.valid('param');
    const body = context.req.valid('json');
    // The upload middleware has separated the attachment and validated the JSON part.
    if (!('page' in body))
      return context.json(
        createApiProblem(context, {
          status: 400,
          code: 'invalid_image',
          title: 'Invalid attachment',
          detail: 'The attachment must include a comment.',
        }),
        400,
      );
    const attachment = context.get('commentAttachment');
    if (attachment && body.image)
      return context.json(
        createApiProblem(context, {
          status: 400,
          code: 'invalid_image',
          title: 'Only one image is allowed',
          detail: 'Send one binary attachment or one inline PNG.',
        }),
        400,
      );

    const resolved = await resolveSiteContext(context.env, siteKey, context.req.raw);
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

    let page = await resolveOrCreatePage(
      resolved.dataDb,
      resolved.site.id,
      body.page.key,
      {
        title: body.page.title,
        canonicalUrl: body.page.canonicalUrl,
      },
      false,
    );
    if (page.status !== 'active') {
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

    const requestHash = await sha256Hex(
      canonicalJson({
        body,
        ...(attachment
          ? {
              attachment: {
                digest: await sha256Hex(await attachment.file.arrayBuffer()),
                description: attachment.description,
              },
            }
          : {}),
        origin: context.req.header('Origin') ?? '',
        token: context.req.header(GUEST_TOKEN_HEADER) ?? '',
      }),
    );
    const idempotencyRecords = dataSchema.idempotencyRecords;
    const scope = JSON.stringify([resolved.site.id, idempotencyKey, requestHash]);
    const lookup = () =>
      resolved.dataDb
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
    type RecordRow = typeof idempotencyRecords.$inferSelect;
    const replay = async (row: RecordRow | undefined) => {
      if (!row || row.expiresAt.getTime() <= Date.now()) return null;
      if (row.requestHash !== requestHash)
        return context.json(
          createApiProblem(context, {
            status: 409,
            code: 'idempotency_conflict',
            title: 'Idempotency conflict',
            detail: 'The Idempotency-Key was already used with a different request body.',
          }),
          409,
        );
      if (!row.responseJson) return null;
      const response = await openReplay(row.responseJson, context.env.CURSOR_SECRET, scope);
      context.header('Cache-Control', 'private, no-store');
      context.header('Idempotency-Replayed', 'true');
      return context.json(response, 201);
    };
    const [record] = await lookup();
    const previous = await replay(record);
    if (previous) return previous;
    const nowMs = Date.now();
    const deleteExpiredRecord = record && record.expiresAt.getTime() <= nowMs;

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
      parent = await findComment(resolved, body.parentId, true);
      if (parent?.pageId !== page.id || parent.status !== 'published') {
        return context.json(commentNotFoundProblem(context), 404);
      }
    }

    if (body.replyToId && body.replyToId !== body.parentId) {
      const target = await findComment(resolved, body.replyToId, true);
      if (
        !parent ||
        target?.status !== 'published' ||
        target.pageId !== page.id ||
        (target.rootId ?? target.id) !== (parent.rootId ?? parent.id)
      )
        return context.json(commentNotFoundProblem(context), 404);
    }

    // The middleware has already bound any presented credential to this site.
    let identity = context.get('guestIdentity');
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
      resolved.policy.postsPerMinute,
      RATE_LIMITS.commentCreateActor.windowSeconds,
    );
    const clientIp = context.req.header('cf-connecting-ip');
    if (limited.allowed && clientIp) {
      const ipScope = await networkScope(context.env.CURSOR_SECRET, resolved.site.id, clientIp);
      limited = await evaluateRateLimit(
        resolved.dataDb,
        ipScope,
        resolved.policy.ipPostsPerMinute,
        RATE_LIMITS.commentCreateIp.windowSeconds,
      );
      if (!limited.allowed && resolved.policy.cooldownMinutes > 0) {
        const expiresAt = Date.now() + resolved.policy.cooldownMinutes * 60000;
        await resolved.dataDb
          .insert(dataSchema.abuseBlocks)
          .values({ scope: ipScope, expiresAt })
          .onConflictDoUpdate({ target: dataSchema.abuseBlocks.scope, set: { expiresAt } });
      }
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

    const imageQuota = sql`(select count(*) from comments where site_id=${resolved.site.id} and image_key is not null)<${resolved.policy.imagesPerSite}`;
    const hasImageSpace = async () =>
      Boolean(await resolved.dataDb.get(sql`select 1 where ${imageQuota}`));
    const quotaProblem = () =>
      context.json(
        createApiProblem(context, {
          status: 409,
          code: 'image_quota',
          title: 'Comment image limit reached',
          detail: 'This site has reached its image allowance. You can still post text.',
        }),
        409,
      );
    let image: Awaited<ReturnType<typeof encodeCommentImage>> = null;
    if (attachment || body.image) {
      if (!(await hasImageSpace())) return quotaProblem();
      let file: Blob | undefined = attachment?.file;
      if (body.image) {
        const png = await sanitizePng(
          Uint8Array.from(atob(body.image.png), (ch) => ch.charCodeAt(0)),
        );
        if (png) file = new Blob([png], { type: 'image/png' });
      }
      if (file) image = await encodeCommentImage(file, context.env, deps.openCommentImage);
      if (!image)
        return context.json(
          createApiProblem(context, {
            status: 400,
            code: 'invalid_image',
            title: 'Invalid comment image',
            detail:
              'Use a JPEG, PNG or WebP up to 16 MiB, 50 megapixels and 12,000 pixels per side.',
          }),
          400,
        );
    }

    const actor =
      newGuest?.actorRow ??
      (
        await resolved.dataDb
          .select()
          .from(dataSchema.siteActors)
          .where(eq(dataSchema.siteActors.id, identity.actorId))
          .limit(1)
      )[0];
    if (actor?.status !== 'active') return context.json(guestSessionInvalidProblem(context), 403);
    const authorName =
      actor.kind === 'user' ? actor.displayName : (body.author?.displayName ?? actor.displayName);
    const authorUrl =
      actor.kind === 'user' ? actor.websiteUrl : (body.author?.websiteUrl ?? actor.websiteUrl);
    page = await resolveOrCreatePage(resolved.dataDb, resolved.site.id, body.page.key, {
      title: body.page.title,
      canonicalUrl: body.page.canonicalUrl,
    });
    const decision = await moderate(body.content.value, resolved.policy, context.env);
    const verdict =
      image && decision.status === 'published'
        ? { status: 'pending' as const, reason: 'image_review' }
        : decision;
    const visible = verdict.status === 'published';
    const now = new Date();
    const rendered = renderMarkdown(body.content.value);
    const commentId = uuidv7();
    const rootId = parent ? (parent.rootId ?? parent.id) : commentId;
    const contentKey = await writeCommentObject(context.env, identity.actorId, body.content.value);
    const imageKey = image
      ? await writeCommentObject(context.env, identity.actorId, image.bytes)
      : null;
    const cleanup = async () => {
      await context.env.CONTENT.delete(contentKey);
      if (imageKey) await context.env.CONTENT.delete(imageKey);
    };
    const commentRow: CommentDbRow = {
      id: commentId,
      siteId: resolved.site.id,
      pageId: page.id,
      parentId: parent?.id ?? null,
      rootId,
      replyToId: body.replyToId ?? null,
      depth: parent ? parent.depth + 1 : 0,
      actorId: identity.actorId,
      avatarKey: actor.avatarKey,
      authorName,
      authorUrl,
      sourceMarkdown: '',
      contentKey,
      imageKey,
      imageDescription: attachment?.description ?? body.image?.description ?? null,
      imageWidth: image?.width ?? null,
      imageHeight: image?.height ?? null,
      safeHtml: rendered.html,
      plainText: rendered.plainText,
      rendererVersion: MARKDOWN_RENDERER_VERSION,
      status: verdict.status,
      statusReason: verdict.reason,
      upVotes: 0,
      downVotes: 0,
      replyCount: 0,
      version: 1,
      createdAt: now,
      updatedAt: now,
      publishedAt: visible ? now : null,
      deletedAt: null,
    };

    const responseBody: CreateCommentResponse = {
      comment: toCommentPublic({
        ...commentRow,
        rootId,
        status: visible ? 'published' : 'pending',
      }),
      disposition: visible ? 'published' : 'pending',
      ...(newGuest ? { guestToken: newGuest.token } : {}),
    };
    const responseJson = await sealReplay(responseBody, context.env.CURSOR_SECRET, scope);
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
              lte(idempotencyRecords.expiresAt, new Date(nowMs)),
            ),
          ),
      );
    }
    if (newGuest) {
      statements.push(resolved.dataDb.insert(dataSchema.siteActors).values(newGuest.actorRow));
      statements.push(resolved.dataDb.insert(dataSchema.guestSessions).values(newGuest.sessionRow));
    }
    // Resolve the author again inside the transaction, after moderation and
    // object storage. A missing author aborts the batch via comments.actor_id
    // NOT NULL, including counters, outbox and the new identity's session.
    const liveAuthor = sql<string>`(select a.id from site_actors a join guest_sessions s on s.actor_id=a.id and s.site_id=a.site_id
      join pages p on p.site_id=a.site_id and p.id=${page.id} and p.status='active'
      where a.id=${identity.actorId} and a.site_id=${resolved.site.id} and a.status='active' and s.id=${identity.sessionId}
      and s.revoked_at is null and s.expires_at>${Date.now()} and not exists(select 1 from account_bans b where b.user_id=a.user_id)
      ${imageKey ? sql`and ${imageQuota}` : sql``}
      ${
        parent
          ? sql`and exists(select 1 from comments parent join comments root on root.id=coalesce(parent.root_id,parent.id)
        join comments target on target.id=${body.replyToId ?? parent.id} where parent.id=${parent.id} and parent.status='published'
        and root.status in ('published','deleted') and target.status='published')`
          : sql``
      })`;
    statements.push(
      resolved.dataDb.insert(comments).values({ ...commentRow, actorId: liveAuthor }),
    );
    if (visible && parent) {
      statements.push(
        resolved.dataDb
          .update(comments)
          .set({ replyCount: sql`${comments.replyCount} + 1`, updatedAt: now })
          .where(eq(comments.id, parent.id)),
      );
    }
    if (visible && parent?.rootId && parent.rootId !== parent.id)
      statements.push(
        resolved.dataDb
          .update(comments)
          .set({ replyCount: sql`${comments.replyCount}+1` })
          .where(eq(comments.id, parent.rootId)),
      );
    if (visible)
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
    if (actor.kind === 'user' && !(await stillAuthorized(context, resolved))) {
      await cleanup();
      return context.json(guestSessionInvalidProblem(context), 403);
    }
    try {
      await resolved.dataDb.batch(asBatch(statements));
    } catch (error) {
      // A concurrent request with the same key may have committed first.
      const [winner] = await lookup();
      if (winner?.resourceId !== commentId) await cleanup();
      const result = await replay(winner);
      if (result) return result;
      if (imageKey && !(await hasImageSpace())) return quotaProblem();
      const currentPage = await resolved.dataDb
        .select({ status: dataSchema.pages.status })
        .from(dataSchema.pages)
        .where(eq(dataSchema.pages.id, page.id))
        .get();
      if (currentPage?.status !== 'active')
        return context.json(
          createApiProblem(context, {
            status: 403,
            code: 'page_locked',
            title: 'Page locked',
            detail: 'Comments are locked for this page.',
          }),
          403,
        );
      if (
        parent &&
        ((await findComment(resolved, parent.id, true))?.status !== 'published' ||
          (body.replyToId &&
            (await findComment(resolved, body.replyToId, true))?.status !== 'published'))
      )
        return context.json(commentNotFoundProblem(context), 404);
      if (
        !newGuest &&
        !(await resolved.dataDb
          .get(sql`select a.id from site_actors a join guest_sessions s on s.actor_id=a.id
        where a.id=${identity.actorId} and a.status='active' and s.id=${identity.sessionId} and s.revoked_at is null and s.expires_at>${Date.now()}
        and not exists(select 1 from account_bans b where b.user_id=a.user_id)`))
      )
        return context.json(guestSessionInvalidProblem(context), 403);
      throw error;
    }

    context.header('Cache-Control', 'private, no-store');
    return context.json(responseBody, 201);
  });

  app.openapi(updateCommentRoute, async (context) => {
    const { siteKey, commentId } = context.req.valid('param');
    const body = context.req.valid('json');

    const resolved = await resolveSiteContext(context.env, siteKey, context.req.raw);
    if (!resolved) {
      return context.json(siteNotFoundProblem(context), 404);
    }
    const originProblem = await disallowedOriginProblem(context, resolved);
    if (originProblem) {
      return context.json(originProblem, 403);
    }

    const auth = requireGuest(context);
    if ('problem' in auth) {
      return context.json(auth.problem, 403);
    }
    const comment = await findComment(resolved, commentId);
    if (!comment || comment.deletedAt || comment.status === 'deleted') {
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

    const editLimit = await evaluateRateLimit(
      resolved.dataDb,
      `comment:edit:actor:${guestActorFingerprint(auth.identity.actorId, resolved.site.id)}`,
      resolved.policy.postsPerMinute,
      RATE_LIMITS.commentCreateActor.windowSeconds,
    );
    if (!editLimit.allowed) {
      context.header('Retry-After', String(editLimit.retryAfterSeconds));
      return context.json(
        createApiProblem(context, {
          status: 429,
          code: 'rate_limited',
          title: 'Rate limit exceeded',
          detail: 'Please wait before editing again.',
          retryAfter: editLimit.retryAfterSeconds,
        }),
        429,
      );
    }

    const now = new Date();
    const rendered = renderMarkdown(body.content.value);
    const verdict =
      (comment.statusReason === 'operator' || comment.imageKey) && comment.status !== 'published'
        ? { status: comment.status, reason: comment.statusReason }
        : await moderate(body.content.value, resolved.policy, context.env);
    const nextVersion = comment.version + 1;
    const contentKey = await writeCommentObject(context.env, comment.actorId, body.content.value);
    if (!(await stillAuthorized(context, resolved))) {
      await context.env.CONTENT.delete(contentKey);
      return context.json(guestSessionInvalidProblem(context), 403);
    }
    const [edited] = await resolved.dataDb.batch([
      resolved.dataDb
        .update(comments)
        .set({
          sourceMarkdown: '',
          contentKey,
          safeHtml: rendered.html,
          plainText: rendered.plainText,
          rendererVersion: MARKDOWN_RENDERER_VERSION,
          status: verdict.status,
          statusReason: verdict.reason,
          publishedAt: verdict.status === 'published' ? (comment.publishedAt ?? now) : null,
          version: nextVersion,
          updatedAt: now,
        })
        .where(
          and(
            eq(comments.id, comment.id),
            eq(comments.version, comment.version),
            isNull(comments.deletedAt),
            sql`exists(select 1 from site_actors a where a.id=${comment.actorId} and a.status='active' and not exists(select 1 from account_bans b where b.user_id=a.user_id))
          and exists(select 1 from pages p where p.id=${comment.pageId} and p.status='active')`,
          ),
        )
        .returning({ id: comments.id }),
      ...recountPage(resolved.dataDb, comment.pageId),
      resolved.dataDb.insert(dataSchema.outboxEvents).values(
        buildOutboxEventRow(
          resolved.site.id,
          context.get('requestId'),
          comment.status !== 'published' && verdict.status === 'published'
            ? 'comment.created.v1'
            : 'comment.edited.v1',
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

    if (!edited.length) {
      await context.env.CONTENT.delete(contentKey);
      return context.json(
        createApiProblem(context, {
          status: 409,
          code: 'version_conflict',
          title: 'Version conflict',
          detail: 'Reload the comment and retry.',
        }),
        409,
      );
    }
    if (comment.contentKey) await context.env.CONTENT.delete(comment.contentKey);
    const fresh = await findComment(resolved, comment.id);
    if (!fresh) {
      throw new Error('comment vanished after update');
    }
    context.header('Cache-Control', 'private, no-store');
    return context.json(
      {
        comment:
          fresh.status === 'published'
            ? projectComment(fresh)
            : toCommentPublic({ ...fresh, rootId: fresh.rootId ?? fresh.id, status: 'pending' }),
      },
      200,
    );
  });

  app.openapi(deleteCommentRoute, async (context) => {
    const { siteKey, commentId } = context.req.valid('param');

    const resolved = await resolveSiteContext(context.env, siteKey, context.req.raw);
    if (!resolved) {
      return context.json(siteNotFoundProblem(context), 404);
    }
    const originProblem = await disallowedOriginProblem(context, resolved);
    if (originProblem) {
      return context.json(originProblem, 403);
    }

    const auth = requireGuest(context);
    if ('problem' in auth) {
      return context.json(auth.problem, 403);
    }
    const comment = await findComment(resolved, commentId);
    if (!comment || comment.deletedAt || comment.status === 'deleted') {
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
    const hasDependents = sql`exists(select 1 from comments child where child.parent_id=${comment.id} or child.reply_to_id=${comment.id})`;
    const owned = and(
      eq(comments.id, comment.id),
      eq(comments.siteId, resolved.site.id),
      eq(comments.actorId, auth.identity.actorId),
      isNull(comments.deletedAt),
    );
    const statements: BatchStatement[] = [
      resolved.dataDb
        .update(comments)
        .set({
          status: sql`case when status='published' then 'deleted' else 'rejected' end`,
          sourceMarkdown: '',
          contentKey: null,
          imageKey: null,
          imageDescription: null,
          imageWidth: null,
          imageHeight: null,
          avatarKey: null,
          safeHtml: '',
          plainText: '',
          authorName: '',
          authorUrl: null,
          deletedAt: now,
          version: sql`${comments.version}+1`,
          updatedAt: now,
        })
        .where(and(owned, hasDependents)),
      resolved.dataDb.delete(comments).where(and(owned, sql`not ${hasDependents}`)),
    ];
    statements.push(
      ...recountPage(resolved.dataDb, comment.pageId),
      resolved.dataDb
        .delete(dataSchema.idempotencyRecords)
        .where(eq(dataSchema.idempotencyRecords.resourceId, comment.id)),
    );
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
    if (comment.imageKey) await context.env.CONTENT.delete(comment.imageKey);
    if (comment.contentKey) await context.env.CONTENT.delete(comment.contentKey);

    context.header('Cache-Control', 'private, no-store');
    return context.body(null, 204);
  });

  app.openapi(putVoteRoute, async (context) => {
    const { siteKey, commentId } = context.req.valid('param');
    const body = context.req.valid('json');

    const resolved = await resolveSiteContext(context.env, siteKey, context.req.raw);
    if (!resolved) {
      return context.json(siteNotFoundProblem(context), 404);
    }
    const originProblem = await disallowedOriginProblem(context, resolved);
    if (originProblem) {
      return context.json(originProblem, 403);
    }

    const auth = requireGuest(context);
    if ('problem' in auth) {
      return context.json(auth.problem, 403);
    }
    const comment = await findComment(resolved, commentId, true);
    if (comment?.status !== 'published') {
      return context.json(commentNotFoundProblem(context), 404);
    }

    const fingerprint = guestActorFingerprint(auth.identity.actorId, resolved.site.id);
    const voteLimit = await evaluateRateLimit(
      resolved.dataDb,
      `comment:vote:actor:${fingerprint}`,
      resolved.policy.votesPerMinute,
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
    const now = new Date();
    const [stored] = await resolved.dataDb.batch([
      resolved.dataDb
        .insert(votes)
        .select(
          sql`select ${uuidv7()},a.site_id,c.id,${fingerprint},${value},${now.getTime()},${now.getTime()}
          from site_actors a join guest_sessions s on s.actor_id=a.id and s.site_id=a.site_id
          join comments c on c.id=${commentId} and c.site_id=a.site_id
          join pages p on p.id=c.page_id and p.site_id=c.site_id and p.status='active'
          join comments root on root.id=coalesce(c.root_id,c.id) and root.site_id=c.site_id and root.page_id=c.page_id
          where a.id=${auth.identity.actorId} and a.site_id=${resolved.site.id} and a.status='active'
          and s.id=${auth.identity.sessionId} and s.revoked_at is null and s.expires_at>${now.getTime()}
          and c.status='published' and root.status in ('published','deleted')
          and not exists(select 1 from account_bans b where b.user_id=a.user_id)`,
        )
        .onConflictDoUpdate({
          target: [votes.siteId, votes.commentId, votes.actorFingerprint],
          set: { value, updatedAt: now },
        })
        .returning({ id: votes.id }),
      ...refreshVotes(resolved, comment),
    ]);
    if (!stored.length) {
      if (!(await stillAuthorized(context, resolved)))
        return context.json(guestSessionInvalidProblem(context), 403);
      return context.json(commentNotFoundProblem(context), 404);
    }

    const fresh = await findComment(resolved, comment.id, true);
    if (fresh?.status !== 'published') return context.json(commentNotFoundProblem(context), 404);
    context.header('Cache-Control', 'private, no-store');
    return context.json({ comment: projectComment(fresh, body.value) }, 200);
  });

  app.openapi(deleteVoteRoute, async (context) => {
    const { siteKey, commentId } = context.req.valid('param');

    const resolved = await resolveSiteContext(context.env, siteKey, context.req.raw);
    if (!resolved) {
      return context.json(siteNotFoundProblem(context), 404);
    }
    const originProblem = await disallowedOriginProblem(context, resolved);
    if (originProblem) {
      return context.json(originProblem, 403);
    }

    const auth = requireGuest(context);
    if ('problem' in auth) {
      return context.json(auth.problem, 403);
    }
    const comment = await findComment(resolved, commentId, true);
    if (comment?.status !== 'published') {
      return context.json(commentNotFoundProblem(context), 404);
    }

    const fingerprint = guestActorFingerprint(auth.identity.actorId, resolved.site.id);
    const votes = dataSchema.commentVotes;
    await resolved.dataDb.batch([
      resolved.dataDb
        .delete(votes)
        .where(
          and(
            eq(votes.siteId, resolved.site.id),
            eq(votes.commentId, comment.id),
            eq(votes.actorFingerprint, fingerprint),
          ),
        ),
      ...refreshVotes(resolved, comment),
    ]);
    const fresh = await findComment(resolved, comment.id, true);
    if (fresh?.status !== 'published') return context.json(commentNotFoundProblem(context), 404);
    context.header('Cache-Control', 'private, no-store');
    return context.json({ comment: projectComment(fresh, null) }, 200);
  });
}

function refreshVotes(resolved: SiteContext, comment: CommentDbRow) {
  return [
    resolved.dataDb
      .update(comments)
      .set({
        upVotes: sql`(select count(*) from comment_votes where comment_id=${comment.id} and value=1)`,
        downVotes: sql`(select count(*) from comment_votes where comment_id=${comment.id} and value=-1)`,
      })
      .where(eq(comments.id, comment.id)),
    resolved.dataDb
      .update(dataSchema.pages)
      .set({ contentVersion: sql`${dataSchema.pages.contentVersion}+1` })
      .where(eq(dataSchema.pages.id, comment.pageId)),
  ] as const;
}
