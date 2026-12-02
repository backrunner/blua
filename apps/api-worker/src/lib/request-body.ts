import { HTTPException } from 'hono/http-exception';

export const ARCHIVE_BYTES = 32 * 1024 * 1024;
export const AVATAR_BYTES = 256 * 1024;

export async function readLimitedBody(request: Request, limit: number) {
  const tooLarge = () =>
    new HTTPException(413, { res: Response.json({ code: 'payload_too_large' }, { status: 413 }) });
  const length = request.headers.get('Content-Length');
  if (length !== null && Number(length) > limit) throw tooLarge();
  const reader: ReadableStreamDefaultReader<Uint8Array> | undefined = request.body?.getReader();
  if (!reader) return new Uint8Array(0);
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        void reader.cancel().catch(() => undefined);
        throw tooLarge();
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }
  return bytes;
}
