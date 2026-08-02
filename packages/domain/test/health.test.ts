import { describe, expect, it } from 'vitest';

import { summarizeReadiness } from '../src/index.js';

describe('summarizeReadiness', () => {
  it('degrades when any dependency probe fails', () => {
    const result = summarizeReadiness([
      { name: 'control', ok: true },
      { name: 'data', ok: false },
    ]);

    expect(result.status).toBe('degraded');
  });

  it('is healthy for an empty or all-green probe set', () => {
    expect(summarizeReadiness([]).status).toBe('ok');
    expect(summarizeReadiness([{ name: 'control', ok: true }]).status).toBe('ok');
  });
});
