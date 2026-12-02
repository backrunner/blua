// Minimal structural row shape for thread projection. Callers must pre-filter
// rows so only publicly visible statuses reach this layer.
export interface CommentRow {
  readonly id: string;
  readonly pageId: string;
  readonly parentId: string | null;
  readonly rootId: string;
  readonly replyToId: string | null;
  readonly depth: number;
  readonly authorName: string;
  readonly avatarKey?: string | null;
  readonly imageDescription?: string | null;
  readonly imageWidth?: number | null;
  readonly imageHeight?: number | null;
  readonly authorUrl: string | null;
  readonly safeHtml: string;
  readonly plainText: string;
  readonly status: 'published' | 'pending' | 'deleted';
  readonly upVotes: number;
  readonly downVotes: number;
  readonly replyCount: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CommentAuthorView {
  readonly name: string;
  readonly websiteUrl?: string;
  readonly badge?: string;
  readonly avatarKey?: string;
}

export interface CommentPublicView {
  readonly id: string;
  readonly pageId: string;
  readonly parentId: string | null;
  readonly rootId: string;
  readonly replyToId: string | null;
  readonly depth: number;
  readonly author: CommentAuthorView;
  readonly imageDescription?: string;
  readonly imageWidth?: number;
  readonly imageHeight?: number;
  readonly safeHtml: string;
  readonly plainText: string;
  readonly status: 'published' | 'pending' | 'deleted';
  readonly upVotes: number;
  readonly downVotes: number;
  readonly replyCount: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly viewerVote?: 'up' | 'down' | null;
  readonly ownComment?: boolean;
}

export interface CommentViewOptions {
  readonly viewerVote?: 'up' | 'down' | null;
  readonly ownComment?: boolean;
}

export interface ThreadPageView {
  readonly roots: readonly CommentPublicView[];
  readonly repliesByRoot: Readonly<Record<string, readonly CommentPublicView[]>>;
  readonly nextCursor: string | null;
  readonly totalRoots: number;
}

// Deleted comments project as tombstones so reply trees do not break: body and
// author snapshot are stripped, relation fields and timestamps are kept.
export function toCommentPublic(
  row: CommentRow,
  options: CommentViewOptions = {},
): CommentPublicView {
  const tombstone = row.status === 'deleted';
  const author: CommentAuthorView = tombstone
    ? { name: '' }
    : row.authorUrl === null
      ? { name: row.authorName }
      : { name: row.authorName, websiteUrl: row.authorUrl };

  return {
    id: row.id,
    pageId: row.pageId,
    parentId: row.parentId,
    rootId: row.rootId,
    replyToId: row.replyToId,
    depth: row.depth,
    author: !tombstone && row.avatarKey ? { ...author, avatarKey: row.avatarKey } : author,
    ...(row.status === 'published' && row.imageDescription
      ? {
          imageDescription: row.imageDescription,
          ...(row.imageWidth && row.imageHeight
            ? { imageWidth: row.imageWidth, imageHeight: row.imageHeight }
            : {}),
        }
      : {}),
    safeHtml: tombstone ? '' : row.safeHtml,
    plainText: tombstone ? '' : row.plainText,
    status: row.status,
    upVotes: row.upVotes,
    downVotes: row.downVotes,
    replyCount: row.replyCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    ...(options.viewerVote !== undefined ? { viewerVote: options.viewerVote } : {}),
    ...(options.ownComment !== undefined ? { ownComment: options.ownComment } : {}),
  };
}

export function assembleThreadPage(
  roots: readonly CommentPublicView[],
  replies: readonly CommentPublicView[],
  nextCursor: string | null,
  totalRoots: number,
): ThreadPageView {
  const repliesByRoot: Record<string, CommentPublicView[]> = {};
  for (const reply of replies) {
    const bucket = repliesByRoot[reply.rootId] ?? [];
    bucket.push(reply);
    repliesByRoot[reply.rootId] = bucket;
  }
  return { roots, repliesByRoot, nextCursor, totalRoots };
}
