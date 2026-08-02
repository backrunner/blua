import { describe, expect, it } from 'vitest';

import {
  API_SECURITY_HEADERS,
  applyApiSecurityHeaders,
  classifyError,
  createRequestId,
  isTrustedRequestId,
  resolveRequestId,
} from '../src/index.js';

describe('request IDs', () => {
  it('keeps a bounded trusted request ID', () => {
    const headers = new Headers({ 'X-Request-ID': 'req_1234567890abcdef' });
    expect(resolveRequestId(headers)).toBe('req_1234567890abcdef');
  });

  it('replaces invalid input with cryptographic randomness', () => {
    const requestId = resolveRequestId(
      new Headers({ 'X-Request-ID': 'trace-attacker-controlled' }),
    );
    expect(isTrustedRequestId(requestId)).toBe(true);
    expect(requestId).not.toContain('attacker');
  });

  it('creates a request ID without requiring request headers', () => {
    expect(isTrustedRequestId(createRequestId())).toBe(true);
  });
});

describe('safe HTTP and error primitives', () => {
  it('sets every API security header', () => {
    const headers = new Headers();
    applyApiSecurityHeaders(headers);

    for (const [name, value] of Object.entries(API_SECURITY_HEADERS)) {
      expect(headers.get(name)).toBe(value);
    }
  });

  it('classifies errors without exposing their message', () => {
    expect(classifyError(new TypeError('secret-bearing message'))).toBe('TypeError');
  });
});
