import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { COMMENT_IMAGE_STORED_BYTES } from '@blua/contracts/comment-media';
import { encodeCommentImage } from '../../api-worker/src/lib/encode-comment-image.js';
import { openPrivateCommentImage } from '../src/comment-image.js';

const bindings = {} as Env;
const file = (data: Uint8Array) => new Blob([new Uint8Array(data)]);
const raster = (width: number, height: number) =>
  sharp({
    create: { width, height, channels: 4, background: { r: 34, g: 128, b: 144, alpha: 0.4 } },
  });

describe('private comment image conversion', () => {
  it('accepts a large JPEG, applies camera orientation and removes its metadata', async () => {
    const jpeg = await sharp(randomBytes(2100 * 1050 * 3), {
      raw: { width: 2100, height: 1050, channels: 3 },
    })
      .withMetadata({ orientation: 6 })
      .jpeg({ quality: 96 })
      .toBuffer();
    expect(jpeg.byteLength).toBeGreaterThan(256 * 1024);
    const result = await encodeCommentImage(file(jpeg), bindings, openPrivateCommentImage);
    assert.ok(result);
    expect(result.bytes.length).toBeLessThanOrEqual(COMMENT_IMAGE_STORED_BYTES);
    const meta = await sharp(result.bytes).metadata();
    expect(meta).toMatchObject({ format: 'webp', width: 800, height: 1600 });
    expect(meta.exif).toBeUndefined();
    expect(meta.icc).toBeUndefined();
    expect([result.width, result.height]).toEqual([meta.width, meta.height]);
  });

  it('preserves alpha on small WebPs and retries oversized output at a smaller size', async () => {
    const image = file(await raster(320, 180).webp().toBuffer());
    const calls: number[] = [];
    const result = await encodeCommentImage(image, bindings, async () => {
      const source = await openPrivateCommentImage(image, bindings);
      assert.ok(source);
      return {
        ...source,
        encode(edge, quality) {
          calls.push(edge);
          return calls.length === 1
            ? Promise.resolve(new Uint8Array(COMMENT_IMAGE_STORED_BYTES + 1))
            : source.encode(edge, quality);
        },
      };
    });
    expect(calls).toEqual([1600, 1200]);
    assert.ok(result);
    expect(await sharp(result.bytes).metadata()).toMatchObject({
      format: 'webp',
      width: 320,
      height: 180,
      hasAlpha: true,
    });
  });

  it('rejects oversized dimensions and corrupt inputs before storage', async () => {
    const wide = file(await raster(12001, 1).png().toBuffer());
    expect(await encodeCommentImage(wide, bindings, openPrivateCommentImage)).toBeNull();
    expect(
      await encodeCommentImage(
        file(new Uint8Array([255, 216, 255])),
        bindings,
        openPrivateCommentImage,
      ),
    ).toBeNull();
    const png = file(await raster(1, 1).png().toBuffer());
    expect(
      await encodeCommentImage(png, bindings, () =>
        Promise.resolve({
          width: 10000,
          height: 5001,
          encode: () => {
            throw new Error('Unexpected decode');
          },
        }),
      ),
    ).toBeNull();
  });
});
