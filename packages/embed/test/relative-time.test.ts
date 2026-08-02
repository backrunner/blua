import { formatRelativeTime } from '../src/index.js';
import { describe, expect, it } from 'vitest';

describe('formatRelativeTime', () => {
  it('formats seconds-old timestamps as just now / seconds ago', () => {
    const iso = new Date(Date.now() - 10_000).toISOString();

    expect(formatRelativeTime(iso, 'en')).toMatch(/now|second/i);
  });

  it('formats minute and hour deltas', () => {
    expect(formatRelativeTime(new Date(Date.now() - 5 * 60_000).toISOString(), 'en')).toContain(
      'minute',
    );
    expect(formatRelativeTime(new Date(Date.now() - 3 * 3_600_000).toISOString(), 'en')).toContain(
      'hour',
    );
  });

  it('formats day and month deltas', () => {
    expect(formatRelativeTime(new Date(Date.now() - 2 * 86_400_000).toISOString(), 'en')).toMatch(
      /day/,
    );
    expect(formatRelativeTime(new Date(Date.now() - 45 * 86_400_000).toISOString(), 'en')).toMatch(
      /month/,
    );
  });

  it('formats future timestamps', () => {
    expect(formatRelativeTime(new Date(Date.now() + 3_600_000).toISOString(), 'en')).toMatch(
      /hour/,
    );
  });

  it('returns an empty string for unparseable input', () => {
    expect(formatRelativeTime('not-a-date')).toBe('');
  });
});
