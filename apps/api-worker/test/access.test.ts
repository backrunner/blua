import { beforeAll, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { sanitizePng } from '../src/lib/avatar.js';
import { createApiApp } from '../src/app.js';
import { credentialStatements } from '../src/lib/credentials.js';
import { processOutbox, type Mail } from '@blua/services';

const origin = 'https://comments.example.test',
  blog = 'https://blog.example.test';
const ownerId = crypto.randomUUID();
const config: Env = {
  ...env,
  PUBLIC_ORIGIN: origin,
  BETTER_AUTH_SECRET: 'fixture-session-key-with-at-least-32-characters',
  ADMIN_USER_ID: ownerId,
};
Object.assign(config, { TURNSTILE_SECRET: '', TURNSTILE_SITE_KEY: '' });
const app = createApiApp();
const password = 'fixture-only-passphrase';
const png = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMQMgn7DwAClAGcHVtGXwAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
);
const ownerEmail = 'owner-' + crypto.randomUUID() + '@example.test',
  readerEmail = 'reader-' + crypto.randomUUID() + '@example.test';
const readerId = crypto.randomUUID();
let owner: string;
let readerSession: string;
interface Options {
  method?: string;
  cookie?: string;
  token?: string;
  origin?: string | null;
  json?: unknown;
  body?: BodyInit;
  type?: string;
  key?: string;
  length?: string;
}
function call(path: string, o: Options = {}, bindings: Env = config) {
  const headers = new Headers({ 'cf-connecting-ip': '192.0.2.42' });
  if (o.origin !== null) headers.set('Origin', o.origin ?? blog);
  if (o.cookie) headers.set('Cookie', o.cookie);
  if (o.token) headers.set('Blua-Guest-Token', o.token);
  if (o.json !== undefined) headers.set('Content-Type', 'application/json');
  if (o.type) headers.set('Content-Type', o.type);
  if (o.key) headers.set('Idempotency-Key', o.key);
  if (o.length) headers.set('Content-Length', o.length);
  return app.request(
    origin + path,
    {
      method: o.method ?? 'GET',
      headers,
      ...(o.json !== undefined ? { body: JSON.stringify(o.json) } : o.body ? { body: o.body } : {}),
    },
    bindings,
  );
}
async function login(email: string) {
  const res = await call('/api/auth/sign-in/email', {
    method: 'POST',
    origin,
    json: { email, password },
  });
  expect(res.status).toBe(200);
  return res.headers
    .getSetCookie()
    .map((v) => v.split(';')[0])
    .join('; ');
}
beforeAll(async () => {
  for (const [id, email] of [
    [ownerId, ownerEmail],
    [readerId, readerEmail],
  ] as const) {
    const statements = await credentialStatements(id, email, password);
    await env.CONTROL.batch(
      statements.map(({ sql, params }) => env.CONTROL.prepare(sql).bind(...params)),
    );
  }
  owner = await login(ownerEmail);
  readerSession = await login(readerEmail);
});
async function site() {
  const key = 'access_' + crypto.randomUUID();
  expect(
    (
      await call('/v1/admin/sites', {
        method: 'POST',
        cookie: owner,
        origin,
        json: { key, name: 'Reading group', origins: [blog] },
      })
    ).status,
  ).toBe(201);
  return { key, path: '/v1/sites/' + key };
}
async function post(
  path: string,
  text: string,
  options: { token?: string; parentId?: string; replyToId?: string } = {},
) {
  return call(path + '/comments', {
    method: 'POST',
    key: crypto.randomUUID(),
    ...(options.token ? { token: options.token } : {}),
    json: {
      page: { key: 'post', title: 'Article', canonicalUrl: blog + '/article' },
      content: { format: 'markdown', value: text },
      client: { sdkVersion: 'test' },
      parentId: options.parentId ?? null,
      replyToId: options.replyToId ?? null,
    },
  });
}
async function created(res: Response) {
  if (res.status !== 201) throw new Error(await res.text());
  return res.json<{ guestToken: string; comment: { id: string } }>();
}
async function connect(key: string, cookie: string) {
  const res = await call('/v1/me/connect', {
    method: 'POST',
    cookie,
    origin,
    json: { siteKey: key, origin: blog },
  });
  expect(res.status).toBe(200);
  return (await res.json<{ token: string }>()).token;
}
describe('site roles and data ownership', () => {
  it('keeps administrator, account, site, origin and author credentials in their scopes', async () => {
    const a = await site(),
      b = await site(),
      cookie = await login(readerEmail),
      token = await connect(a.key, cookie);
    const mine = await created(await post(a.path, 'Private source', { token })),
      neighbor = await created(await post(a.path, 'From a visitor'));
    for (const path of [
      '/v1/admin/sites',
      '/v1/admin/comments?site=' + a.key,
      '/v1/admin/accounts?email=' + readerEmail,
      '/v1/admin/backups',
      '/v1/admin/erasure',
    ]) {
      expect((await call(path, { cookie, origin })).status).toBe(403);
      expect((await call(path, { token })).status).toBe(403);
    }
    expect(
      (await call('/v1/admin/sites', { method: 'POST', cookie: owner, json: {} })).status,
    ).toBe(403);
    expect(
      (
        await call(a.path + '/comments/' + mine.comment.id + '/source', {
          token: neighbor.guestToken,
        })
      ).status,
    ).toBe(404);
    for (const method of ['PATCH', 'DELETE'])
      expect(
        (
          await call(a.path + '/comments/' + mine.comment.id, {
            method,
            token: neighbor.guestToken,
            ...(method === 'PATCH'
              ? { json: { content: { format: 'markdown', value: 'Update' }, version: 1 } }
              : {}),
          })
        ).status,
      ).toBe(403);
    for (const path of ['/account', '/account/export', '/account/replies']) {
      expect((await call(b.path + path, { token })).status).toBe(401);
      expect((await call(a.path + path, { token, origin: null })).status).toBe(401);
      expect(
        (await call(a.path + path, { token, origin: 'https://other.example.test' })).status,
      ).toBe(401);
      expect((await call(a.path + path, { token })).status).toBe(200);
    }
    expect(
      (await call('/api/auth/sign-out', { cookie, origin, method: 'POST', json: {} })).status,
    ).toBe(200);
    expect((await call(a.path + '/account/export', { token })).status).toBe(401);
    expect((await post(a.path, 'After logout', { token })).status).toBe(403);
  });
  it('preserves privacy access during an account restriction and retires removed origins', async () => {
    for (const path of [
      '/api/auth/update-user',
      '/api/auth/delete-user',
      '/api/auth/sign-up/email',
    ]) {
      expect(
        (await call(path, { method: 'POST', cookie: readerSession, origin, json: {} })).status,
      ).toBe(404);
    }
    const a = await site(),
      cookie = readerSession,
      token = await connect(a.key, cookie);
    const restriction = (blocked: boolean) =>
      call('/v1/admin/accounts/' + readerId + '/ban', {
        method: 'PUT',
        cookie: owner,
        origin,
        json: { blocked },
      });
    expect((await restriction(true)).status).toBe(200);
    try {
      expect(
        (
          await call('/v1/me/avatar', {
            method: 'PUT',
            cookie,
            origin,
            type: 'image/png',
            body: png,
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await call(a.path + '/account/avatar', {
            method: 'PUT',
            token,
            type: 'image/png',
            body: png,
          })
        ).status,
      ).toBe(403);
      expect((await call(a.path + '/account/export', { token })).status).toBe(200);
    } finally {
      await restriction(false);
    }
    await env.CONTROL.prepare(
      "update site_origins set status='disabled' where site_id=(select id from sites where site_key=?)",
    )
      .bind(a.key)
      .run();
    expect((await call(a.path + '/account/export', { token })).status).toBe(401);
  });
  it('applies raster dimensions, scanline filters and metadata stripping to PNG content', async () => {
    const decode = (encoded: string) => Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
    const oversized = decode(
      'iVBORw0KGgoAAAANSUhEUgAAAgEAAAABCAYAAABHeX1IAAAAF0lEQVR4nGNYNQpGwSgYBaNgFIyCEQkANuBS9PlHqq0AAAAASUVORK5CYII=',
    );
    const invalidFilter = decode(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMVVDL+DwACLQFrt8K3mQAAAABJRU5ErkJggg==',
    );
    expect(await sanitizePng(oversized)).toBeNull();
    expect(await sanitizePng(invalidFilter)).toBeNull();
    const withText = decode(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAFXRFWHRDb21tZW50AFRlc3QgbWV0YWRhdGHzcwArAAAADUlEQVR4nGMQVDL+DwACFAFmBODefwAAAABJRU5ErkJggg==',
    );
    expect(await sanitizePng(withText)).toEqual(
      decode(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMQVDL+DwACFAFmBODefwAAAABJRU5ErkJggg==',
      ),
    );
  });
  it('stores a validated avatar privately, enforces byte limits before decoding and removes replaced objects', async () => {
    const a = await site(),
      b = await site(),
      guest = await created(await post(a.path, 'Avatar owner'));
    const path = a.path + '/account/avatar',
      token = guest.guestToken;
    const upload = (body: BodyInit, type = 'image/png') =>
      call(path, { method: 'PUT', token, body, type });
    expect((await call(path, { method: 'PUT', body: png, type: 'image/png' })).status).toBe(403);
    expect((await upload(png, 'text/plain')).status).toBe(415);
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new Uint8Array(131072));
        c.enqueue(new Uint8Array(131073));
        c.close();
      },
    });
    const over = await upload(stream);
    expect(over.status).toBe(413);
    expect(await over.json()).toEqual({ code: 'payload_too_large' });
    expect((await upload(new Uint8Array(262144))).status).toBe(400);
    expect(
      (
        await call(a.path + '/account', {
          method: 'PATCH',
          token,
          body: ' '.repeat(65537),
          type: 'application/json',
        })
      ).status,
    ).toBe(413);
    expect(
      (
        await call(
          '/v1/admin/restore',
          {
            method: 'POST',
            cookie: owner,
            origin,
            body: 'x',
            length: String(32 * 1024 * 1024 + 1),
          },
          { ...config, MAINTENANCE_MODE: '1', BACKUP_KEY: 'fixture' },
        )
      ).status,
    ).toBe(413);
    const first = await upload(png);
    expect(first.status).toBe(200);
    const key = (await first.json<{ avatarKey: string }>()).avatarKey;
    expect((await env.CONTENT.head('avatars/' + key))?.httpMetadata?.contentType).toBe('image/png');
    expect((await call('/v1/avatars/' + key)).headers.get('Content-Type')).toBe('image/png');
    expect((await call(b.path + '/account/avatar', { method: 'DELETE', token })).status).toBe(403);
    const second = await upload(png);
    const next = (await second.json<{ avatarKey: string }>()).avatarKey;
    expect(next).not.toBe(key);
    expect(await env.CONTENT.head('avatars/' + key)).toBeNull();
    expect((await call(path, { method: 'DELETE', token })).status).toBe(204);
    expect((await call('/v1/avatars/' + next)).status).toBe(404);
    expect(await env.CONTENT.head('avatars/' + next)).toBeNull();
  });
  it('holds images for review, enforces the site allowance, and retires inaccessible objects', async () => {
    const a = await site(),
      b = await site();
    const editPolicy = (limit: number) =>
      call('/v1/admin/sites/' + a.key + '/policy', {
        method: 'PUT',
        cookie: owner,
        origin,
        json: { imagesPerSite: limit },
      });
    expect((await editPolicy(1)).status).toBe(200);
    const image = { png: btoa(String.fromCharCode(...png)), description: 'A red flower' };
    const create = (picture: typeof image) =>
      call(a.path + '/comments', {
        method: 'POST',
        key: crypto.randomUUID(),
        json: {
          page: { key: 'photo' },
          content: { format: 'markdown', value: 'A garden observation' },
          client: { sdkVersion: 'test' },
          image: picture,
        },
      });
    expect((await create({ ...image, png: btoa('invalid image') })).status).toBe(400);
    const result = await create(image);
    expect(result.status).toBe(201);
    const { comment, guestToken, disposition } = await result.json<{
      comment: { id: string };
      guestToken: string;
      disposition: string;
    }>();
    expect(disposition).toBe('pending');
    const path = '/comments/' + comment.id + '/image',
      review = '/v1/admin' + path;
    expect((await call(a.path + path)).status).toBe(404);
    expect((await call(review, { cookie: readerSession, origin })).status).toBe(403);
    const reviewed = await call(review, { cookie: owner, origin });
    expect(reviewed.headers.get('Content-Type')).toBe('image/webp');
    const webp = new Uint8Array(await reviewed.arrayBuffer());
    expect(String.fromCharCode(...webp.subarray(8, 12))).toBe('WEBP');
    expect((await create(image)).status).toBe(409);
    const update = await call(a.path + '/comments/' + comment.id, {
      method: 'PATCH',
      token: guestToken,
      json: { version: 1, content: { format: 'markdown', value: 'Updated garden observation' } },
    });
    expect(update.status).toBe(200);
    expect((await call(a.path + path)).status).toBe(404);
    const moderate = (status: string, version: number) =>
      call('/v1/admin/comments/' + comment.id, {
        method: 'PATCH',
        cookie: owner,
        origin,
        json: { status, version },
      });
    expect((await moderate('published', 2)).status).toBe(200);
    const feed = await (
      await call(a.path + '/bootstrap?pageKey=photo&view=compact')
    ).json<{ threads: { roots: unknown[] } }>();
    expect(feed.threads.roots[0]).toMatchObject({ id: comment.id, imageWidth: 1, imageHeight: 1 });
    expect(new Uint8Array(await (await call(a.path + path)).arrayBuffer())).toEqual(webp);
    expect((await call(b.path + path)).status).toBe(404);
    const accountExport = async () =>
      (await call(a.path + '/account/export', { token: guestToken })).json<{
        comments: { image: { type: string; base64: string } }[];
      }>();
    expect((await accountExport()).comments[0]?.image).toMatchObject({
      type: 'image/webp',
      base64: btoa(String.fromCharCode(...webp)),
    });
    // Rows written before WebP adoption also exist in restored archives without object metadata.
    const previous = await env.DATA_00.prepare('select image_key from comments where id=?')
      .bind(comment.id)
      .first<string>('image_key');
    expect(previous).toMatch(/-webp$/);
    if (!previous) throw new Error('The published comment must have a stored image key');
    const legacy = previous.slice(0, -5);
    await env.CONTENT.put(legacy, png);
    await env.DATA_00.prepare(
      'update comments set image_key=?, image_width=null, image_height=null where id=?',
    )
      .bind(legacy, comment.id)
      .run();
    const old = await call(a.path + path);
    expect(old.headers.get('Content-Type')).toBe('image/png');
    expect(new Uint8Array(await old.arrayBuffer())).toEqual(png);
    expect((await call(review, { cookie: owner, origin })).headers.get('Content-Type')).toBe(
      'image/png',
    );
    expect((await accountExport()).comments[0]?.image).toMatchObject({
      type: 'image/png',
      base64: image.png,
    });
    expect((await moderate('rejected', 3)).status).toBe(200);
    expect((await call(a.path + path)).status).toBe(404);
    expect((await call(review, { cookie: owner, origin })).status).toBe(404);
    expect((await create(image)).status).toBe(201);
  });

  it('accepts a binary JPEG, replays across multipart boundaries and validates the complete upload', async () => {
    const a = await site();
    const photo = await (
      await env.IMAGES.input(new Blob([png]).stream() as ReadableStream<Uint8Array>).output({
        format: 'image/jpeg',
      })
    )
      .response()
      .blob();
    const payload = {
      page: { key: 'upload' },
      content: { format: 'markdown', value: 'Photo' },
      client: { sdkVersion: 'test' },
    };
    const key = crypto.randomUUID();
    const upload = async (file: Blob, description: string, extraField = false) => {
      const form = new FormData();
      form.set('image', file, 'photo');
      form.set('comment', JSON.stringify(payload));
      form.set('description', description);
      if (extraField) form.append('description', 'duplicate');
      const encoded = new Response(form);
      return call(a.path + '/comments', {
        method: 'POST',
        key,
        body: await encoded.blob(),
        type: (encoded.headers.get('Content-Type') ?? '').replace(
          'multipart/form-data',
          'multipart/mixed',
        ),
      });
    };
    expect((await upload(photo, '')).status).toBe(400);
    expect((await upload(photo, 'flower', true)).status).toBe(400);
    const created = await upload(photo, '花');
    expect(created.status).toBe(201);
    const entry = await created.json<{ disposition: string; comment: { id: string } }>();
    expect(entry.disposition).toBe('pending');
    expect(await (await upload(photo, '花')).json()).toEqual(entry);
    expect((await upload(photo, 'garden')).status).toBe(409);
    expect((await upload(new Blob([png]), '花')).status).toBe(409);
    const review = await call('/v1/admin/comments/' + entry.comment.id + '/image', {
      cookie: owner,
      origin,
    });
    expect(review.headers.get('Content-Type')).toBe('image/webp');
    const maintenance = { ...config, MAINTENANCE_MODE: '1', BACKUP_KEY: btoa('k'.repeat(32)) };
    const backup = await call(
      '/v1/admin/backups',
      { method: 'POST', cookie: owner, origin },
      maintenance,
    );
    expect(backup.status).toBe(201);
    const { id } = await backup.json<{ id: string }>();
    const archive = await call('/v1/admin/backups/' + id, { cookie: owner, origin }, maintenance);
    // The importer recognizes the WebP key, then checks that its target is empty.
    const restore = await call(
      '/v1/admin/restore',
      {
        method: 'POST',
        cookie: owner,
        origin,
        body: await archive.arrayBuffer(),
      },
      maintenance,
    );
    expect(await restore.json()).toMatchObject({ code: 'restore_requires_empty_target' });
    expect(
      (
        await call(a.path + '/comments', {
          method: 'POST',
          key,
          type: 'multipart/mixed; boundary=Test',
          body: 'x',
          length: String(17 * 1024 ** 2),
        })
      ).status,
    ).toBe(413);
  });

  it('routes nested replies to their addressed recipient and scopes receipts to the inbox owner', async () => {
    const a = await site(),
      cookie = readerSession,
      token = await connect(a.key, cookie);
    const root = await created(await post(a.path, 'Root'));
    const child = await created(
      await post(a.path, 'Nested recipient', { token, parentId: root.comment.id }),
    );
    await call(a.path + '/account', {
      method: 'PATCH',
      token,
      json: { name: 'Reader', notify: true },
    });
    const leaf = await created(
      await post(a.path, 'Addressed reply', {
        parentId: root.comment.id,
        replyToId: child.comment.id,
      }),
    );
    const inbox = a.path + '/account/replies';
    const items = async (t: string) =>
      (
        await (
          await call(inbox, { token: t })
        ).json<{ items: { id: string; read: boolean; url: string | null }[] }>()
      ).items;
    expect((await items(root.guestToken)).map((r) => r.id)).toEqual([child.comment.id]);
    expect(await items(token)).toEqual([
      expect.objectContaining({ id: leaf.comment.id, read: false, url: blog + '/article' }),
    ]);
    const read = inbox + '/' + leaf.comment.id + '/read';
    expect((await call(read, { token: root.guestToken, method: 'PUT' })).status).toBe(404);
    for (let i = 0; i < 2; i++)
      expect((await call(read, { token, method: 'PUT' })).status).toBe(204);
    expect((await items(token))[0]?.read).toBe(true);
    const sent: Mail[] = [];
    await env.DATA_00.prepare('update outbox_events set available_at=0 where aggregate_id=?')
      .bind(leaf.comment.id)
      .run();
    const delivery = {
      ...config,
      MAIL_PROVIDER: 'cloudflare',
      MAIL_FROM: 'notify@example.test',
      EMAIL: {
        send: (m: Mail) => {
          sent.push(m);
          return Promise.resolve({ id: 'local' });
        },
      },
    };
    await processOutbox(delivery);
    expect(sent.map((m) => m.to)).toEqual([readerEmail]);
    expect(sent[0]?.text).toContain(blog + '/article');
    const self = await created(
      await post(a.path, 'My own reply', { parentId: child.comment.id, token }),
    );
    expect((await items(token)).map((r) => r.id)).not.toContain(self.comment.id);
    const patch = (id: string, status: string) =>
      call('/v1/admin/comments/' + id, {
        method: 'PATCH',
        cookie: owner,
        origin,
        json: { status, version: 1 },
      });
    expect((await patch(root.comment.id, 'rejected')).status).toBe(200);
    expect(await items(token)).toEqual([]);
    expect((await post(a.path, 'Closed thread', { parentId: child.comment.id })).status).toBe(404);
    expect(
      (
        await call(a.path + '/comments/' + child.comment.id + '/vote', {
          method: 'PUT',
          token,
          json: { value: 'up' },
        })
      ).status,
    ).toBe(404);
    const edit = await call(a.path + '/comments/' + root.comment.id, {
      method: 'PATCH',
      token: root.guestToken,
      json: { content: { format: 'markdown', value: 'Corrected' }, version: 2 },
    });
    expect(edit.status).toBe(200);
    const publicRead = await (
      await call(a.path + '/bootstrap?pageKey=post')
    ).json<{ page: { commentCount: number } }>();
    expect(publicRead.page.commentCount).toBe(0);
    expect(
      (
        await call(a.path + '/comments/' + root.comment.id, {
          method: 'DELETE',
          token: root.guestToken,
        })
      ).status,
    ).toBe(204);
    expect(await items(token)).toEqual([]);
  });
});
