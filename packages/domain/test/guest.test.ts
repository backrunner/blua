import { describe, expect, it } from 'vitest';

import { generateGuestToken, guestActorFingerprint, hashGuestToken } from '../src/index.js';

describe('guest identity helpers', () => {
  it('generates 32-byte base64url tokens', () => {
    const token = generateGuestToken();

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(generateGuestToken()).not.toBe(token);
  });

  it('hashes tokens deterministically to hex SHA-256', async () => {
    const token = generateGuestToken();

    const first = await hashGuestToken(token);
    const second = await hashGuestToken(token);

    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(second).toBe(first);
    await expect(hashGuestToken('different-token')).resolves.not.toBe(first);
  });

  it('builds site-documented guest fingerprints', () => {
    expect(guestActorFingerprint('actor_1', 'site_1')).toBe('guest:actor_1');
  });
});
