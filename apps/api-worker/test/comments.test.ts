import {
  commentListResponseSchema,
  commentRepliesResponseSchema,
  commentResponseSchema,
  createCommentResponseSchema,
  problemSchema,
  publicBootstrapResponseSchema,
} from '@blua/contracts';
import { controlSchema, createControlDatabase, createDataDatabase, dataSchema } from '@blua/db';
import { createExecutionContext, env } from 'cloudflare:test';
import { exports as workerExports } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';

import { vi } from 'vitest';
import { processOutbox, type Mail } from '@blua/services';
import { createApiApp } from '../src/app.js';
import { orderCommentsForRestore } from '../src/archives.js';

const api = workerExports.default;

const ORIGIN = 'https://blog.example.com';
const PAGE_KEY = '/posts/hello';

function controlDb() {
  return createControlDatabase(env.CONTROL);
}

function dataDb() {
  return createDataDatabase(env.DATA_00);
}

let siteId = '';
let siteKey = '';

// Turnstile stays disabled unless a test opts in explicitly.
const mutableEnv = env as unknown as { TURNSTILE_SITE_KEY: string; TURNSTILE_SECRET: string };

beforeEach(async () => {
  mutableEnv.TURNSTILE_SITE_KEY = '';
  mutableEnv.TURNSTILE_SECRET = '';
  siteId = crypto.randomUUID();
  siteKey = `pk_test_${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date();
  await controlDb().insert(controlSchema.sites).values({
    id: siteId,
    siteKey,
    name: 'Test Blog',
    status: 'active',
    createdAt: now,
    updatedAt: now,
  });
  await controlDb().insert(controlSchema.siteOrigins).values({
    id: crypto.randomUUID(),
    siteId,
    origin: ORIGIN,
    status: 'active',
    createdAt: now,
  });
  await controlDb().insert(controlSchema.shardAssignments).values({
    siteId,
    shardKey: '00',
    version: 1,
    updatedAt: now,
  });
});

interface CreateCommentOptions {
  readonly idempotencyKey?: string | undefined;
  readonly origin?: string | undefined;
  readonly guestToken?: string | undefined;
  readonly body?: Record<string, unknown> | undefined;
}

async function createComment(options: CreateCommentOptions = {}) {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  headers.set('Idempotency-Key', options.idempotencyKey ?? crypto.randomUUID());
  headers.set('Origin', options.origin ?? ORIGIN);
  if (options.guestToken) {
    headers.set('Blua-Guest-Token', options.guestToken);
  }
  return api.fetch(`https://api.blua.test/v1/sites/${siteKey}/comments`, {
    method: 'POST',
    headers,
    body: JSON.stringify(
      options.body ?? {
        page: { key: PAGE_KEY, title: 'Hello' },
        content: { format: 'markdown', value: 'First **comment**' },
        author: { displayName: 'Ada' },
        client: { sdkVersion: '0.1.0' },
      },
    ),
  });
}

async function bootstrap(pageKey: string = PAGE_KEY, init?: RequestInit) {
  return api.fetch(
    `https://api.blua.test/v1/sites/${siteKey}/bootstrap?pageKey=${encodeURIComponent(pageKey)}`,
    init,
  );
}

describe('comment vertical slice', () => {
  it('returns site_not_found for unknown sites', async () => {
    const response = await api.fetch(
      'https://api.blua.test/v1/sites/pk_missing/bootstrap?pageKey=%2Fposts%2Fx',
    );
    const body = problemSchema.parse(await response.json());

    expect(response.status).toBe(404);
    expect(body.code).toBe('site_not_found');
  });

  it('truncates long problem instance paths so 404 responses stay valid RFC 9457 JSON', async () => {
    const response = await api.fetch(
      `https://api.blua.test/v1/sites/pk_missing/${'a'.repeat(560)}`,
    );
    const body = problemSchema.parse(await response.json());

    expect(response.status).toBe(404);
    expect(body.code).toBe('route_not_found');
    expect(body.instance?.length).toBe(500);
  });

  it('returns a stable empty page without allocating storage on read', async () => {
    const first = publicBootstrapResponseSchema.parse(await (await bootstrap()).json());
    const second = publicBootstrapResponseSchema.parse(await (await bootstrap()).json());

    expect(first.page.key).toBe(PAGE_KEY);
    expect(first.page.title).toBeNull();
    expect(first.threads.roots).toEqual([]);
    expect(first.site.configVersion).toBeGreaterThan(0);
    expect(first.site).toMatchObject({
      key: siteKey,
      features: { guestCommenting: true, voting: true },
    });
    expect(second.page.id).toBe(first.page.id);
    expect(
      await dataDb().select().from(dataSchema.pages).where(eq(dataSchema.pages.id, first.page.id)),
    ).toHaveLength(0);
  });

  it('creates, lists, and replies to comments end to end', async () => {
    const created = createCommentResponseSchema.parse(await (await createComment()).json());
    expect(created.disposition).toBe('published');
    expect(created.guestToken).toBeDefined();
    expect(created.comment.safeHtml).toBe('<p>First <strong>comment</strong></p>');

    const bootstrapped = publicBootstrapResponseSchema.parse(await (await bootstrap()).json());
    expect(bootstrapped.threads.totalRoots).toBe(1);
    expect(bootstrapped.threads.roots[0]?.id).toBe(created.comment.id);

    const replyResponse = await createComment({
      guestToken: created.guestToken,
      body: {
        page: { key: PAGE_KEY },
        parentId: created.comment.id,
        replyToId: created.comment.id,
        content: { format: 'markdown', value: 'A reply' },
        client: { sdkVersion: '0.1.0' },
      },
    });
    expect(replyResponse.status).toBe(201);
    const reply = createCommentResponseSchema.parse(await replyResponse.json());
    expect(reply.comment.depth).toBe(1);
    expect(reply.comment.rootId).toBe(created.comment.id);
    expect(reply.comment.parentId).toBe(created.comment.id);
    // Same guest token reuses the actor and issues no new token.
    expect(reply.guestToken).toBeUndefined();

    const afterReply = publicBootstrapResponseSchema.parse(await (await bootstrap()).json());
    expect(afterReply.threads.roots[0]?.replyCount).toBe(1);
    expect(afterReply.threads.repliesByRoot[created.comment.id]?.[0]?.id).toBe(reply.comment.id);
    expect(afterReply.page.commentCount).toBe(2);
  });

  it('replays idempotent creates and conflicts on different bodies', async () => {
    const key = crypto.randomUUID();
    const first = createCommentResponseSchema.parse(
      await (await createComment({ idempotencyKey: key })).json(),
    );

    const replayResponse = await createComment({ idempotencyKey: key });
    expect(replayResponse.status).toBe(201);
    expect(replayResponse.headers.get('Idempotency-Replayed')).toBe('true');
    const replayed = createCommentResponseSchema.parse(await replayResponse.json());
    expect(replayed.comment.id).toBe(first.comment.id);

    const commentRows = await dataDb()
      .select()
      .from(dataSchema.comments)
      .where(eq(dataSchema.comments.siteId, siteId));
    expect(commentRows).toHaveLength(1);

    const conflictResponse = await createComment({
      idempotencyKey: key,
      body: {
        page: { key: PAGE_KEY },
        content: { format: 'markdown', value: 'Different body' },
        client: { sdkVersion: '0.1.0' },
      },
    });
    const conflict = problemSchema.parse(await conflictResponse.json());
    expect(conflictResponse.status).toBe(409);
    expect(conflict.code).toBe('idempotency_conflict');
  });

  it('requires a UUID Idempotency-Key header', async () => {
    const response = await api.fetch(`https://api.blua.test/v1/sites/${siteKey}/comments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: ORIGIN,
        'Idempotency-Key': 'not-a-uuid',
      },
      body: JSON.stringify({
        page: { key: PAGE_KEY },
        content: { format: 'markdown', value: 'Hi' },
        client: { sdkVersion: '0.1.0' },
      }),
    });
    const body = problemSchema.parse(await response.json());

    expect(response.status).toBe(400);
    expect(body.code).toBe('validation_failed');
    expect(body.fields[0]?.path).toEqual(['Idempotency-Key']);
  });

  it('rejects mutations from unknown origins', async () => {
    const response = await createComment({ origin: 'https://evil.example.com' });
    const body = problemSchema.parse(await response.json());

    expect(response.status).toBe(403);
    expect(body.code).toBe('origin_not_allowed');
  });

  it('silently drops honeypot submissions', async () => {
    const response = await createComment({
      body: {
        page: { key: PAGE_KEY },
        content: { format: 'markdown', value: 'spammy' },
        client: { sdkVersion: '0.1.0', honeypot: 'filled-by-bot' },
      },
    });
    expect(response.status).toBe(201);

    const bootstrapped = publicBootstrapResponseSchema.parse(await (await bootstrap()).json());
    expect(bootstrapped.threads.roots).toEqual([]);
    const commentRows = await dataDb()
      .select()
      .from(dataSchema.comments)
      .where(eq(dataSchema.comments.siteId, siteId));
    expect(commentRows).toHaveLength(0);
  });

  it('edits own comments with optimistic concurrency', async () => {
    const created = createCommentResponseSchema.parse(await (await createComment()).json());
    const token = created.guestToken;
    expect(token).toBeDefined();

    const edit = async (version: number) =>
      api.fetch(`https://api.blua.test/v1/sites/${siteKey}/comments/${created.comment.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Origin: ORIGIN,
          'Blua-Guest-Token': token ?? '',
        },
        body: JSON.stringify({
          content: { format: 'markdown', value: 'Edited _body_' },
          version,
        }),
      });

    const staleResponse = await edit(99);
    expect(staleResponse.status).toBe(409);
    expect(problemSchema.parse(await staleResponse.json()).code).toBe('version_conflict');

    const okResponse = await edit(1);
    expect(okResponse.status).toBe(200);
    const updated = commentResponseSchema.parse(await okResponse.json());
    expect(updated.comment.safeHtml).toBe('<p>Edited <em>body</em></p>');
    const [storedAfterEdit] = await dataDb()
      .select()
      .from(dataSchema.comments)
      .where(eq(dataSchema.comments.id, created.comment.id));
    expect(storedAfterEdit?.publishedAt?.toISOString()).toBe(created.comment.createdAt);

    const anonymousResponse = await api.fetch(
      `https://api.blua.test/v1/sites/${siteKey}/comments/${created.comment.id}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
        body: JSON.stringify({ content: { format: 'markdown', value: 'x' }, version: 2 }),
      },
    );
    expect(anonymousResponse.status).toBe(403);
    expect(problemSchema.parse(await anonymousResponse.json()).code).toBe('guest_session_invalid');
  });

  it('tombstones comments with replies and hard-deletes others', async () => {
    const created = createCommentResponseSchema.parse(await (await createComment()).json());
    const token = created.guestToken ?? '';
    const reply = createCommentResponseSchema.parse(
      await (
        await createComment({
          guestToken: token,
          body: {
            page: { key: PAGE_KEY },
            parentId: created.comment.id,
            content: { format: 'markdown', value: 'reply' },
            client: { sdkVersion: '0.1.0' },
          },
        })
      ).json(),
    );

    const deleteRoot = await api.fetch(
      `https://api.blua.test/v1/sites/${siteKey}/comments/${created.comment.id}`,
      { method: 'DELETE', headers: { Origin: ORIGIN, 'Blua-Guest-Token': token } },
    );
    expect(deleteRoot.status).toBe(204);

    const bootstrapped = publicBootstrapResponseSchema.parse(await (await bootstrap()).json());
    const tombstone = bootstrapped.threads.roots[0];
    expect(tombstone?.status).toBe('deleted');
    expect(tombstone?.safeHtml).toBe('');
    expect(tombstone?.author).toEqual({ name: '' });
    // The reply tree stays intact.
    expect(bootstrapped.threads.repliesByRoot[created.comment.id]?.[0]?.id).toBe(reply.comment.id);

    const deleteReply = await api.fetch(
      `https://api.blua.test/v1/sites/${siteKey}/comments/${reply.comment.id}`,
      { method: 'DELETE', headers: { Origin: ORIGIN, 'Blua-Guest-Token': token } },
    );
    expect(deleteReply.status).toBe(204);
    const [deletedReply] = await dataDb()
      .select()
      .from(dataSchema.comments)
      .where(eq(dataSchema.comments.id, reply.comment.id));
    expect(deletedReply).toBeUndefined();
  });

  it('sets, switches, and removes votes idempotently', async () => {
    const created = createCommentResponseSchema.parse(await (await createComment()).json());
    const token = created.guestToken ?? '';
    const voteUrl = `https://api.blua.test/v1/sites/${siteKey}/comments/${created.comment.id}/vote`;

    const vote = async (method: string, value?: string) =>
      api.fetch(voteUrl, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Origin: ORIGIN,
          'Blua-Guest-Token': token,
        },
        ...(value ? { body: JSON.stringify({ value }) } : {}),
      });

    const anonymous = await api.fetch(voteUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
      body: JSON.stringify({ value: 'up' }),
    });
    expect(anonymous.status).toBe(403);

    const up = commentResponseSchema.parse(await (await vote('PUT', 'up')).json());
    expect(up.comment.upVotes).toBe(1);
    expect(up.comment.viewerVote).toBe('up');

    const repeat = commentResponseSchema.parse(await (await vote('PUT', 'up')).json());
    expect(repeat.comment.upVotes).toBe(1);

    const switched = commentResponseSchema.parse(await (await vote('PUT', 'down')).json());
    expect(switched.comment.upVotes).toBe(0);
    expect(switched.comment.downVotes).toBe(1);
    expect(switched.comment.viewerVote).toBe('down');

    const removed = commentResponseSchema.parse(await (await vote('DELETE')).json());
    expect(removed.comment.upVotes).toBe(0);
    expect(removed.comment.downVotes).toBe(0);
    expect(removed.comment.viewerVote).toBeNull();
  });

  it('paginates root threads with a signed cursor', async () => {
    for (let index = 0; index < 25; index += 1) {
      const response = await createComment({
        body: {
          page: { key: PAGE_KEY },
          content: { format: 'markdown', value: `root ${index}` },
          client: { sdkVersion: '0.1.0' },
        },
      });
      expect(response.status).toBe(201);
    }

    const compactUrl = `https://api.blua.test/v1/sites/${siteKey}/bootstrap?pageKey=${encodeURIComponent(PAGE_KEY)}&view=compact`;
    const full = await bootstrap();
    const compact = await api.fetch(compactUrl, {
      headers: { 'If-None-Match': full.headers.get('ETag') ?? '' },
    });
    expect(compact.status).toBe(200);
    expect(compact.headers.get('ETag')).not.toBe(full.headers.get('ETag'));
    const first = publicBootstrapResponseSchema.parse(await compact.json()).threads;
    expect(first.roots).toHaveLength(8);
    const more = commentListResponseSchema.parse(
      await (
        await api.fetch(
          `https://api.blua.test/v1/sites/${siteKey}/comments?pageKey=${encodeURIComponent(PAGE_KEY)}&cursor=${encodeURIComponent(first.nextCursor ?? '')}`,
        )
      ).json(),
    ).threads;
    expect(more.roots).toHaveLength(17);
    expect(new Set([...first.roots, ...more.roots].map((root) => root.id)).size).toBe(25);
    const page1 = commentListResponseSchema.parse(
      await (
        await api.fetch(
          `https://api.blua.test/v1/sites/${siteKey}/comments?pageKey=${encodeURIComponent(PAGE_KEY)}`,
        )
      ).json(),
    );
    expect(page1.threads.roots).toHaveLength(20);
    expect(page1.threads.totalRoots).toBe(25);
    expect(page1.threads.nextCursor).not.toBeNull();

    const page2 = commentListResponseSchema.parse(
      await (
        await api.fetch(
          `https://api.blua.test/v1/sites/${siteKey}/comments?pageKey=${encodeURIComponent(PAGE_KEY)}&cursor=${encodeURIComponent(page1.threads.nextCursor ?? '')}`,
        )
      ).json(),
    );
    expect(page2.threads.roots).toHaveLength(5);
    expect(page2.threads.nextCursor).toBeNull();
    const page1Ids = new Set(page1.threads.roots.map((root) => root.id));
    expect(page2.threads.roots.every((root) => !page1Ids.has(root.id))).toBe(true);

    const tampered = `${(page1.threads.nextCursor ?? 'x').slice(0, -2)}xx`;
    const tamperedResponse = await api.fetch(
      `https://api.blua.test/v1/sites/${siteKey}/comments?pageKey=${encodeURIComponent(PAGE_KEY)}&cursor=${encodeURIComponent(tampered)}`,
    );
    expect(tamperedResponse.status).toBe(400);
    expect(problemSchema.parse(await tamperedResponse.json()).code).toBe('cursor_invalid');
  });

  it('paginates replies oldest-first', async () => {
    const created = createCommentResponseSchema.parse(await (await createComment()).json());
    const token = created.guestToken ?? '';
    for (let index = 0; index < 3; index += 1) {
      await createComment({
        guestToken: token,
        body: {
          page: { key: PAGE_KEY },
          parentId: created.comment.id,
          content: { format: 'markdown', value: `reply ${index}` },
          client: { sdkVersion: '0.1.0' },
        },
      });
    }

    const response = await api.fetch(
      `https://api.blua.test/v1/sites/${siteKey}/comments/${created.comment.id}/replies`,
    );
    const body = commentRepliesResponseSchema.parse(await response.json());

    expect(response.status).toBe(200);
    expect(body.replies).toHaveLength(3);
    expect(body.replies[0]?.plainText).toBe('reply 0');
    expect(body.nextCursor).toBeNull();

    for (let index = 0; index < 21; index += 1) {
      await createComment({
        body: {
          page: { key: PAGE_KEY },
          content: { format: 'markdown', value: `extra root ${index}` },
          client: { sdkVersion: '0.1.0' },
        },
      });
    }
    const rootPage = commentListResponseSchema.parse(
      await (
        await api.fetch(
          `https://api.blua.test/v1/sites/${siteKey}/comments?pageKey=${encodeURIComponent(PAGE_KEY)}&sort=newest`,
        )
      ).json(),
    );
    const wrongSortResponse = await api.fetch(
      `https://api.blua.test/v1/sites/${siteKey}/comments/${created.comment.id}/replies?cursor=${encodeURIComponent(rootPage.threads.nextCursor ?? '')}`,
    );
    expect(wrongSortResponse.status).toBe(400);
    expect(problemSchema.parse(await wrongSortResponse.json()).code).toBe('cursor_invalid');
  });

  it('writes comment.created.v1 outbox events in the create batch', async () => {
    const created = createCommentResponseSchema.parse(await (await createComment()).json());

    const events = await dataDb()
      .select()
      .from(dataSchema.outboxEvents)
      .where(eq(dataSchema.outboxEvents.aggregateId, created.comment.id));
    expect(events).toHaveLength(1);
    expect(events[0]?.eventType).toBe('comment.created.v1');
    expect(events[0]?.status).toBe('pending');
    const payload = JSON.parse(events[0]?.payloadJson ?? '{}') as {
      type?: string;
      version?: number;
      siteId?: string;
      data?: Record<string, unknown>;
    };
    expect(payload).toMatchObject({
      type: 'comment.created.v1',
      version: 1,
      siteId,
      data: { commentId: created.comment.id, pageId: created.comment.pageId },
    });
    expect(JSON.stringify(payload.data)).not.toContain('First');
  });

  it('serves CORS headers for active origins only', async () => {
    const allowed = await bootstrap(PAGE_KEY, { headers: { Origin: ORIGIN } });
    expect(allowed.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect(allowed.headers.get('Vary')).toBe('Origin');

    const disallowed = await bootstrap(PAGE_KEY, {
      headers: { Origin: 'https://evil.example.com' },
    });
    expect(disallowed.headers.get('Access-Control-Allow-Origin')).toBeNull();

    const preflight = await api.fetch(`https://api.blua.test/v1/sites/${siteKey}/comments`, {
      method: 'OPTIONS',
      headers: {
        Origin: ORIGIN,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type, idempotency-key',
      },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect(preflight.headers.get('Access-Control-Allow-Headers')).toContain('Idempotency-Key');
  });

  it('returns 304 when the bootstrap ETag matches', async () => {
    const first = await bootstrap();
    const etag = first.headers.get('ETag');
    expect(etag).not.toBeNull();
    expect(first.headers.get('Cache-Control')).toContain('must-revalidate');

    const second = await bootstrap(PAGE_KEY, {
      headers: { 'If-None-Match': etag ?? '' },
    });
    expect(second.status).toBe(304);

    await createComment();
    const third = await bootstrap(PAGE_KEY, {
      headers: { 'If-None-Match': etag ?? '' },
    });
    expect(third.status).toBe(200);
  });

  describe('turnstile challenge', () => {
    function postWithApp(
      app: ReturnType<typeof createApiApp>,
      body: Record<string, unknown>,
    ): Promise<Response> {
      return Promise.resolve(
        app.fetch(
          new Request(`https://api.blua.test/v1/sites/${siteKey}/comments`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Origin: ORIGIN,
              'Idempotency-Key': crypto.randomUUID(),
            },
            body: JSON.stringify(body),
          }),
          env,
          createExecutionContext(),
        ),
      );
    }

    const baseBody = {
      page: { key: PAGE_KEY },
      content: { format: 'markdown', value: 'Hello with challenge' },
      client: { sdkVersion: '0.1.0' },
    };

    it('requires a challenge token when Turnstile is configured', async () => {
      mutableEnv.TURNSTILE_SECRET = 'test-secret';
      const app = createApiApp({ turnstileVerifier: () => Promise.resolve(true) });

      const response = await postWithApp(app, baseBody);
      const body = problemSchema.parse(await response.json());

      expect(response.status).toBe(403);
      expect(body.code).toBe('challenge_required');
    });

    it('verifies the token server-side and posts on success', async () => {
      mutableEnv.TURNSTILE_SECRET = 'test-secret';
      const seen: { secret?: string; token?: string; remoteIp?: string | null } = {};
      const app = createApiApp({
        turnstileVerifier: (input) => {
          seen.secret = input.secret;
          seen.token = input.token;
          seen.remoteIp = input.remoteIp;
          return Promise.resolve(true);
        },
      });

      const response = await postWithApp(app, {
        ...baseBody,
        challenge: { provider: 'turnstile', token: 'tok_abc', action: 'comment-create' },
      });

      expect(response.status).toBe(201);
      expect(seen).toEqual({ secret: 'test-secret', token: 'tok_abc', remoteIp: null });
    });

    it('fails closed when verification fails or errors', async () => {
      mutableEnv.TURNSTILE_SECRET = 'test-secret';
      const challengedBody = {
        ...baseBody,
        challenge: { provider: 'turnstile', token: 'tok_bad', action: 'comment-create' },
      };

      const rejected = createApiApp({ turnstileVerifier: () => Promise.resolve(false) });
      const rejectedResponse = await postWithApp(rejected, challengedBody);
      expect(rejectedResponse.status).toBe(403);
      expect(problemSchema.parse(await rejectedResponse.json()).code).toBe('challenge_failed');

      const throwing = createApiApp({
        turnstileVerifier: () => Promise.reject(new Error('siteverify unreachable')),
      });
      const throwingResponse = await postWithApp(throwing, challengedBody);
      expect(throwingResponse.status).toBe(403);
      expect(problemSchema.parse(await throwingResponse.json()).code).toBe('challenge_failed');

      const commentRows = await dataDb()
        .select()
        .from(dataSchema.comments)
        .where(eq(dataSchema.comments.siteId, siteId));
      expect(commentRows).toHaveLength(0);
    });

    it('exposes the challenge configuration in the bootstrap response', async () => {
      mutableEnv.TURNSTILE_SITE_KEY = '1x00000000000000000000AA';
      mutableEnv.TURNSTILE_SECRET = 'test-secret';

      const response = await api.fetch(
        `https://api.blua.test/v1/sites/${siteKey}/bootstrap?pageKey=${encodeURIComponent(PAGE_KEY)}`,
      );
      const body = publicBootstrapResponseSchema.parse(await response.json());

      expect(body.site.challenge).toEqual({
        provider: 'turnstile',
        siteKey: '1x00000000000000000000AA',
        mode: 'managed',
      });
    });
  });

  describe('rate limiting', () => {
    it('limits comment creates per guest actor', async () => {
      const first = createCommentResponseSchema.parse(await (await createComment()).json());
      const token = first.guestToken ?? '';

      for (let index = 0; index < 9; index += 1) {
        const response = await createComment({
          guestToken: token,
          body: {
            page: { key: PAGE_KEY },
            content: { format: 'markdown', value: `burst ${index}` },
            client: { sdkVersion: '0.1.0' },
          },
        });
        expect(response.status).toBe(201);
      }

      const limitedResponse = await createComment({
        guestToken: token,
        body: {
          page: { key: PAGE_KEY },
          content: { format: 'markdown', value: 'burst over' },
          client: { sdkVersion: '0.1.0' },
        },
      });
      const body = problemSchema.parse(await limitedResponse.json());

      expect(limitedResponse.status).toBe(429);
      expect(body.code).toBe('rate_limited');
      expect(body.retryAfter).toBeGreaterThan(0);
      expect(Number(limitedResponse.headers.get('Retry-After'))).toBe(body.retryAfter);
    });

    it('limits votes per guest actor', async () => {
      const created = createCommentResponseSchema.parse(await (await createComment()).json());
      const token = created.guestToken ?? '';
      const voteUrl = `https://api.blua.test/v1/sites/${siteKey}/comments/${created.comment.id}/vote`;

      for (let index = 0; index < 30; index += 1) {
        const response = await api.fetch(voteUrl, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Origin: ORIGIN,
            'Blua-Guest-Token': token,
          },
          body: JSON.stringify({ value: 'up' }),
        });
        expect(response.status).toBe(200);
      }

      const limitedResponse = await api.fetch(voteUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Origin: ORIGIN,
          'Blua-Guest-Token': token,
        },
        body: JSON.stringify({ value: 'up' }),
      });
      const body = problemSchema.parse(await limitedResponse.json());

      expect(limitedResponse.status).toBe(429);
      expect(body.code).toBe('rate_limited');
      expect(limitedResponse.headers.get('Retry-After')).not.toBeNull();
    });
  });
});

describe('tenant privacy and delivery', () => {
  it('replays parallel creation once and keeps the returned capability out of SQL', async () => {
    const idempotencyKey = crypto.randomUUID();
    const responses = await Promise.all([
      createComment({ idempotencyKey }),
      createComment({ idempotencyKey }),
    ]);
    const result = await Promise.all(
      responses.map(async (response) => {
        expect(response.status).toBe(201);
        return createCommentResponseSchema.parse(await response.json());
      }),
    );
    expect(result[0]).toEqual(result[1]);
    const cached = await env.DATA_00.prepare(
      'select response_json from idempotency_records where key=?',
    )
      .bind(idempotencyKey)
      .first<{ response_json: string }>();
    expect(cached?.response_json.startsWith('v1.')).toBe(true);
    expect(cached?.response_json).not.toContain(result[0]?.guestToken);
  });
  it('sends each opted-in reply through the structured Worker mail binding and records its receipt', async () => {
    const root = createCommentResponseSchema.parse(await (await createComment()).json()).comment;
    const actor = await env.DATA_00.prepare('select actor_id from comments where id=?')
      .bind(root.id)
      .first<{ actor_id: string }>();
    if (!actor) throw new Error('Missing fixture actor');
    const user = crypto.randomUUID(),
      now = Date.now();
    await env.CONTROL.prepare(
      'insert into auth_users(id,name,email,email_verified,created_at,updated_at) values(?,?,?,1,?,?)',
    )
      .bind(user, 'Reader', user + '@example.test', now, now)
      .run();
    await env.DATA_00.prepare('update site_actors set user_id=?,notify=1 where id=?')
      .bind(user, actor.actor_id)
      .run();
    const reply = createCommentResponseSchema.parse(
      await (
        await createComment({
          body: {
            page: { key: PAGE_KEY },
            parentId: root.id,
            content: { format: 'markdown', value: 'A reply' },
            author: { displayName: 'Responder' },
            client: { sdkVersion: 'test' },
          },
        })
      ).json(),
    ).comment;
    const messages: Mail[] = [];
    const bindings = {
      CONTROL: env.CONTROL,
      DATA_00: env.DATA_00,
      MAIL_PROVIDER: 'cloudflare',
      MAIL_FROM: 'sender@example.test',
      NOTIFICATION_ROUTES: '',
      EMAIL: {
        send: (message: Mail) => {
          messages.push(message);
          return Promise.resolve({ id: 'fixture' });
        },
      },
    };
    // Other tests in this Worker may have left older outbox rows.
    await env.DATA_00.prepare('update outbox_events set available_at=0 where aggregate_id=?')
      .bind(reply.id)
      .run();
    await processOutbox(bindings);
    expect(messages).toHaveLength(1);
    expect(messages[0]?.to).toBe(user + '@example.test');
    expect(messages[0]?.text).toContain('Responder');
    await env.DATA_00.prepare(
      "update outbox_events set status='pending',available_at=0 where aggregate_id=?",
    )
      .bind(reply.id)
      .run();
    await processOutbox(bindings);
    expect(messages).toHaveLength(1);
    // One failing transport leaves successful channels acknowledged.
    const calls: string[] = [];
    const outgoing = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      calls.push(url);
      if (url.endsWith('/users/@me/channels'))
        return Promise.resolve(Response.json({ id: '56789' }));
      return Promise.resolve(Response.json(url.endsWith('/push') ? { code: 200 } : { ok: true }));
    });
    try {
      await env.DATA_00.prepare('delete from deliveries where event_id=?').bind(reply.id).run();
      const requeue = () =>
        env.DATA_00.prepare(
          "update outbox_events set status='pending',available_at=0 where aggregate_id=?",
        )
          .bind(reply.id)
          .run();
      const transports = {
        ...bindings,
        MAIL_PROVIDER: 'resend',
        DISCORD_BOT_TOKEN: 'fixture',
        TELEGRAM_BOT_TOKEN: 'fixture',
        BARK_ORIGIN: 'https://bark.example',
        NOTIFICATION_ROUTES: JSON.stringify({
          [user]: { discord: '12345', telegram: '12345', bark: 'device' },
        }),
      };
      await requeue();
      await processOutbox(transports);
      expect(calls).toHaveLength(4);
      await requeue();
      await processOutbox({ ...transports, RESEND_API_KEY: 'fixture' });
      expect(calls).toHaveLength(5);
      expect(calls).toContain('https://api.resend.com/emails');
      await env.DATA_00.prepare("delete from deliveries where event_id=? and channel='email'")
        .bind(reply.id)
        .run();
      await requeue();
      await processOutbox({ ...transports, MAIL_PROVIDER: 'smtp' }, (m) => {
        messages.push(m);
        return Promise.resolve();
      });
      expect(messages).toHaveLength(2);
    } finally {
      outgoing.mockRestore();
    }
  });

  it('topologically orders comment rows across root_id, parent_id, and reply_to_id for restore', () => {
    const ordered = orderCommentsForRestore([
      {
        id: 'c-sibling-first',
        depth: 1,
        root_id: 'c-root',
        parent_id: 'c-root',
        reply_to_id: 'c-sibling-later',
      },
      {
        id: 'c-cross-depth',
        depth: 1,
        root_id: 'c-root',
        parent_id: 'c-root',
        reply_to_id: 'c-deep',
      },
      { id: 'c-root', depth: 0, root_id: 'c-root', parent_id: null, reply_to_id: null },
      {
        id: 'c-deep',
        depth: 2,
        root_id: 'c-root',
        parent_id: 'c-sibling-later',
        reply_to_id: 'c-sibling-later',
      },
      {
        id: 'c-sibling-later',
        depth: 1,
        root_id: 'c-root',
        parent_id: 'c-root',
        reply_to_id: 'c-root',
      },
    ]);
    const indexOf = (id: string) => ordered.findIndex((row) => row.id === id);
    expect(indexOf('c-root')).toBeLessThan(indexOf('c-sibling-later'));
    expect(indexOf('c-sibling-later')).toBeLessThan(indexOf('c-sibling-first'));
    expect(indexOf('c-sibling-later')).toBeLessThan(indexOf('c-deep'));
    expect(indexOf('c-deep')).toBeLessThan(indexOf('c-cross-depth'));
  });
});
