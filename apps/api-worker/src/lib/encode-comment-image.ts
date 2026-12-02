import {
  commentImageMime,
  COMMENT_IMAGE_MAX_EDGE,
  COMMENT_IMAGE_SOURCE_BYTES,
  COMMENT_IMAGE_SOURCE_PIXELS,
  COMMENT_IMAGE_STORED_BYTES,
} from '@blua/contracts/comment-media';
import { HTTPException } from 'hono/http-exception';

interface ImageSource {
  width: number;
  height: number;
  encode(edge: number, quality: number): Promise<Uint8Array<ArrayBuffer> | null>;
}

export type OpenCommentImage = (file: Blob, env: Env) => Promise<ImageSource | null>;

const openCloudflareImage: OpenCommentImage = async (file, env) => {
  const stream = () => file.stream() as ReadableStream<Uint8Array>;
  const info = await env.IMAGES.info(stream());
  if (!('width' in info)) return null;
  return {
    width: info.width,
    height: info.height,
    async encode(edge, quality) {
      const output = await env.IMAGES.input(stream())
        .transform({ fit: 'scale-down', width: edge, height: edge })
        .output({ format: 'image/webp', quality, anim: false });
      if (output.contentType() !== 'image/webp') return null;
      return new Uint8Array(await output.response().arrayBuffer());
    },
  };
};

const tag = (bytes: Uint8Array, offset: number) =>
  String.fromCharCode(...bytes.subarray(offset, offset + 4));

// Keep only the still raster and transparency. This also removes metadata
// when the provider returns an already-optimized input with EXIF or XMP.
function webpRaster(bytes: Uint8Array<ArrayBuffer>) {
  if (tag(bytes, 0) !== 'RIFF' || tag(bytes, 8) !== 'WEBP' || bytes.length < 20) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(4, true) !== bytes.length - 8) return null;
  const output = bytes.slice(0, 12);
  const parts = [output];
  let offset = 12,
    length = 12,
    width = 0,
    height = 0;
  while (offset < bytes.length) {
    if (offset + 8 > bytes.length) return null;
    const kind = tag(bytes, offset),
      start = offset + 8,
      size = view.getUint32(offset + 4, true);
    const end = start + size + (size % 2);
    if (end > bytes.length || kind === 'ANIM' || kind === 'ANMF') return null;
    if (kind === 'VP8X' || kind === 'ALPH' || kind === 'VP8 ' || kind === 'VP8L') {
      if (kind === 'VP8X') {
        if (size !== 10 || offset !== 12) return null;
        // The only optional feature retained in the container is alpha.
        bytes[start] = (bytes[start] ?? 0) & 0x10;
      } else if (kind === 'VP8 ') {
        if (
          width ||
          size < 10 ||
          view.getUint8(start + 3) !== 0x9d ||
          view.getUint16(start + 4) !== 0x012a
        )
          return null;
        width = view.getUint16(start + 6, true) & 0x3fff;
        height = view.getUint16(start + 8, true) & 0x3fff;
      } else if (kind === 'VP8L') {
        if (width || size < 5 || bytes[start] !== 0x2f) return null;
        const dimensions = view.getUint32(start + 1, true);
        width = (dimensions & 0x3fff) + 1;
        height = ((dimensions >>> 14) & 0x3fff) + 1;
      }
      const part = bytes.subarray(offset, end);
      parts.push(part);
      length += part.byteLength;
    }
    offset = end;
  }
  if (!width || !height || Math.max(width, height) > COMMENT_IMAGE_MAX_EDGE) return null;
  new DataView(output.buffer).setUint32(4, length - 8, true);
  const clean = new Uint8Array(length);
  let position = 0;
  for (const part of parts) {
    clean.set(part, position);
    position += part.byteLength;
  }
  return { bytes: clean, width, height };
}

export async function encodeCommentImage(
  file: Blob,
  env: Env,
  open: OpenCommentImage = openCloudflareImage,
) {
  if (
    !file.size ||
    file.size > COMMENT_IMAGE_SOURCE_BYTES ||
    !commentImageMime(new Uint8Array(await file.slice(0, 12).arrayBuffer()))
  )
    return null;
  try {
    const source = await open(file, env);
    if (
      !source ||
      source.width < 1 ||
      source.height < 1 ||
      source.width * source.height > COMMENT_IMAGE_SOURCE_PIXELS ||
      Math.max(source.width, source.height) > 12_000
    )
      return null;
    for (const [edge, quality] of [
      [COMMENT_IMAGE_MAX_EDGE, 80],
      [1200, 72],
      [800, 64],
      [512, 60],
    ] as const) {
      const encoded = await source.encode(edge, quality);
      if (!encoded) return null;
      if (encoded.byteLength > COMMENT_IMAGE_STORED_BYTES) continue;
      return webpRaster(encoded);
    }
    return null;
  } catch (error) {
    // These binding errors describe invalid or unsupported input. Operational
    // errors must remain distinguishable from a reader choosing a bad file.
    if (error instanceof Error) {
      const code = Number(
        'code' in error ? error.code : /^IMAGES_\w+_ERROR (\d+):/.exec(error.message)?.[1],
      );
      if ([9412, 9413, 9516, 9520, 9523].includes(code)) return null;
      if (code === 9422)
        throw new HTTPException(503, {
          res: Response.json({ code: 'image_processing_unavailable' }, { status: 503 }),
        });
    }
    throw error;
  }
}
