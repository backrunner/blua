import { describe, expect, it } from 'vitest';

import {
  commentPublicSchema,
  createCommentRequestSchema,
  healthResponseSchema,
  problemSchema,
  publicBootstrapResponseSchema,
  systemHealthProbeEventSchema,
} from '../src/index.js';

describe('public contracts', () => {
  it('accepts the minimal live health response', () => {
    const result = healthResponseSchema.safeParse({
      status: 'ok',
      service: 'api',
      version: '0.0.0',
      environment: 'test',
      requestId: 'req_1234567890abcdef',
      timestamp: '2026-08-01T00:00:00.000Z',
    });

    expect(result.success).toBe(true);
  });

  it('rejects problem payloads with unstable error codes', () => {
    const result = problemSchema.safeParse({
      type: 'https://docs.blua.dev/problems/internal-error',
      title: 'Internal error',
      status: 500,
      code: 'Internal-Error',
      detail: 'The request could not be completed.',
      instance: '/health/live',
      requestId: 'req_1234567890abcdef',
      fields: [],
    });

    expect(result.success).toBe(false);
  });

  it('rejects unknown queue event fields', () => {
    const result = systemHealthProbeEventSchema.safeParse({
      id: '16f26bd0-22c8-4d82-a513-50e7a9bb5d1d',
      type: 'system.health-probe.v1',
      version: 1,
      occurredAt: '2026-08-01T00:00:00.000Z',
      trace: { correlationId: 'corr_test' },
      data: {},
      recipient: 'must-not-cross-this-boundary@example.com',
    });

    expect(result.success).toBe(false);
  });

  it('accepts a private article origin and excludes credentials from public URLs', () => {
    const schema = createCommentRequestSchema.shape.page.shape.canonicalUrl;
    for (const url of ['http://127.0.0.1:8080/post', 'http://[::1]/post', 'https://intranet/post'])
      expect(schema.safeParse(url).success).toBe(true);
    expect(schema.safeParse('https://member:secret@site.example/post').success).toBe(false);
  });

  it('accepts a valid public bootstrap response', () => {
    const result = publicBootstrapResponseSchema.safeParse({
      site: {
        key: 'pk_example',
        name: 'Example Blog',
        locale: 'en-US',
        configVersion: 3,
        features: { guestCommenting: true, voting: true },
        challenge: { provider: 'turnstile', siteKey: '0x4AAAAAAA', mode: 'managed' },
      },
      page: {
        id: 'page_1',
        key: '/posts/hello',
        title: 'Hello',
        canonicalUrl: 'https://blog.example.com/posts/hello',
        status: 'active',
        commentCount: 2,
        rootCount: 1,
        lastCommentedAt: '2026-08-01T00:00:00.000Z',
      },
      threads: {
        roots: [
          {
            id: 'cmt_1',
            pageId: 'page_1',
            parentId: null,
            rootId: 'cmt_1',
            replyToId: null,
            depth: 0,
            author: { name: 'Ada', websiteUrl: 'https://ada.example.com', badge: 'author' },
            safeHtml: '<p>Nice post</p>',
            plainText: 'Nice post',
            status: 'published',
            upVotes: 3,
            downVotes: 0,
            replyCount: 1,
            createdAt: '2026-08-01T00:00:00.000Z',
            updatedAt: '2026-08-01T00:00:00.000Z',
            viewerVote: 'up',
            ownComment: false,
          },
        ],
        repliesByRoot: {
          cmt_1: [
            {
              id: 'cmt_2',
              pageId: 'page_1',
              parentId: 'cmt_1',
              rootId: 'cmt_1',
              replyToId: 'cmt_1',
              depth: 1,
              author: { name: 'Grace' },
              safeHtml: '<p>Thanks!</p>',
              plainText: 'Thanks!',
              status: 'published',
              upVotes: 0,
              downVotes: 0,
              replyCount: 0,
              createdAt: '2026-08-01T00:01:00.000Z',
              updatedAt: '2026-08-01T00:01:00.000Z',
            },
          ],
        },
        nextCursor: null,
        totalRoots: 1,
      },
      serverTime: '2026-08-01T00:02:00.000Z',
    });

    expect(result.success).toBe(true);
  });

  it('rejects public comments carrying unknown fields', () => {
    const result = commentPublicSchema.safeParse({
      id: 'cmt_1',
      pageId: 'page_1',
      parentId: null,
      rootId: 'cmt_1',
      replyToId: null,
      depth: 0,
      author: { name: 'Ada' },
      safeHtml: '<p>Hi</p>',
      plainText: 'Hi',
      status: 'published',
      upVotes: 0,
      downVotes: 0,
      replyCount: 0,
      createdAt: '2026-08-01T00:00:00.000Z',
      updatedAt: '2026-08-01T00:00:00.000Z',
      sourceMarkdown: 'must-not-leak',
    });

    expect(result.success).toBe(false);
  });

  it('accepts tombstoned comments with a stripped author and body', () => {
    const result = commentPublicSchema.safeParse({
      id: 'cmt_1',
      pageId: 'page_1',
      parentId: null,
      rootId: 'cmt_1',
      replyToId: null,
      depth: 0,
      author: { name: '' },
      safeHtml: '',
      plainText: '',
      status: 'deleted',
      upVotes: 0,
      downVotes: 0,
      replyCount: 2,
      createdAt: '2026-08-01T00:00:00.000Z',
      updatedAt: '2026-08-01T00:00:00.000Z',
    });

    expect(result.success).toBe(true);
  });

  it('rejects create-comment content above the markdown cap', () => {
    const result = createCommentRequestSchema.safeParse({
      page: { key: '/posts/hello' },
      content: { format: 'markdown', value: 'x'.repeat(10001) },
      client: { sdkVersion: '0.1.0' },
    });

    expect(result.success).toBe(false);
  });

  it('rejects non-http(s) website URLs in create-comment author', () => {
    const result = createCommentRequestSchema.safeParse({
      page: { key: '/posts/hello' },
      content: { format: 'markdown', value: 'hello' },
      author: { displayName: 'Ada', websiteUrl: 'javascript:alert(1)' },
      client: { sdkVersion: '0.1.0' },
    });

    expect(result.success).toBe(false);
  });

  it('accepts a create-comment request with a Turnstile challenge', () => {
    const result = createCommentRequestSchema.safeParse({
      page: { key: '/posts/hello' },
      content: { format: 'markdown', value: 'hello' },
      challenge: { provider: 'turnstile', token: 'tok_123', action: 'comment-create' },
      client: { sdkVersion: '0.1.0' },
    });

    expect(result.success).toBe(true);
  });

  it('rejects challenges with a mismatched action', () => {
    const result = createCommentRequestSchema.safeParse({
      page: { key: '/posts/hello' },
      content: { format: 'markdown', value: 'hello' },
      challenge: { provider: 'turnstile', token: 'tok_123', action: 'login' },
      client: { sdkVersion: '0.1.0' },
    });

    expect(result.success).toBe(false);
  });
});
