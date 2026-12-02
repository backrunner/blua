import { COMMENT_IMAGE_SOURCE_PIXELS } from '@blua/contracts/comment-media';
import type { OpenCommentImage } from '../../api-worker/src/lib/encode-comment-image.js';

export const openPrivateCommentImage: OpenCommentImage = async (file) => {
  const { default: sharp } = await import('sharp');
  const bytes = Buffer.from(await file.arrayBuffer());
  const input = sharp(bytes, { limitInputPixels: COMMENT_IMAGE_SOURCE_PIXELS, pages: 1 });
  try {
    const { width, height } = await input.metadata();
    return {
      width,
      height,
      async encode(edge, quality) {
        try {
          const output = await input
            .clone()
            .autoOrient()
            .resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true })
            .webp({ quality })
            .toBuffer();
          return new Uint8Array(output);
        } catch {
          return null;
        }
      },
    };
  } catch {
    return null;
  }
};
