import { describe, expect, it } from 'vitest';

import { fixedWindowDecision } from '../src/index.js';

describe('fixedWindowDecision', () => {
  it('allows requests at or below the limit', () => {
    expect(fixedWindowDecision({ count: 1, limit: 10 }).allowed).toBe(true);
    expect(fixedWindowDecision({ count: 10, limit: 10 }).allowed).toBe(true);
  });

  it('rejects requests past the limit', () => {
    expect(fixedWindowDecision({ count: 11, limit: 10 }).allowed).toBe(false);
  });

  it('reports the seconds until the window resets', () => {
    const nowMs = (120 + 15) * 1000; // 15s into a 60s window
    const decision = fixedWindowDecision({ count: 11, limit: 10, nowMs, windowSeconds: 60 });

    expect(decision.retryAfterSeconds).toBe(45);
  });

  it('never reports a zero retry delay', () => {
    const nowMs = 120 * 1000; // exactly on a window boundary
    const decision = fixedWindowDecision({ count: 99, limit: 10, nowMs, windowSeconds: 60 });

    expect(decision.retryAfterSeconds).toBe(60);
  });
});
