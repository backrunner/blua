import { bootstrapPath, siteApiBase } from './bootstrap-request.js';

// Tiny fetch client for the Blua comment API. Pure and testable: `fetch` is
// resolved lazily at call time (or injected via `fetchImpl`), so importing
// this module never touches browser globals.

export interface ApiCommentAuthor {
  readonly name: string;
  readonly avatarKey?: string;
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
    readonly commentImages?: boolean;
  };
  readonly privacyUrl?: string;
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
  readonly image?:
    | { readonly png: string; readonly description: string }
    | { readonly file: Blob; readonly description: string };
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
  const baseUrl = siteApiBase(config.endpoint, config.siteKey);

  async function request<T>(
    path: string,
    init: {
      method: string;
      headers?: Record<string, string>;
      body?: unknown;
      signal?: AbortSignal | undefined;
    },
  ): Promise<T> {
    const headers: Record<string, string> = { ...init.headers };
    // The gateway requires a non-form media type for cross-origin writes, even empty DELETEs.
    if (init.method !== 'GET') {
      headers['Content-Type'] ??= 'application/json';
    }
    const response = await fetchImpl(`${baseUrl}${path}`, {
      method: init.method,
      credentials: 'omit',
      headers,
      ...(init.signal ? { signal: init.signal } : {}),
      ...(init.body !== undefined
        ? { body: init.body instanceof Blob ? init.body : JSON.stringify(init.body) }
        : {}),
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
    viewerState(ids: string[], token: string) {
      return request<{ items: { id: string; own: boolean; vote: 'up' | 'down' | null }[] }>(
        '/account/comment-state',
        {
          method: 'POST',
          headers: { 'Blua-Guest-Token': token },
          body: { ids },
        },
      );
    },
    bootstrap(
      sort: CommentSort,
      view?: 'compact' | 'full',
      signal?: AbortSignal,
    ): Promise<ApiBootstrapResponse> {
      return request<ApiBootstrapResponse>(
        bootstrapPath(config.pageKey, config.pageTitle, sort, view),
        {
          method: 'GET',
          signal,
        },
      );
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

    async createComment(
      payload: CreateCommentPayload,
      options: CreateCommentOptions,
    ): Promise<ApiCreateCommentResponse> {
      const headers: Record<string, string> = { 'Idempotency-Key': options.idempotencyKey };
      if (options.guestToken !== undefined) {
        headers['Blua-Guest-Token'] = options.guestToken;
      }
      const { image, ...comment } = payload;
      if (image && 'file' in image) {
        // Blob parts let fetch send a selected file without buffering or decoding it in the host.
        const boundary = 'blua-' + crypto.randomUUID();
        const part = (name: string) =>
          '--' + boundary + '\r\nContent-Disposition: form-data; name="' + name + '"';
        headers['Content-Type'] = 'multipart/mixed; boundary=' + boundary;
        const body = new Blob([
          part('comment') + '\r\n\r\n',
          JSON.stringify(comment),
          '\r\n',
          part('description') + '\r\n\r\n',
          image.description,
          '\r\n',
          part('image') +
            '; filename="attachment"\r\nContent-Type: application/octet-stream\r\n\r\n',
          image.file,
          '\r\n--' + boundary + '--\r\n',
        ]);
        return request<ApiCreateCommentResponse>('/comments', {
          method: 'POST',
          headers,
          body,
        });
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

    source(commentId: string, guestToken: string) {
      return request<{ markdown: string; version: number }>(
        '/comments/' + encodeURIComponent(commentId) + '/source',
        { method: 'GET', headers: { 'Blua-Guest-Token': guestToken } },
      );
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
