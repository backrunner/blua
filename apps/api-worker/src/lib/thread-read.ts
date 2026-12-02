import type { ThreadPage } from '@blua/contracts';
import { dataSchema } from '@blua/db';
import {
  toCommentPublic,
  type CommentPublicView,
  type CommentRow,
  type CursorPosition,
} from '@blua/domain';
import { and, asc, desc, eq, isNull, ne, sql, type SQL } from 'drizzle-orm';

import type { DataDatabase } from './site.js';

const comments = dataSchema.comments;

export type CommentDbRow = typeof comments.$inferSelect;
export type ThreadSort = 'newest' | 'oldest';

// Use the same fixed predicate as the public feed indexes so SQLite and
// PostgreSQL can seek in display order and stop at the page limit.
const publicStatus = sql`${comments.status} in ('published','deleted')`;
const publicColumns = {
  id: comments.id,
  pageId: comments.pageId,
  parentId: comments.parentId,
  rootId: comments.rootId,
  replyToId: comments.replyToId,
  depth: comments.depth,
  authorName: comments.authorName,
  authorUrl: comments.authorUrl,
  avatarKey: comments.avatarKey,
  imageDescription: comments.imageDescription,
  imageWidth: comments.imageWidth,
  imageHeight: comments.imageHeight,
  safeHtml: comments.safeHtml,
  plainText: comments.plainText,
  status: comments.status,
  upVotes: comments.upVotes,
  downVotes: comments.downVotes,
  replyCount: comments.replyCount,
  createdAt: comments.createdAt,
  updatedAt: comments.updatedAt,
};
type PublicReadRow = Pick<CommentDbRow, keyof typeof publicColumns>;

// Public reads only ever surface published rows and tombstones; anything else
// is filtered before projection so non-public statuses cannot leak.
export function toPublicCommentRow(row: PublicReadRow): CommentRow | null {
  if (row.status !== 'published' && row.status !== 'deleted') {
    return null;
  }
  // Root rows always carry their own id as rootId by write convention; the
  // fallback keeps older rows projectable.
  return { ...row, status: row.status, rootId: row.rootId ?? row.id };
}

function keysetCondition(sort: ThreadSort, cursor: CursorPosition) {
  const comparison = sort === 'newest' ? sql`<` : sql`>`;
  return sql`(${comments.createdAt}, ${comments.id}) ${comparison} (${cursor.lastCreatedAt}, ${cursor.lastId})`;
}

export interface RootsPage {
  readonly roots: CommentPublicView[];
  readonly replies: CommentPublicView[];
  readonly hasMore: boolean;
  readonly lastRoot: PublicReadRow | null;
}

// Fetch the roots first, then batch bounded index lookups for their reply previews.
export async function readRootsPage(
  dataDb: DataDatabase,
  siteId: string,
  pageId: string,
  sort: ThreadSort,
  cursor: CursorPosition | null,
  rootsLimit: number,
  repliesPerRoot: number,
): Promise<RootsPage> {
  const conditions: (SQL | undefined)[] = [
    eq(comments.siteId, siteId),
    eq(comments.pageId, pageId),
    isNull(comments.parentId),
    publicStatus,
  ];
  if (cursor) {
    conditions.push(keysetCondition(sort, cursor));
  }
  const orderBy =
    sort === 'newest'
      ? [desc(comments.createdAt), desc(comments.id)]
      : [asc(comments.createdAt), asc(comments.id)];

  const rows = await dataDb
    .select(publicColumns)
    .from(comments)
    .where(and(...conditions))
    .orderBy(...orderBy)
    .limit(rootsLimit + 1);

  const hasMore = rows.length > rootsLimit;
  const rootRows = rows.slice(0, rootsLimit);
  const rootIds = rootRows.map((row) => row.id);

  const replies: CommentPublicView[] = [];
  if (rootIds.length > 0 && repliesPerRoot > 0) {
    const previews = rootIds.map((id) =>
      dataDb
        .select(publicColumns)
        .from(comments)
        .where(
          and(
            eq(comments.siteId, siteId),
            eq(comments.pageId, pageId),
            eq(comments.rootId, id),
            ne(comments.id, id),
            publicStatus,
          ),
        )
        .orderBy(asc(comments.createdAt), asc(comments.id))
        .limit(repliesPerRoot),
    );
    const [first, ...rest] = previews;
    const batches = first ? await dataDb.batch([first, ...rest]) : [];
    for (const row of batches.flat()) {
      const publicRow = toPublicCommentRow(row);
      if (publicRow === null) {
        continue;
      }
      replies.push(toCommentPublic(publicRow));
    }
  }

  const roots = rootRows.flatMap((row) => {
    const publicRow = toPublicCommentRow(row);
    return publicRow === null ? [] : [toCommentPublic(publicRow)];
  });

  return { roots, replies, hasMore, lastRoot: rootRows.at(-1) ?? null };
}

// Same grouping as domain assembleThreadPage, but with the mutable arrays
// the wire DTO (contracts ThreadPage) expects.
export function buildThreadPage(
  page: RootsPage,
  nextCursor: string | null,
  totalRoots: number,
): ThreadPage {
  const repliesByRoot: Record<string, CommentPublicView[]> = {};
  for (const reply of page.replies) {
    const bucket = repliesByRoot[reply.rootId] ?? [];
    bucket.push(reply);
    repliesByRoot[reply.rootId] = bucket;
  }
  return { roots: [...page.roots], repliesByRoot, nextCursor, totalRoots };
}

export interface RepliesPage {
  readonly replies: CommentPublicView[];
  readonly hasMore: boolean;
  readonly lastReply: PublicReadRow | null;
}

// Replies of a root comment paginate its whole thread (ascending); replies of
// a non-root comment paginate its direct children.
export async function readRepliesPage(
  dataDb: DataDatabase,
  siteId: string,
  comment: CommentDbRow,
  cursor: CursorPosition | null,
  limit: number,
): Promise<RepliesPage> {
  const isRoot = comment.parentId === null;
  const conditions: (SQL | undefined)[] = [
    eq(comments.siteId, siteId),
    eq(comments.pageId, comment.pageId),
    publicStatus,
  ];
  if (isRoot) {
    conditions.push(eq(comments.rootId, comment.id), ne(comments.id, comment.id));
  } else {
    conditions.push(eq(comments.parentId, comment.id));
  }
  if (cursor) {
    conditions.push(keysetCondition('oldest', cursor));
  }

  const rows = await dataDb
    .select(publicColumns)
    .from(comments)
    .where(and(...conditions))
    .orderBy(asc(comments.createdAt), asc(comments.id))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const pageRows = rows.slice(0, limit);
  const replies = pageRows.flatMap((row) => {
    const publicRow = toPublicCommentRow(row);
    return publicRow === null ? [] : [toCommentPublic(publicRow)];
  });
  return { replies, hasMore, lastReply: pageRows.at(-1) ?? null };
}
