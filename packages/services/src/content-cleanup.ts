// Sweep a bounded page of immutable bodies. A failed SQL write can leave an
// object without a reference. A full day of grace protects in-flight writes.
export async function sweepContent(db: Pick<D1Database, 'prepare'>, bucket: R2Bucket, now: number) {
  await sweepPrefix(db, bucket, now, 'bodies/');
  await sweepPrefix(db, bucket, now, 'avatars/');
}

async function sweepPrefix(
  db: Pick<D1Database, 'prepare'>,
  bucket: R2Bucket,
  now: number,
  prefix: 'bodies/' | 'avatars/',
) {
  const avatars = prefix === 'avatars/';
  const stateKey = avatars ? 'maintenance/avatar-sweep' : 'maintenance/body-sweep';
  let state: { cursor?: string; after?: number } | null;
  try {
    state =
      (await (await bucket.get(stateKey))?.json<{ cursor?: string; after?: number }>()) ?? null;
  } catch {
    state = null;
  }
  if (state?.after && state.after > now) return;
  let page: R2Objects;
  try {
    page = await bucket.list({
      prefix,
      limit: 50,
      ...(state?.cursor ? { cursor: state.cursor } : {}),
    });
  } catch (error) {
    if (!state?.cursor) throw error;
    page = await bucket.list({ prefix, limit: 50 });
  }
  for (const item of page.objects) {
    if (item.uploaded.getTime() > now - 86400000) continue;
    const live = await db
      .prepare(
        avatars
          ? 'select id from site_actors where avatar_key=? limit 1'
          : 'select id from comments where content_key=? or image_key=? limit 1',
      )
      .bind(...(avatars ? [item.key.slice(prefix.length)] : [item.key, item.key]))
      .first();
    if (!live) await bucket.delete(item.key);
  }
  await bucket.put(
    stateKey,
    JSON.stringify(page.truncated ? { cursor: page.cursor } : { after: now + 3600000 }),
  );
}
