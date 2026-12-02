export const COMMENT_IMAGE_SOURCE_BYTES = 16 * 1024 * 1024;
export const COMMENT_IMAGE_SOURCE_PIXELS = 50_000_000;
export const COMMENT_IMAGE_MAX_EDGE = 1600;
export const COMMENT_IMAGE_STORED_BYTES = 768 * 1024;
export const COMMENT_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export function commentImageMime(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v)) return 'image/png';
  if (
    String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF' &&
    String.fromCharCode(...bytes.subarray(8, 12)) === 'WEBP'
  )
    return 'image/webp';
  return null;
}
