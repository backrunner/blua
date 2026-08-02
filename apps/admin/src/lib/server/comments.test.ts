import { describe, expect, it } from 'vitest';

import { readAdminComments } from './comments.js';

const demoComment = {
  id: 'cmt_1',
  pageId: 'page_1',
  parentId: null,
  rootId: 'cmt_1',
  replyToId: null,
  depth: 0,
  author: { name: 'Ada' },
  safeHtml: '<p>Hello there</p>',
  plainText: 'Hello there',
  status: 'published' as const,
  upVotes: 2,
  downVotes: 0,
  replyCount: 1,
  createdAt: '2026-08-01T00:00:00.000Z',
  updatedAt: '2026-08-01T00:00:00.000Z',
};

const demoPage = {
  id: 'page_1',
  key: '/demo',
  title: 'Blua demo',
  canonicalUrl: null,
  status: 'active' as const,
  commentCount: 1,
  rootCount: 1,
  lastCommentedAt: '2026-08-01T00:00:00.000Z',
};

const validList = {
  threads: { roots: [demoComment], repliesByRoot: {}, nextCursor: null, totalRoots: 1 },
  page: demoPage,
};

describe('admin comments projection', () => {
  it('maps a validated list response to a ready view', async () => {
    const view = await readAdminComments({
      fetch: () => Promise.resolve(Response.json(validList)),
    });

    expect(view.state).toBe('ready');
    expect(view.commentCount).toBe(1);
    expect(view.totalRoots).toBe(1);
    expect(view.comments).toHaveLength(1);
    expect(view.comments[0]).toMatchObject({
      id: 'cmt_1',
      authorName: 'Ada',
      excerpt: 'Hello there',
      status: 'published',
      upVotes: 2,
    });
  });

  it('treats problem responses as unavailable', async () => {
    const view = await readAdminComments({
      fetch: () =>
        Promise.resolve(
          Response.json(
            {
              type: 'https://docs.blua.dev/problems/site-not-found',
              title: 'Site not found',
              status: 404,
              code: 'site_not_found',
              detail: 'No site exists for the given site key.',
              instance: '/v1/sites/pk_demo/comments',
              requestId: 'req_0123456789abcdef',
              fields: [],
            },
            { status: 404 },
          ),
        ),
    });

    expect(view.state).toBe('unavailable');
    expect(view.comments).toEqual([]);
  });

  it('treats network failures as unavailable', async () => {
    const view = await readAdminComments({
      fetch: () => Promise.reject(new Error('connect failed')),
    });

    expect(view.state).toBe('unavailable');
    expect(view.comments).toEqual([]);
  });

  it('treats contract mismatches as unavailable', async () => {
    const view = await readAdminComments({
      fetch: () => Promise.resolve(Response.json({ threads: { roots: 'oops' } })),
    });

    expect(view.state).toBe('unavailable');
    expect(view.comments).toEqual([]);
  });

  it('fails closed when the service binding is absent', async () => {
    const view = await readAdminComments(undefined);

    expect(view.state).toBe('unavailable');
    expect(view.comments).toEqual([]);
  });
});
