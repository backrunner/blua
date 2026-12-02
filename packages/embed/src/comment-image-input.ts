import { COMMENT_IMAGE_SOURCE_BYTES, commentImageMime } from '@blua/contracts/comment-media';

export const commentImageHint =
  'JPEG, PNG or WebP. Up to 16 MiB, 50 megapixels and 12,000 pixels per side.';

export async function validateCommentImageInput(input: HTMLInputElement, message: string) {
  const file = input.files?.[0];
  let valid = !file;
  if (file && file.size > 0 && file.size <= COMMENT_IMAGE_SOURCE_BYTES) {
    try {
      valid = Boolean(commentImageMime(new Uint8Array(await file.slice(0, 12).arrayBuffer())));
    } catch {
      valid = false;
    }
  }
  if (file !== input.files?.[0]) return false;
  input.setCustomValidity(valid ? '' : message);
  input.setAttribute('aria-invalid', String(!valid));
  return valid;
}
