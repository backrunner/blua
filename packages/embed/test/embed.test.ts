import {
  BLUA_COMMENTS_TAG,
  BLUA_DARK_THEME,
  BLUA_DEFAULT_THEME,
  BLUA_PREVIEW_COMMENTS,
  BLUA_THEME_TOKEN_NAMES,
  connectBluaFrame,
  createBluaFrameUrl,
  formatDraft,
} from '../src/index.js';
import { attributes } from '../src/adapters/props.js';
import { describe, expect, it, vi } from 'vitest';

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

  it('builds iframe URLs in SSR with lossless article keys and CSS literals', () => {
    const key = '/文档?release=1&tab=#examples';
    const url = new URL(
      createBluaFrameUrl({
        endpoint: 'https://comments.example.org/',
        siteKey: 'blog',
        pageKey: key,
        locale: 'zh',
        theme: 'dark',
        themeTokens: { '--blua-color-primary': '#1469ad' },
        plugins: ['callouts'],
        parentOrigin: 'https://blog.example.org',
      }),
    );
    expect(url.origin + url.pathname).toBe('https://comments.example.org/embed');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      siteKey: 'blog',
      pageKey: key,
      locale: 'zh',
      theme: 'dark',
      '--blua-color-primary': '#1469ad',
      plugins: 'callouts',
      parentOrigin: 'https://blog.example.org',
    });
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

describe('adapter attributes and iframe bridge', () => {
  it('omits undefined optional attributes so framework adapters never serialize undefined strings', () => {
    expect(
      attributes({
        endpoint: 'https://comments.example.org',
        siteKey: 'blog',
        pageKey: '/hello',
      }),
    ).toEqual({
      endpoint: 'https://comments.example.org',
      'site-key': 'blog',
      'page-key': '/hello',
    });

    expect(
      attributes({
        endpoint: 'https://comments.example.org',
        siteKey: 'blog',
        pageKey: '/hello',
        locale: 'zh',
        theme: 'dark',
      }),
    ).toEqual({
      endpoint: 'https://comments.example.org',
      'site-key': 'blog',
      'page-key': '/hello',
      locale: 'zh',
      theme: 'dark',
    });
  });

  it('ignores unresolvable about:blank iframe URLs and dampens rapid 2-state resize oscillation', () => {
    const hostTarget = new EventTarget();
    const frameTarget = new EventTarget();
    const contentWindow = { postMessage: vi.fn() };
    const style = { height: '' };
    const ownerDocument = {
      baseURI: 'about:blank',
      defaultView: Object.assign(hostTarget, {
        document: { readyState: 'complete' },
      }),
    };
    const mockFrame = Object.assign(frameTarget, {
      src: '',
      clientWidth: 600,
      contentWindow,
      style,
      ownerDocument,
    });

    const disconnect = connectBluaFrame(mockFrame as unknown as HTMLIFrameElement);
    expect(contentWindow.postMessage).not.toHaveBeenCalled();

    mockFrame.src = 'https://comments.example.org/embed?siteKey=blog&pageKey=%2Fhello';
    ownerDocument.baseURI = 'https://blog.example.org/hello';
    const sendResize = (height: number) => {
      hostTarget.dispatchEvent(
        Object.assign(new Event('message'), {
          source: contentWindow,
          origin: 'https://comments.example.org',
          data: { type: 'blua:resize', height },
        }),
      );
    };

    sendResize(500);
    expect(style.height).toBe('500px');

    mockFrame.clientWidth = 585;
    sendResize(520);
    expect(style.height).toBe('520px');

    mockFrame.clientWidth = 600;
    sendResize(500);
    expect(style.height).toBe('520px');

    disconnect();
  });
});
