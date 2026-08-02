// Tiny fetch client for the Blua comment API. Pure and testable: `fetch` is
// resolved lazily at call time (or injected via `fetchImpl`), so importing
// this module never touches browser globals.

export interface ApiCommentAuthor {
  readonly name: string;
  readonly websiteUrl?: string | undefined;
  readonly badge?: string | undefined;
}

export interface ApiCommentPublic {
  readonly id: string;
  readonly pageId: string;
  readonly parentId: string | null;
  readonly rootId: string;
  readonly replyToId: string | null;
  readonly depth: number;
  readonly author: ApiCommentAuthor;
  readonly safeHtml: string;
  readonly plainText: string;
  readonly status: 'published' | 'pending' | 'deleted';
  readonly upVotes: number;
  readonly downVotes: number;
  readonly replyCount: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly viewerVote?: 'up' | 'down' | null | undefined;
  readonly ownComment?: boolean | undefined;
}

export interface ApiThreadPage {
  readonly roots: ApiCommentPublic[];
  readonly repliesByRoot: Record<string, ApiCommentPublic[]>;
  readonly nextCursor: string | null;
  readonly totalRoots: number;
}

export interface ApiPagePublic {
  readonly id: string;
  readonly key: string;
  readonly title: string | null;
  readonly canonicalUrl: string | null;
  readonly status: 'active' | 'locked' | 'hidden';
  readonly commentCount: number;
  readonly rootCount: number;
  readonly lastCommentedAt: string | null;
}

export interface ApiSiteChallenge {
  readonly provider: 'turnstile';
  readonly siteKey: string;
  readonly mode: 'managed' | 'non-interactive';
}

export interface ApiSitePublic {
  readonly key: string;
  readonly name: string;
  readonly locale: string;
  readonly configVersion: number;
  readonly features: {
    readonly guestCommenting: boolean;
    readonly voting: boolean;
  };
  readonly challenge?: ApiSiteChallenge | undefined;
}

export interface ApiBootstrapResponse {
  readonly site: ApiSitePublic;
  readonly page: ApiPagePublic;
  readonly threads: ApiThreadPage;
  readonly serverTime: string;
}

export interface ApiCommentListResponse {
  readonly threads: ApiThreadPage;
  readonly page: ApiPagePublic;
}

export interface ApiRepliesResponse {
  readonly replies: ApiCommentPublic[];
  readonly nextCursor: string | null;
}

export interface ApiCreateCommentResponse {
  readonly comment: ApiCommentPublic;
  readonly disposition: 'published' | 'pending';
  readonly guestToken?: string | undefined;
}

export interface ApiCommentResponse {
  readonly comment: ApiCommentPublic;
}

export interface CreateCommentPayload {
  readonly page: {
    readonly key: string;
    readonly title?: string | undefined;
    readonly canonicalUrl?: string | undefined;
  };
  readonly parentId?: string | null | undefined;
  readonly replyToId?: string | null | undefined;
  readonly content: { readonly format: 'markdown'; readonly value: string };
  readonly author?:
    { readonly displayName: string; readonly websiteUrl?: string | undefined } | undefined;
  readonly challenge?:
    | {
        readonly provider: 'turnstile';
        readonly token: string;
        readonly action: 'comment-create';
      }
    | undefined;
  readonly client: {
    readonly sdkVersion: string;
    readonly timeToSubmitMs?: number | undefined;
    readonly honeypot?: string | undefined;
  };
}

export interface UpdateCommentPayload {
  readonly content: { readonly format: 'markdown'; readonly value: string };
  readonly version: number;
}

export interface BluaApiErrorInfo {
  readonly status: number;
  readonly code: string;
  readonly message: string;
}

export class BluaApiError extends Error implements BluaApiErrorInfo {
  readonly status: number;
  readonly code: string;

  constructor(info: BluaApiErrorInfo) {
    super(info.message);
    this.name = 'BluaApiError';
    this.status = info.status;
    this.code = info.code;
  }
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface BluaApiClientConfig {
  readonly endpoint: string;
  readonly siteKey: string;
  readonly pageKey: string;
  readonly pageTitle?: string | undefined;
  readonly fetchImpl?: FetchLike | undefined;
}

export interface CreateCommentOptions {
  readonly idempotencyKey: string;
  readonly guestToken?: string | undefined;
}

export type CommentSort = 'newest' | 'oldest';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

async function normalizeError(response: Response): Promise<BluaApiError> {
  let info: BluaApiErrorInfo = {
    status: response.status,
    code: 'request_failed',
    message: `Request failed with status ${response.status}.`,
  };
  try {
    const body: unknown = await response.json();
    if (isRecord(body)) {
      info = {
        status:
          typeof body.status === 'number' && body.status >= 400 ? body.status : response.status,
        code: typeof body.code === 'string' ? body.code : info.code,
        message: typeof body.detail === 'string' ? body.detail : info.message,
      };
    }
  } catch {
    // Non-JSON error bodies keep the generic info above.
  }
  return new BluaApiError(info);
}

export function createBluaApiClient(config: BluaApiClientConfig) {
  const fetchImpl: FetchLike = config.fetchImpl ?? ((url, init) => fetch(url, init));
  const baseUrl = `${config.endpoint.replace(/\/+$/, '')}/v1/sites/${encodeURIComponent(config.siteKey)}`;

  async function request<T>(
    path: string,
    init: { method: string; headers?: Record<string, string>; body?: unknown },
  ): Promise<T> {
    const headers: Record<string, string> = { ...init.headers };
    if (init.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    const response = await fetchImpl(`${baseUrl}${path}`, {
      method: init.method,
      headers,
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    if (!response.ok) {
      throw await normalizeError(response);
    }
    if (response.status === 204) {
      return undefined as T;
    }
    return (await response.json()) as T;
  }

  function pageQuery(extra: Record<string, string>): string {
    const params = new URLSearchParams({ pageKey: config.pageKey, ...extra });
    if (config.pageTitle !== undefined) {
      params.set('pageTitle', config.pageTitle);
    }
    return params.toString();
  }

  return {
    bootstrap(sort: CommentSort): Promise<ApiBootstrapResponse> {
      return request<ApiBootstrapResponse>(`/bootstrap?${pageQuery({ sort })}`, {
        method: 'GET',
      });
    },

    listComments(sort: CommentSort, cursor?: string): Promise<ApiCommentListResponse> {
      const extra: Record<string, string> = { sort };
      if (cursor !== undefined) {
        extra.cursor = cursor;
      }
      return request<ApiCommentListResponse>(`/comments?${pageQuery(extra)}`, {
        method: 'GET',
      });
    },

    loadReplies(commentId: string, cursor?: string): Promise<ApiRepliesResponse> {
      const params = new URLSearchParams();
      if (cursor !== undefined) {
        params.set('cursor', cursor);
      }
      const query = params.toString();
      return request<ApiRepliesResponse>(
        `/comments/${encodeURIComponent(commentId)}/replies${query ? `?${query}` : ''}`,
        { method: 'GET' },
      );
    },

    createComment(
      payload: CreateCommentPayload,
      options: CreateCommentOptions,
    ): Promise<ApiCreateCommentResponse> {
      const headers: Record<string, string> = { 'Idempotency-Key': options.idempotencyKey };
      if (options.guestToken !== undefined) {
        headers['Blua-Guest-Token'] = options.guestToken;
      }
      return request<ApiCreateCommentResponse>('/comments', {
        method: 'POST',
        headers,
        body: payload,
      });
    },

    updateComment(
      commentId: string,
      payload: UpdateCommentPayload,
      guestToken: string,
    ): Promise<ApiCommentResponse> {
      return request<ApiCommentResponse>(`/comments/${encodeURIComponent(commentId)}`, {
        method: 'PATCH',
        headers: { 'Blua-Guest-Token': guestToken },
        body: payload,
      });
    },

    deleteComment(commentId: string, guestToken: string): Promise<void> {
      return request<void>(`/comments/${encodeURIComponent(commentId)}`, {
        method: 'DELETE',
        headers: { 'Blua-Guest-Token': guestToken },
      });
    },

    vote(
      commentId: string,
      value: 'up' | 'down' | null,
      guestToken: string,
    ): Promise<ApiCommentResponse> {
      const path = `/comments/${encodeURIComponent(commentId)}/vote`;
      if (value === null) {
        return request<ApiCommentResponse>(path, {
          method: 'DELETE',
          headers: { 'Blua-Guest-Token': guestToken },
        });
      }
      return request<ApiCommentResponse>(path, {
        method: 'PUT',
        headers: { 'Blua-Guest-Token': guestToken },
        body: { value },
      });
    },
  };
}

export type BluaApiClient = ReturnType<typeof createBluaApiClient>;
