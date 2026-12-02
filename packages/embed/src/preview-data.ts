import { renderMarkdown } from '@blua/domain';

import { initialsForName, type BluaCommentView } from './types.js';

interface PreviewSeed {
  readonly id: string;
  readonly parentId?: string | null;
  readonly rootId?: string;
  readonly replyToId?: string | null;
  readonly depth?: number;
  readonly authorName: string;
  readonly authorUrl?: string;
  readonly authorBadge?: string;
  readonly markdown: string;
  readonly createdAt: string;
  readonly status?: 'published' | 'pending' | 'deleted';
  readonly upVotes?: number;
  readonly downVotes?: number;
  readonly replyCount?: number;
  readonly viewerVote?: 'up' | 'down' | null;
  readonly replies?: BluaCommentView[];
}

function previewComment(seed: PreviewSeed): BluaCommentView {
  const rendered = renderMarkdown(seed.markdown);
  const name = seed.status === 'deleted' ? '' : seed.authorName;
  return {
    id: seed.id,
    parentId: seed.parentId ?? null,
    rootId: seed.rootId ?? seed.id,
    replyToId: seed.replyToId ?? null,
    depth: seed.depth ?? 0,
    authorName: name,
    ...(seed.authorUrl !== undefined && seed.status !== 'deleted'
      ? { authorUrl: seed.authorUrl }
      : {}),
    ...(seed.authorBadge !== undefined ? { authorBadge: seed.authorBadge } : {}),
    initials: initialsForName(name || 'Guest'),
    avatarTone: 'pink',
    html: seed.status === 'deleted' ? '' : rendered.html,
    plainText: seed.status === 'deleted' ? '' : rendered.plainText,
    createdAt: seed.createdAt,
    status: seed.status ?? 'published',
    upVotes: seed.upVotes ?? 0,
    downVotes: seed.downVotes ?? 0,
    replyCount: seed.replyCount ?? seed.replies?.length ?? 0,
    viewerVote: seed.viewerVote ?? null,
    own: false,
    replies: seed.replies ?? [],
  };
}

function withAvatar(
  comment: BluaCommentView,
  tone: BluaCommentView['avatarTone'],
): BluaCommentView {
  return { ...comment, avatarTone: tone };
}

export function createPreviewComments(): BluaCommentView[] {
  return [
    withAvatar(
      previewComment({
        id: 'comment-aya',
        authorName: 'Aya Chen',
        authorUrl: 'https://aya.example.com',
        authorBadge: 'Author',
        markdown:
          'The new reading view feels **wonderfully calm**. I especially like how the notes stay close to the paragraph they belong to.\n\nHere is the _exact_ commit that sold me: `git log --oneline`.',
        createdAt: '2026-08-01T18:24:00.000Z',
        upVotes: 12,
        viewerVote: 'up',
        replyCount: 2,
        replies: [
          withAvatar(
            previewComment({
              id: 'comment-noah',
              parentId: 'comment-aya',
              rootId: 'comment-aya',
              replyToId: 'comment-aya',
              depth: 1,
              authorName: 'Noah',
              markdown:
                'Same here. The spacing makes longer threads much easier to follow on mobile 🌸',
              createdAt: '2026-08-01T18:31:00.000Z',
              upVotes: 4,
            }),
            'mint',
          ),
          withAvatar(
            previewComment({
              id: 'comment-rin',
              parentId: 'comment-noah',
              rootId: 'comment-aya',
              replyToId: 'comment-noah',
              depth: 2,
              authorName: 'Rin',
              markdown:
                '@Noah agreed — and the [typography notes](https://example.com/typography) explain the scale nicely.',
              createdAt: '2026-08-01T18:40:00.000Z',
              upVotes: 2,
            }),
            'lilac',
          ),
        ],
      }),
      'rose',
    ),
    withAvatar(
      previewComment({
        id: 'comment-mira',
        authorName: 'Mira Patel',
        markdown:
          '> the actions are visible without competing with the comment itself\n\nA small detail, but nicely balanced. Visit https://example.com/blog for more.',
        createdAt: '2026-08-01T17:48:00.000Z',
        upVotes: 8,
      }),
      'sky',
    ),
    withAvatar(
      previewComment({
        id: 'comment-leo',
        authorName: 'Leo Summers',
        markdown:
          'This already feels at home next to the article instead of looking like a bolted-on widget. *Chef kiss* ✨',
        createdAt: '2026-08-01T16:55:00.000Z',
        upVotes: 5,
      }),
      'peach',
    ),
    withAvatar(
      previewComment({
        id: 'comment-deleted',
        authorName: 'Removed',
        markdown: '',
        createdAt: '2026-08-01T15:20:00.000Z',
        status: 'deleted',
        replyCount: 1,
        replies: [
          withAvatar(
            previewComment({
              id: 'comment-kept',
              parentId: 'comment-deleted',
              rootId: 'comment-deleted',
              replyToId: 'comment-deleted',
              depth: 1,
              authorName: 'Sana',
              markdown: 'Thread stays readable even when a parent disappears. Neat!',
              createdAt: '2026-08-01T15:32:00.000Z',
              upVotes: 3,
            }),
            'aqua',
          ),
        ],
      }),
      'butter',
    ),
  ];
}
