import { sha256Hex } from './hash.js';
export async function writeCommentObject(
  env: Env,
  actor: string,
  content: string | Uint8Array<ArrayBuffer>,
) {
  const key = 'bodies/' + (await sha256Hex(actor)) + '-' + crypto.randomUUID();
  await env.CONTENT.put(key, content, {
    httpMetadata: {
      contentType: typeof content === 'string' ? 'text/markdown; charset=utf-8' : 'image/png',
    },
  });
  return key;
}
export async function readBody(env: Env, key: string | null, legacy: string) {
  if (!key) return legacy;
  const object = await env.CONTENT.get(key);
  if (!object) throw new Error('Missing comment content');
  return new TextDecoder().decode(await object.arrayBuffer());
}
export async function eraseBodies(env: Env, actor: string) {
  const prefix = 'bodies/' + (await sha256Hex(actor)) + '-';
  let cursor: string | undefined;
  do {
    const page = await env.CONTENT.list({ prefix, ...(cursor ? { cursor } : {}) });
    for (const object of page.objects) await env.CONTENT.delete(object.key);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
}
