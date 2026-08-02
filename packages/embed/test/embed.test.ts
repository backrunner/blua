import {
  BLUA_COMMENTS_TAG,
  BLUA_DARK_THEME,
  BLUA_DEFAULT_THEME,
  BLUA_PREVIEW_COMMENTS,
  BLUA_THEME_TOKEN_NAMES,
  formatDraft,
} from '../src/index.js';
import { describe, expect, it } from 'vitest';

describe('@blua/embed SSR-safe contract', () => {
  it('can load its default entry without browser globals', () => {
    expect(BLUA_COMMENTS_TAG).toBe('blua-comments');
    expect(typeof globalThis.HTMLElement).toBe('undefined');
  });

  it('publishes stable, namespaced theme tokens', () => {
    expect(BLUA_THEME_TOKEN_NAMES.length).toBeGreaterThan(10);
    expect(BLUA_THEME_TOKEN_NAMES.every((name) => name.startsWith('--blua-'))).toBe(true);
    expect(BLUA_DEFAULT_THEME['--blua-radius-card']).toBe('18px');
  });

  it('ships a dark theme with the same token keys as the light theme', () => {
    expect(Object.keys(BLUA_DARK_THEME).sort()).toEqual(Object.keys(BLUA_DEFAULT_THEME).sort());
    expect(BLUA_DARK_THEME['--blua-color-primary']).not.toBe(
      BLUA_DEFAULT_THEME['--blua-color-primary'],
    );
  });

  it('ships nested, identity-safe preview data', () => {
    expect(BLUA_PREVIEW_COMMENTS).toHaveLength(4);
    expect(BLUA_PREVIEW_COMMENTS[0]?.replies.length).toBeGreaterThan(0);
    const tombstone = BLUA_PREVIEW_COMMENTS.find((comment) => comment.status === 'deleted');
    expect(tombstone?.html).toBe('');
    expect(tombstone?.replies.length).toBeGreaterThan(0);
    const replyToReply = BLUA_PREVIEW_COMMENTS[0]?.replies.find((reply) => reply.depth === 2);
    expect(replyToReply?.replyToId).toBe('comment-noah');
    expect(JSON.stringify(BLUA_PREVIEW_COMMENTS)).not.toContain('email');
  });
});

describe('formatDraft', () => {
  it('wraps a selected phrase without losing surrounding text', () => {
    expect(formatDraft('Make this clear', 5, 9, 'bold')).toEqual({
      value: 'Make **this** clear',
      selectionStart: 7,
      selectionEnd: 11,
    });
  });

  it('wraps inline code with backticks', () => {
    expect(formatDraft('run this command', 4, 8, 'code')).toEqual({
      value: 'run `this` command',
      selectionStart: 5,
      selectionEnd: 9,
    });
  });

  it('selects the URL placeholder when inserting a link', () => {
    expect(formatDraft('Read Blua', 5, 9, 'link')).toEqual({
      value: 'Read [Blua](https://)',
      selectionStart: 12,
      selectionEnd: 20,
    });
  });
});
