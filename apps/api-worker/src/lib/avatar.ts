// Bound decoded raster size before accepting a PNG. Retain only the chunks
// required to display a static image, so uploaded text, EXIF and profiles
// never become publicly downloadable objects.
import { HTTPException } from 'hono/http-exception';
import { AVATAR_BYTES, readLimitedBody } from './request-body.js';

export async function readAvatar(request: Request) {
  if (request.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'image/png')
    throw new HTTPException(415, { res: Response.json({ code: 'png_required' }, { status: 415 }) });
  return sanitizePng(await readLimitedBody(request, AVATAR_BYTES));
}

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  let code = n;
  for (let bit = 0; bit < 8; bit++) code = (code >>> 1) ^ (code & 1 ? 0xedb88320 : 0);
  return code >>> 0;
});
const signature = [137, 80, 78, 71, 13, 10, 26, 10];
const channels: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const depths: Record<number, number[]> = {
  0: [1, 2, 4, 8, 16],
  2: [8, 16],
  3: [1, 2, 4, 8],
  4: [8, 16],
  6: [8, 16],
};
const passes = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
] as const;

export async function sanitizePng(
  bytes: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer> | null> {
  if (
    bytes.length < 57 ||
    bytes.length > AVATAR_BYTES ||
    !signature.every((b, i) => bytes[i] === b)
  )
    return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16),
    height = view.getUint32(20),
    depth = view.getUint8(24),
    color = view.getUint8(25);
  if (
    width < 1 ||
    height < 1 ||
    width > 512 ||
    height > 512 ||
    !depths[color]?.includes(depth) ||
    bytes[26] !== 0 ||
    bytes[27] !== 0 ||
    (bytes[28] ?? 2) > 1
  )
    return null;
  const parts: Uint8Array<ArrayBuffer>[] = [bytes.subarray(0, 8)];
  const data: Uint8Array<ArrayBuffer>[] = [];
  let palette = 0,
    transparent = false,
    ended = false,
    offset = 8;
  while (offset + 12 <= bytes.length) {
    const size = view.getUint32(offset),
      end = offset + 12 + size;
    if (end > bytes.length) return null;
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    let crc = 0xffffffff;
    for (let i = offset + 4; i < end - 4; i++)
      crc = (crc >>> 8) ^ (crcTable[(crc ^ view.getUint8(i)) & 255] ?? 0);
    if (~crc >>> 0 !== view.getUint32(end - 4)) return null;
    if (offset === 8 && type !== 'IHDR') return null;
    if (type === 'acTL' || type === 'fcTL' || type === 'fdAT') return null;
    if (type === 'IHDR') {
      if (offset !== 8 || size !== 13) return null;
    } else if (type === 'PLTE') {
      if (
        palette ||
        data.length ||
        color === 0 ||
        color === 4 ||
        !size ||
        size % 3 ||
        size > 768 ||
        (color === 3 && size / 3 > 2 ** depth)
      )
        return null;
      palette = size / 3;
    } else if (type === 'tRNS') {
      if (
        transparent ||
        data.length ||
        !(
          (color === 0 && size === 2) ||
          (color === 2 && size === 6) ||
          (color === 3 && size > 0 && size <= palette)
        )
      )
        return null;
      transparent = true;
    } else if (type === 'IDAT') {
      if (color === 3 && !palette) return null;
      data.push(bytes.subarray(offset + 8, end - 4));
    } else if (type === 'IEND') {
      if (size || end !== bytes.length || !data.length) return null;
      ended = true;
    } else {
      if (!/^[a-z][a-zA-Z]{3}$/.test(type)) return null;
      offset = end;
      continue;
    }
    parts.push(bytes.subarray(offset, end));
    offset = end;
  }
  if (!ended) return null;
  const bits = depth * (channels[color] ?? 0);
  let expected = 0;
  const scanlines: number[] = [];
  for (const [x, y, dx, dy] of bytes[28] === 1 ? passes : [[0, 0, 1, 1] as const]) {
    const w = Math.ceil((width - x) / dx),
      h = Math.ceil((height - y) / dy);
    if (w > 0)
      for (let row = 0; row < h; row++) {
        scanlines.push(expected);
        expected += 1 + Math.ceil((w * bits) / 8);
      }
  }
  const reader = new Blob(data)
    .stream()
    .pipeThrough(new DecompressionStream('deflate'))
    .getReader();
  let decoded = 0,
    scanline = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const end = decoded + value.byteLength;
      if (end > expected) {
        await reader.cancel();
        return null;
      }
      for (;;) {
        const start = scanlines[scanline];
        if (start === undefined || start >= end) break;
        const filter = value[start - decoded];
        if (filter === undefined || filter > 4) {
          await reader.cancel();
          return null;
        }
        scanline++;
      }
      decoded = end;
    }
  } catch {
    return null;
  }
  if (decoded !== expected) return null;
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}
