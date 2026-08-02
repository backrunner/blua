import { commentListResponseSchema, type CommentPublic } from '@blua/contracts';
import { formatRelativeTime } from '@blua/embed';
import { classifyError, createRequestId, logSafeError } from '@blua/security';

export interface AdminCommentRow {
  readonly id: string;
  readonly authorName: string;
  readonly excerpt: string;
  readonly status: 'published' | 'pending' | 'deleted';
  readonly upVotes: number;
  readonly downVotes: number;
  readonly replyCount: number;
  readonly createdAt: string;
  readonly createdAtRelative: string;
}

export type AdminCommentsState = 'ready' | 'unavailable';

export interface AdminCommentsView {
  readonly checkedAt: string;
  readonly commentCount: number;
  readonly comments: readonly AdminCommentRow[];
  readonly requestId: string;
  readonly state: AdminCommentsState;
  readonly totalRoots: number;
}

interface CommentsResponseLike {
  readonly ok: boolean;
  json(): Promise<unknown>;
}

interface ApiServiceBinding {
  fetch(
    input: string,
    init: { readonly headers: Readonly<Record<string, string>> },
  ): Promise<CommentsResponseLike>;
}

const EXCERPT_LENGTH = 140;

function toRow(comment: CommentPublic): AdminCommentRow {
  const plain = comment.plainText.replace(/\s+/g, ' ').trim();
  return {
    id: comment.id,
    authorName: comment.status === 'deleted' ? 'Deleted comment' : comment.author.name,
    excerpt:
      comment.status === 'deleted'
        ? 'This comment was deleted.'
        : plain.length > EXCERPT_LENGTH
          ? `${plain.slice(0, EXCERPT_LENGTH).trimEnd()}…`
          : plain,
    status: comment.status,
    upVotes: comment.upVotes,
    downVotes: comment.downVotes,
    replyCount: comment.replyCount,
    createdAt: comment.createdAt,
    createdAtRelative: formatRelativeTime(comment.createdAt, 'en'),
  };
}

function unavailableComments(requestId: string, checkedAt: string): AdminCommentsView {
  return {
    checkedAt,
    commentCount: 0,
    comments: [],
    requestId,
    state: 'unavailable',
    totalRoots: 0,
  };
}

export async function readAdminComments(
  binding: ApiServiceBinding | undefined,
): Promise<AdminCommentsView> {
  const requestId = createRequestId();
  const checkedAt = new Date().toISOString();
  if (binding === undefined) return unavailableComments(requestId, checkedAt);

  try {
    const response = await binding.fetch(
      'https://blua-api.internal/v1/sites/pk_demo/comments?pageKey=%2Fdemo&sort=newest',
      {
        headers: {
          Accept: 'application/json',
          'X-Request-ID': requestId,
        },
      },
    );
    const payload: unknown = await response.json();
    if (!response.ok) {
      logSafeError({
        event: 'admin_comments_request_rejected',
        requestId,
        errorClass: 'ApiProblemError',
        method: 'GET',
        route: '/v1/sites/pk_demo/comments',
      });
      return unavailableComments(requestId, checkedAt);
    }

    const parsed = commentListResponseSchema.safeParse(payload);
    if (!parsed.success) {
      logSafeError({
        event: 'admin_comments_protocol_error',
        requestId,
        errorClass: 'CommentListContractError',
        method: 'GET',
        route: '/v1/sites/pk_demo/comments',
      });
      return unavailableComments(requestId, checkedAt);
    }

    return {
      checkedAt,
      commentCount: parsed.data.page.commentCount,
      comments: parsed.data.threads.roots.map(toRow),
      requestId,
      state: 'ready',
      totalRoots: parsed.data.threads.totalRoots,
    };
  } catch (error) {
    logSafeError({
      event: 'admin_comments_request_failed',
      requestId,
      errorClass: classifyError(error),
      method: 'GET',
      route: '/v1/sites/pk_demo/comments',
    });
    return unavailableComments(requestId, checkedAt);
  }
}
