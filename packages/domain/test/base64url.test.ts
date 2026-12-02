import { describe, expect, it } from 'vitest';

import { base64UrlToBytes } from '../src/base64url.js';

describe('unpadded base64url', () => {
  it('decodes complete and partial final groups', () => {
    for (const [encoded, plain] of [
      ['Zg', 'f'],
      ['Zm8', 'fo'],
      ['Zm9v', 'foo'],
    ] as const) {
      expect(base64UrlToBytes(encoded)).toEqual(new TextEncoder().encode(plain));
    }
  });

  it('rejects incomplete groups and nonzero trailing bits', () => {
    for (const encoded of ['Z', 'Zh', 'Zm9']) {
      expect(base64UrlToBytes(encoded)).toBeNull();
    }
  });
});
