import { describe, expect, it } from 'vitest';

import { assembleThreadPage, toCommentPublic, type CommentRow } from '../src/index.js';

function makeRow(overrides: Partial<CommentRow> = {}): CommentRow {
  return {
    id: 'cmt_1',
    pageId: 'page_1',
    parentId: null,
    rootId: 'cmt_1',
    replyToId: null,
    depth: 0,
    authorName: 'Ada',
    authorUrl: 'https://ada.example.com',
    safeHtml: '<p>Hello</p>',
    plainText: 'Hello',
    status: 'published',
    upVotes: 2,
    downVotes: 1,
    replyCount: 0,
    createdAt: new Date('2026-08-01T00:00:00.000Z'),
    updatedAt: new Date('2026-08-01T00:00:00.000Z'),
    ...overrides,
  };
}

describe('toCommentPublic', () => {
  it('projects a published row to the public DTO shape', () => {
    const view = toCommentPublic(makeRow(), { viewerVote: 'up', ownComment: true });

    expect(view).toEqual({
      id: 'cmt_1',
      pageId: 'page_1',
      parentId: null,
      rootId: 'cmt_1',
      replyToId: null,
      depth: 0,
      author: { name: 'Ada', websiteUrl: 'https://ada.example.com' },
      safeHtml: '<p>Hello</p>',
      plainText: 'Hello',
      status: 'published',
      upVotes: 2,
      downVotes: 1,
      replyCount: 0,
      createdAt: '2026-08-01T00:00:00.000Z',
      updatedAt: '2026-08-01T00:00:00.000Z',
      viewerVote: 'up',
      ownComment: true,
    });
  });

  it('omits viewer-specific fields when not provided', () => {
    const view = toCommentPublic(makeRow());

    expect(view).not.toHaveProperty('viewerVote');
    expect(view).not.toHaveProperty('ownComment');
  });

  it('omits websiteUrl when the author has none', () => {
    const view = toCommentPublic(makeRow({ authorUrl: null }));

    expect(view.author).toEqual({ name: 'Ada' });
  });

  it('projects deleted rows as tombstones, stripping body and author', () => {
    const view = toCommentPublic(
      makeRow({ status: 'deleted', parentId: 'cmt_0', rootId: 'cmt_0' }),
    );

    expect(view.safeHtml).toBe('');
    expect(view.plainText).toBe('');
    expect(view.author).toEqual({ name: '' });
    expect(view.status).toBe('deleted');
    expect(view.id).toBe('cmt_1');
    expect(view.parentId).toBe('cmt_0');
    expect(view.rootId).toBe('cmt_0');
  });
});

describe('assembleThreadPage', () => {
  it('groups replies by root id', () => {
    const root = toCommentPublic(makeRow({ id: 'cmt_root', rootId: 'cmt_root' }));
    const replyA = toCommentPublic(
      makeRow({ id: 'cmt_a', parentId: 'cmt_root', rootId: 'cmt_root', depth: 1 }),
    );
    const replyB = toCommentPublic(
      makeRow({ id: 'cmt_b', parentId: 'cmt_a', rootId: 'cmt_root', depth: 2 }),
    );
    const otherReply = toCommentPublic(
      makeRow({ id: 'cmt_c', parentId: 'cmt_other', rootId: 'cmt_other', depth: 1 }),
    );

    const page = assembleThreadPage([root], [replyA, replyB, otherReply], 'cursor-1', 2);

    expect(page).toEqual({
      roots: [root],
      repliesByRoot: {
        cmt_root: [replyA, replyB],
        cmt_other: [otherReply],
      },
      nextCursor: 'cursor-1',
      totalRoots: 2,
    });
  });

  it('assembles an empty page', () => {
    expect(assembleThreadPage([], [], null, 0)).toEqual({
      roots: [],
      repliesByRoot: {},
      nextCursor: null,
      totalRoots: 0,
    });
  });
});
