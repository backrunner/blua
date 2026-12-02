import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { clientAddress, resolveOriginPath, trustedProxyAddresses } from '../src/client-address.js';
import { fileBucket } from '../src/objects.js';

describe('private client addresses', () => {
  it('uses the socket address with the default direct connection settings', () => {
    const direct = trustedProxyAddresses('');
    expect(clientAddress(direct, '::ffff:127.0.0.1', '192.0.2.8')).toBe('127.0.0.1');
    expect(clientAddress(direct, undefined, undefined)).toBeUndefined();
  });

  it('accepts one client address from an explicitly configured IPv4 or IPv6 proxy', () => {
    const trusted = trustedProxyAddresses('127.0.0.1, 2001:db8::1');
    expect(clientAddress(trusted, '::ffff:127.0.0.1', '2001:0db8:0:0:0:0:0:2')).toBe('2001:db8::2');
    expect(clientAddress(trusted, '2001:db8::1', '::ffff:192.0.2.1')).toBe('192.0.2.1');
    expect(clientAddress(trusted, '192.0.2.3', '192.0.2.9')).toBe('192.0.2.3');
  });

  it('uses the known peer when the proxy supplies no single valid address', () => {
    const trusted = trustedProxyAddresses('127.0.0.1');
    for (const value of [undefined, 'unknown', '192.0.2.8,192.0.2.9', ['192.0.2.8', '192.0.2.9']]) {
      expect(clientAddress(trusted, '127.0.0.1', value)).toBe('127.0.0.1');
    }
    expect(() => trustedProxyAddresses('proxy.example.org')).toThrow('TRUSTED_PROXY_IPS');
  });

  it('rejects authority-relative or malformed request targets without throwing', () => {
    expect(
      resolveOriginPath('/v1/sites/blog/comments?pageKey=1', 'https://comments.example.org'),
    ).toBe('/v1/sites/blog/comments');
    expect(resolveOriginPath(undefined, 'https://comments.example.org')).toBe('/');
    expect(resolveOriginPath('//evil.example/embed.js', 'https://comments.example.org')).toBeNull();
    expect(resolveOriginPath('//[::1', 'https://comments.example.org')).toBeNull();
    expect(
      resolveOriginPath('http://evil.example/embed.js', 'https://comments.example.org'),
    ).toBeNull();
    expect(resolveOriginPath('embed.js', 'https://comments.example.org')).toBeNull();
  });
});

describe('fileBucket', () => {
  it('validates single-slash prefixes and lists stored objects cleanly', async () => {
    const root = await mkdtemp(join(tmpdir(), 'blua-bucket-'));
    try {
      const bucket = fileBucket(root);
      await expect(bucket.list({ prefix: 'avatars/sub/extra' })).rejects.toThrow('Invalid prefix');

      await bucket.put('avatars/abc-123', 'img');
      await writeFile(join(root, 'avatars', 'abc-123.tmp'), 'partial');
      const listed = await bucket.list({ prefix: 'avatars/' });
      expect(listed.objects.map((entry) => entry.key)).toEqual(['avatars/abc-123']);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
