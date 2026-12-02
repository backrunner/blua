import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// Run against an operator-owned test instance. Every run creates a distinct
// site and a synthetic guest. It never takes ownership of existing records.
const origin = process.env.BLUA_TEST_ORIGIN;
if (!origin || !process.env.BLUA_TEST_EMAIL || !process.env.BLUA_TEST_PASSWORD)
  throw new Error('Set BLUA_TEST_ORIGIN, BLUA_TEST_EMAIL and BLUA_TEST_PASSWORD');
async function call(path, method = 'GET', body, headers = {}) {
  const response = await fetch(new URL(path, origin), {
    method,
    headers: {
      Origin: origin,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return response;
}
async function json(response, status) {
  assert.equal(response.status, status, JSON.stringify(await response.clone().json()));
  return response.json();
}
await json(await call('/v1/health/storage'), 200);
await json(await call('/v1/admin/sites'), 403);
const login = await call('/api/auth/sign-in/email', 'POST', {
  email: process.env.BLUA_TEST_EMAIL,
  password: process.env.BLUA_TEST_PASSWORD,
});
assert.equal(login.status, 200);
const session = {
  Cookie: login.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; '),
};
const signup = await call('/api/auth/sign-up/email', 'POST', {
  email: 'fixture@example.invalid',
  password: randomUUID(),
  name: 'Fixture',
});
assert.ok(signup.status >= 400);
const key = 'fixture_' + randomUUID(),
  site = '/v1/sites/' + key,
  admin = '/v1/admin';
await json(
  await call(
    admin + '/sites',
    'POST',
    { key, name: 'Integration fixture', origins: [origin] },
    session,
  ),
  201,
);
await json(
  await call(admin + '/sites/' + key + '/policy', 'PUT', { moderation: 'manual' }, session),
  200,
);
const payload = {
  page: { key: '/hello', title: 'Fixture' },
  content: { format: 'markdown', value: 'Integration **comment**' },
  author: { displayName: 'Reader' },
  client: { sdkVersion: 'integration' },
};
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMQMgn7DwAClAGcHVtGXwAAAABJRU5ErkJggg==',
  'base64',
);
const firstPost = {
  ...payload,
  image: { png: png.toString('base64'), description: 'A garden flower' },
};
const once = { 'Idempotency-Key': randomUUID() };
const created = await json(await call(site + '/comments', 'POST', firstPost, once), 201);
assert.equal(created.disposition, 'pending');
const commentImage = site + '/comments/' + created.comment.id + '/image';
assert.equal((await call(commentImage)).status, 404);
assert.equal((await call(admin + '/comments/' + created.comment.id + '/image')).status, 403);
const reviewed = await call(
  admin + '/comments/' + created.comment.id + '/image',
  'GET',
  undefined,
  session,
);
assert.equal(reviewed.headers.get('Content-Type'), 'image/webp');
const commentWebp = Buffer.from(await reviewed.arrayBuffer());
assert.equal(commentWebp.toString('ascii', 8, 12), 'WEBP');
assert.equal(
  (await json(await call(site + '/comments', 'POST', firstPost, once), 201)).comment.id,
  created.comment.id,
);
const guest = { 'Blua-Guest-Token': created.guestToken };
const bootstrap = () => call(site + '/bootstrap?pageKey=%2Fhello').then((r) => json(r, 200));
assert.equal((await bootstrap()).threads.roots.length, 0);
const query = () =>
  call(admin + '/comments?site=' + key + '&q=Integration', 'GET', undefined, session).then((r) =>
    json(r, 200),
  );
const [row] = (await query()).items;
await json(
  await call(
    admin + '/comments/' + row.id,
    'PATCH',
    { version: row.version, status: 'published' },
    session,
  ),
  200,
);
assert.equal((await bootstrap()).threads.roots[0].id, row.id);
assert.equal((await bootstrap()).threads.roots[0].imageDescription, 'A garden flower');
assert.deepEqual(Buffer.from(await (await call(commentImage)).arrayBuffer()), commentWebp);
await json(
  await call(admin + '/actors/' + row.actor_id + '/status', 'PUT', { status: 'blocked' }, session),
  200,
);
await json(await call(site + '/comments/' + row.id + '/vote', 'PUT', { value: 'up' }, guest), 403);
await json(
  await call(admin + '/actors/' + row.actor_id + '/status', 'PUT', { status: 'active' }, session),
  200,
);
await json(await call(site + '/comments/' + row.id + '/vote', 'PUT', { value: 'up' }, guest), 200);
await json(
  await call(site + '/account', 'PATCH', { name: 'Edited reader', notify: false }, guest),
  200,
);
assert.equal((await bootstrap()).threads.roots[0].author.name, 'Edited reader');
const image = await json(
  await fetch(origin + site + '/account/avatar', {
    method: 'PUT',
    headers: { ...guest, Origin: origin, 'Content-Type': 'image/png' },
    body: png,
  }),
  200,
);
assert.equal((await call('/v1/avatars/' + image.avatarKey)).status, 200);
assert.equal(
  (await json(await call(site + '/account/export', 'GET', undefined, guest), 200)).comments.length,
  1,
);
const connection = await json(
  await call('/v1/me/connect', 'POST', { siteKey: key, origin }, session),
  200,
);
assert.equal(
  (
    await json(
      await call(site + '/account', 'GET', undefined, { 'Blua-Guest-Token': connection.token }),
      200,
    )
  ).registered,
  true,
);
const exported = await json(await call(site + '/account/export', 'GET', undefined, guest), 200);
assert.equal(exported.comments[0].source_markdown, payload.content.value);
assert.equal(exported.profile.avatar.base64, png.toString('base64'));
assert.equal(exported.comments[0].image.type, 'image/webp');
assert.equal(exported.comments[0].image.base64, commentWebp.toString('base64'));
const original = await json(
  await call(site + '/comments/' + row.id + '/source', 'GET', undefined, guest),
  200,
);
assert.equal(original.markdown, payload.content.value);
assert.equal((await call(site + '/comments/' + row.id + '/source')).status, 403);
const inbox = (identity) =>
  call(site + '/account/replies', 'GET', undefined, identity).then((response) =>
    json(response, 200),
  );
const publish = (id) =>
  call(admin + '/comments/' + id, 'PATCH', { version: 1, status: 'published' }, session).then(
    (response) => json(response, 200),
  );
const createReply = (content, target) =>
  call(
    site + '/comments',
    'POST',
    {
      ...payload,
      parentId: row.id,
      replyToId: target,
      content: { format: 'markdown', value: content },
    },
    { 'Idempotency-Key': randomUUID() },
  ).then((response) => json(response, 201));
const child = await createReply('Reply to the author', row.id);
assert.equal((await inbox(guest)).items.length, 0);
await publish(child.comment.id);
const childOwner = { 'Blua-Guest-Token': child.guestToken };
const addressed = await createReply('Reply to the second reader', child.comment.id);
await publish(addressed.comment.id);
assert.deepEqual(
  (await inbox(guest)).items.map((item) => item.id),
  [child.comment.id],
);
assert.deepEqual(
  (await inbox(childOwner)).items.map((item) => item.id),
  [addressed.comment.id],
);
const receipt = site + '/account/replies/' + addressed.comment.id + '/read';
assert.equal((await call(receipt, 'PUT', undefined, guest)).status, 404);
assert.equal((await call(receipt, 'PUT', undefined, childOwner)).status, 204);
assert.equal((await inbox(childOwner)).items[0].read, true);
const state = await json(
  await call(site + '/account/comment-state', 'POST', { ids: [row.id] }, guest),
  200,
);
assert.deepEqual(state.items, [{ id: row.id, own: true, vote: 'up' }]);
const newReaders = await Promise.all(
  Array.from({ length: 6 }, (_, i) =>
    call(
      site + '/comments',
      'POST',
      { ...payload, page: { key: '/vote-fixture' }, author: { displayName: 'Voter ' + i } },
      { 'Idempotency-Key': randomUUID() },
    ).then((response) => json(response, 201)),
  ),
);
const voters = [child, addressed, ...newReaders];
const votePath = site + '/comments/' + row.id + '/vote';
async function vote(reader, value) {
  const method = value ? 'PUT' : 'DELETE';
  await json(
    await call(votePath, method, value && { value }, { 'Blua-Guest-Token': reader.guestToken }),
    200,
  );
}
async function voteCounts() {
  const [root] = (await bootstrap()).threads.roots;
  return [root.upVotes, root.downVotes];
}
await Promise.all(voters.map((reader) => vote(reader, 'up')));
assert.deepEqual(await voteCounts(), [9, 0]);
await Promise.all(voters.map((reader, i) => vote(reader, i < 4 ? 'down' : undefined)));
assert.deepEqual(await voteCounts(), [1, 4]);
const ticket = await json(await call(site + '/account/erasure', 'POST', undefined, guest), 202);
await json(
  await call(admin + '/erasure/' + ticket.id + '/complete', 'POST', undefined, session),
  200,
);
assert.equal((await call('/v1/avatars/' + image.avatarKey)).status, 404);
assert.equal((await call(site + '/account', 'GET', undefined, guest)).status, 401);
assert.equal((await call(commentImage)).status, 404);
assert.equal((await bootstrap()).threads.roots[0].status, 'deleted');
console.log(
  'Passed storage, login, signup policy, admin guard, site provisioning, moderation, replay, actor bans, concurrent votes and withdrawals, nested reply routing and read receipts, profile, avatar, moderated comment images, export, site connection and erasure on ' +
    new URL(origin).host,
);
