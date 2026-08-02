import type { ThreadPage } from '@blua/contracts';
import { dataSchema } from '@blua/db';
import {
  toCommentPublic,
  type CommentPublicView,
  type CommentRow,
  type CursorPosition,
} from '@blua/domain';
import { and, asc, desc, eq, gt, inArray, isNull, lt, ne, or, type SQL } from 'drizzle-orm';

import type { DataDatabase } from './site.js';

const comments = dataSchema.comments;

export type CommentDbRow = typeof comments.$inferSelect;
export type ThreadSort = 'newest' | 'oldest';

const PUBLIC_STATUSES = ['published', 'deleted'] as const;

// Public reads only ever surface published rows and tombstones; anything else
// is filtered before projection so non-public statuses cannot leak.
export function toPublicCommentRow(row: CommentDbRow): CommentRow | null {
  if (row.status !== 'published' && row.status !== 'deleted') {
    return null;
  }
  // Root rows always carry their own id as rootId by write convention; the
  // fallback keeps older rows projectable.
  return { ...row, status: row.status, rootId: row.rootId ?? row.id };
}

function keysetCondition(sort: ThreadSort, cursor: CursorPosition) {
  const createdAt = new Date(cursor.lastCreatedAt);
  const rowBefore = or(
    lt(comments.createdAt, createdAt),
    and(eq(comments.createdAt, createdAt), lt(comments.id, cursor.lastId)),
  );
  const rowAfter = or(
    gt(comments.createdAt, createdAt),
    and(eq(comments.createdAt, createdAt), gt(comments.id, cursor.lastId)),
  );
  return sort === 'newest' ? rowBefore : rowAfter;
}

export interface RootsPage {
  readonly roots: CommentPublicView[];
  readonly replies: CommentPublicView[];
  readonly hasMore: boolean;
  readonly lastRoot: CommentDbRow | null;
}

// Two-step batched read: one query for the root page, then one query for all
// replies of those roots (never per-root queries).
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
    inArray(comments.status, PUBLIC_STATUSES),
  ];
  if (cursor) {
    conditions.push(keysetCondition(sort, cursor));
  }
  const orderBy =
    sort === 'newest'
      ? [desc(comments.createdAt), desc(comments.id)]
      : [asc(comments.createdAt), asc(comments.id)];

  const rows = await dataDb
    .select()
    .from(comments)
    .where(and(...conditions))
    .orderBy(...orderBy)
    .limit(rootsLimit + 1);

  const hasMore = rows.length > rootsLimit;
  const rootRows = rows.slice(0, rootsLimit);
  const rootIds = rootRows.map((row) => row.id);

  const replies: CommentPublicView[] = [];
  if (rootIds.length > 0 && repliesPerRoot > 0) {
    const replyRows = await dataDb
      .select()
      .from(comments)
      .where(
        and(
          eq(comments.siteId, siteId),
          eq(comments.pageId, pageId),
          inArray(comments.rootId, rootIds),
          inArray(comments.status, PUBLIC_STATUSES),
        ),
      )
      .orderBy(asc(comments.createdAt), asc(comments.id));

    const perRoot = new Map<string, number>();
    for (const row of replyRows) {
      if (row.rootId === null || rootIds.includes(row.id)) {
        continue;
      }
      const count = perRoot.get(row.rootId) ?? 0;
      if (count >= repliesPerRoot) {
        continue;
      }
      const publicRow = toPublicCommentRow(row);
      if (publicRow === null) {
        continue;
      }
      perRoot.set(row.rootId, count + 1);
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
  readonly lastReply: CommentDbRow | null;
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
    inArray(comments.status, PUBLIC_STATUSES),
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
    .select()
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
