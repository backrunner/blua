import { describe, expect, it } from 'vitest';

import { decodeCursor, encodeCursor } from '../src/index.js';

const SECRET = 'cursor-secret';

describe('cursor codec', () => {
  it('round-trips a cursor position', async () => {
    const position = { sort: 'newest', lastCreatedAt: 1754000000000, lastId: 'cmt_123' };

    const token = await encodeCursor(position, SECRET);

    expect(token.split('.')).toHaveLength(2);
    await expect(decodeCursor(token, SECRET)).resolves.toEqual(position);
  });

  it('returns null when the payload is tampered with', async () => {
    const token = await encodeCursor({ sort: 'newest', lastCreatedAt: 1, lastId: 'a' }, SECRET);
    const [payload, signature] = token.split('.') as [string, string];
    const tamperedPayload = `${payload.slice(0, -1)}${payload.endsWith('A') ? 'B' : 'A'}`;

    await expect(decodeCursor(`${tamperedPayload}.${signature}`, SECRET)).resolves.toBeNull();
  });

  it('returns null when the signature is tampered with', async () => {
    const token = await encodeCursor({ sort: 'newest', lastCreatedAt: 1, lastId: 'a' }, SECRET);
    const [payload, signature] = token.split('.') as [string, string];
    const tamperedSignature = `${signature.slice(0, -1)}${signature.endsWith('A') ? 'B' : 'A'}`;

    await expect(decodeCursor(`${payload}.${tamperedSignature}`, SECRET)).resolves.toBeNull();
  });

  it('returns null for expired cursors', async () => {
    const token = await encodeCursor({ sort: 'newest', lastCreatedAt: 1, lastId: 'a' }, SECRET, {
      ttlMs: -1000,
    });

    await expect(decodeCursor(token, SECRET)).resolves.toBeNull();
  });

  it('returns null when decoded with the wrong secret', async () => {
    const token = await encodeCursor({ sort: 'newest', lastCreatedAt: 1, lastId: 'a' }, SECRET);

    await expect(decodeCursor(token, 'another-secret')).resolves.toBeNull();
  });

  it('returns null for malformed tokens', async () => {
    await expect(decodeCursor('not-a-cursor', SECRET)).resolves.toBeNull();
    await expect(decodeCursor('!!!.???', SECRET)).resolves.toBeNull();
    await expect(decodeCursor('a.b.c', SECRET)).resolves.toBeNull();
  });
});
