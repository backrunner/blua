import { BluaApiError, createBluaApiClient } from '../src/index.js';
import { describe, expect, it } from 'vitest';

interface RecordedRequest {
  readonly url: string;
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body?: unknown;
}

function mockFetch(handler: (request: RecordedRequest) => { status: number; body?: unknown }): {
  fetchImpl: (url: string, init?: RequestInit) => Promise<Response>;
  calls: RecordedRequest[];
} {
  const calls: RecordedRequest[] = [];
  const fetchImpl = (url: string, init?: RequestInit): Promise<Response> => {
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries((init?.headers ?? {}) as Record<string, string>)) {
      headers[key] = value;
    }
    const recorded: RecordedRequest = {
      url,
      method: init?.method ?? 'GET',
      headers,
      ...(typeof init?.body === 'string' ? { body: JSON.parse(init.body) as unknown } : {}),
    };
    calls.push(recorded);
    const { status, body } = handler(recorded);
    return Promise.resolve(
      new Response(body === undefined ? null : JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  };
  return { fetchImpl, calls };
}

const config = {
  endpoint: 'https://api.blua.test/',
  siteKey: 'pk_test',
  pageKey: '/posts/hello',
  pageTitle: 'Hello',
};

describe('createBluaApiClient', () => {
  it('builds the bootstrap URL with page and sort params', async () => {
    const { fetchImpl, calls } = mockFetch(() => ({ status: 200, body: { ok: true } }));
    const client = createBluaApiClient({ ...config, fetchImpl });

    await client.bootstrap('oldest');

    expect(calls).toHaveLength(1);
    const url = new URL(calls[0]?.url ?? '');
    expect(`${url.origin}${url.pathname}`).toBe('https://api.blua.test/v1/sites/pk_test/bootstrap');
    expect(url.searchParams.get('pageKey')).toBe('/posts/hello');
    expect(url.searchParams.get('pageTitle')).toBe('Hello');
    expect(url.searchParams.get('sort')).toBe('oldest');
    expect(calls[0]?.method).toBe('GET');
    expect(calls[0]?.headers['Content-Type']).toBeUndefined();
  });

  it('passes cursors through for comment and reply pagination', async () => {
    const { fetchImpl, calls } = mockFetch(() => ({ status: 200, body: {} }));
    const client = createBluaApiClient({ ...config, fetchImpl });

    await client.listComments('newest', 'cursor-abc');
    await client.loadReplies('cmt_1', 'cursor-def');

    const listUrl = new URL(calls[0]?.url ?? '');
    expect(listUrl.searchParams.get('cursor')).toBe('cursor-abc');
    expect(calls[1]?.url).toBe(
      'https://api.blua.test/v1/sites/pk_test/comments/cmt_1/replies?cursor=cursor-def',
    );
  });

  it('sends Idempotency-Key and guest token headers on create', async () => {
    const { fetchImpl, calls } = mockFetch(() => ({ status: 201, body: {} }));
    const client = createBluaApiClient({ ...config, fetchImpl });

    await client.createComment(
      {
        page: { key: '/posts/hello' },
        content: { format: 'markdown', value: 'hi' },
        client: { sdkVersion: '0.0.0' },
      },
      { idempotencyKey: '5f3b1d2e-0000-4000-8000-000000000000', guestToken: 'token-1' },
    );

    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.headers['Idempotency-Key']).toBe('5f3b1d2e-0000-4000-8000-000000000000');
    expect(calls[0]?.headers['Blua-Guest-Token']).toBe('token-1');
    expect(calls[0]?.headers['Content-Type']).toBe('application/json');
  });

  it('sends binary attachments with the original bytes, description and guest credentials', async () => {
    const comment = {
      page: { key: 'photo' },
      content: { format: 'markdown' as const, value: 'Photo' },
      client: { sdkVersion: 'test' },
    };
    const bytes = new Uint8Array([0, 13, 10, 255]);
    const client = createBluaApiClient({
      ...config,
      fetchImpl: async (_url, init) => {
        const headers = new Headers(init?.headers);
        const type = headers.get('Content-Type') ?? '';
        expect(type).toMatch(/^multipart\/mixed; boundary=/);
        expect(headers.get('Idempotency-Key')).toBe('test-key');
        expect(headers.get('Blua-Guest-Token')).toBe('test-token');
        expect(init?.credentials).toBe('omit');
        const form = await new Response(init?.body, {
          headers: { 'Content-Type': type.replace('multipart/mixed', 'multipart/form-data') },
        }).formData();
        const metadata = form.get('comment');
        expect(typeof metadata === 'string' && JSON.parse(metadata)).toEqual(comment);
        expect(form.get('description')).toBe('夏の庭 🌷');
        expect(new Uint8Array(await (form.get('image') as Blob).arrayBuffer())).toEqual(bytes);
        return Response.json({});
      },
    });
    await client.createComment(
      { ...comment, image: { file: new Blob([bytes]), description: '夏の庭 🌷' } },
      {
        idempotencyKey: 'test-key',
        guestToken: 'test-token',
      },
    );
  });

  it('uses PUT for voting and DELETE for vote removal', async () => {
    const { fetchImpl, calls } = mockFetch(() => ({ status: 200, body: {} }));
    const client = createBluaApiClient({ ...config, fetchImpl });

    await client.vote('cmt_1', 'up', 'token-1');
    await client.vote('cmt_1', null, 'token-1');

    expect(calls[0]?.method).toBe('PUT');
    expect(calls[0]?.url).toContain('/comments/cmt_1/vote');
    expect(calls[0]?.body).toEqual({ value: 'up' });
    expect(calls[1]?.method).toBe('DELETE');
    expect(calls[1]?.headers['Content-Type']).toBe('application/json');
  });

  it('identifies an empty comment deletion as an authenticated JSON API request', async () => {
    const { fetchImpl, calls } = mockFetch(() => ({ status: 204 }));
    const client = createBluaApiClient({ ...config, fetchImpl });

    await client.deleteComment('cmt_1', 'token-1');

    expect(calls[0]).toEqual({
      method: 'DELETE',
      url: 'https://api.blua.test/v1/sites/pk_test/comments/cmt_1',
      headers: { 'Content-Type': 'application/json', 'Blua-Guest-Token': 'token-1' },
    });
  });

  it('includes a Turnstile challenge in the create payload when present', async () => {
    const { fetchImpl, calls } = mockFetch(() => ({ status: 201, body: {} }));
    const client = createBluaApiClient({ ...config, fetchImpl });

    await client.createComment(
      {
        page: { key: '/posts/hello' },
        content: { format: 'markdown', value: 'hi' },
        challenge: { provider: 'turnstile', token: 'tok_1', action: 'comment-create' },
        client: { sdkVersion: '0.0.0' },
      },
      { idempotencyKey: '5f3b1d2e-0000-4000-8000-000000000000' },
    );

    expect(calls[0]?.body).toMatchObject({
      challenge: { provider: 'turnstile', token: 'tok_1', action: 'comment-create' },
    });
  });

  it('maps problem+json responses to BluaApiError', async () => {
    const { fetchImpl } = mockFetch(() => ({
      status: 409,
      body: {
        type: 'https://docs.blua.dev/problems/version-conflict',
        title: 'Version conflict',
        status: 409,
        code: 'version_conflict',
        detail: 'The stored version is 3.',
        instance: '/v1/sites/pk_test/comments/cmt_1',
        requestId: 'req_1234567890abcdef',
        fields: [],
      },
    }));
    const client = createBluaApiClient({ ...config, fetchImpl });

    const error = await client
      .updateComment('cmt_1', { content: { format: 'markdown', value: 'x' }, version: 1 }, 't')
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(BluaApiError);
    const apiError = error as BluaApiError;
    expect(apiError.status).toBe(409);
    expect(apiError.code).toBe('version_conflict');
    expect(apiError.message).toBe('The stored version is 3.');
  });

  it('falls back to a generic error for non-problem failures', async () => {
    const { fetchImpl } = mockFetch(() => ({ status: 502, body: 'bad gateway' }));
    const client = createBluaApiClient({ ...config, fetchImpl });

    const error = await client.bootstrap('newest').catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(BluaApiError);
    expect((error as BluaApiError).status).toBe(502);
    expect((error as BluaApiError).code).toBe('request_failed');
  });
});
