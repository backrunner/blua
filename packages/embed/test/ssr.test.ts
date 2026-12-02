import {
  parseBootstrapScript,
  renderBluaCommentsSsr,
  serializeBluaBootstrap,
  type ApiBootstrapResponse,
} from '../src/index.js';
import { describe, expect, it } from 'vitest';

const bootstrap: ApiBootstrapResponse = {
  site: {
    key: 'pk_demo',
    name: 'Demo Blog',
    locale: 'en',
    configVersion: 1,
    features: { guestCommenting: true, voting: true },
  },
  page: {
    id: 'page_1',
    key: '/demo',
    title: 'Demo',
    canonicalUrl: null,
    status: 'active',
    commentCount: 2,
    rootCount: 2,
    lastCommentedAt: '2026-08-01T00:00:00.000Z',
  },
  threads: {
    roots: [
      {
        id: 'cmt_1',
        pageId: 'page_1',
        parentId: null,
        rootId: 'cmt_1',
        replyToId: null,
        depth: 0,
        author: { name: 'Ada <script>alert(1)</script>' },
        safeHtml: '<p>First</p>',
        plainText: 'First',
        status: 'published',
        upVotes: 1,
        downVotes: 0,
        replyCount: 0,
        createdAt: '2026-08-01T00:00:00.000Z',
        updatedAt: '2026-08-01T00:00:00.000Z',
      },
      {
        id: 'cmt_2',
        pageId: 'page_1',
        parentId: null,
        rootId: 'cmt_2',
        replyToId: null,
        depth: 0,
        author: { name: '' },
        safeHtml: '',
        plainText: '',
        status: 'deleted',
        upVotes: 0,
        downVotes: 0,
        replyCount: 1,
        createdAt: '2026-08-01T00:01:00.000Z',
        updatedAt: '2026-08-01T00:01:00.000Z',
      },
    ],
    repliesByRoot: {
      cmt_2: [
        {
          id: 'cmt_3',
          pageId: 'page_1',
          parentId: 'cmt_2',
          rootId: 'cmt_2',
          replyToId: 'cmt_2',
          depth: 1,
          author: { name: 'Grace' },
          safeHtml: '<p>Still here</p>',
          plainText: 'Still here',
          status: 'published',
          upVotes: 0,
          downVotes: 0,
          replyCount: 0,
          createdAt: '2026-08-01T00:02:00.000Z',
          updatedAt: '2026-08-01T00:02:00.000Z',
        },
      ],
    },
    nextCursor: null,
    totalRoots: 2,
  },
  serverTime: '2026-08-01T00:03:00.000Z',
};

describe('serializeBluaBootstrap', () => {
  it('escapes script breakouts and JS line separators', () => {
    const sneaky = '</script><script>x&y\u2028\u2029';
    const serialized = serializeBluaBootstrap({ note: sneaky });

    expect(serialized).not.toContain('</script>');
    expect(serialized).not.toContain('\u2028');
    expect(serialized).not.toContain('\u2029');
    expect(serialized).toContain('\\u003c/script\\u003e');
    expect(serialized).toContain('\\u2028');
    expect(serialized).toContain('\\u2029');
    expect(JSON.parse(serialized)).toEqual({ note: sneaky });
  });
});

describe('parseBootstrapScript', () => {
  it('round-trips a serialized bootstrap', () => {
    const parsed = parseBootstrapScript(serializeBluaBootstrap(bootstrap));

    expect(parsed?.site.key).toBe('pk_demo');
    expect(parsed?.threads.roots).toHaveLength(2);
  });

  it('returns null for malformed or unexpected payloads', () => {
    expect(parseBootstrapScript('not json')).toBeNull();
    expect(parseBootstrapScript('{"foo":1}')).toBeNull();
    expect(parseBootstrapScript('')).toBeNull();
  });
});

describe('renderBluaCommentsSsr', () => {
  const html = renderBluaCommentsSsr({
    endpoint: 'https://api.example.com',
    siteKey: 'pk_demo',
    pageKey: '/demo',
    pageTitle: 'Demo "Page"',
    bootstrap,
  });

  it('emits the element with escaped attributes and the payload script', () => {
    expect(html).toContain('<blua-comments endpoint="https://api.example.com"');
    expect(html).toContain('site-key="pk_demo"');
    expect(html).toContain('page-title="Demo &quot;Page&quot;"');
    expect(html).toContain('<script type="application/json" data-blua-bootstrap>');
    expect(html).not.toContain('</script><script>');
  });

  it('escapes author names in the static fallback', () => {
    expect(html).not.toContain('Ada <script>');
    expect(html).toContain('Ada &lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('keeps server-sanitized comment html and renders tombstones muted', () => {
    expect(html).toContain('<div class="blua-ssr-content"><p>First</p></div>');
    expect(html).toContain('blua-ssr-tombstone');
    expect(html).toContain('This comment was deleted.');
    // Tombstone replies stay in the tree.
    expect(html).toContain('<p>Still here</p>');
  });

  it('reserves bounded image space and still renders older images without dimensions', () => {
    const root = bootstrap.threads.roots[0];
    if (!root) throw new Error('Missing fixture');
    const markup = (dimensions: { imageWidth?: number; imageHeight?: number }) =>
      renderBluaCommentsSsr({
        endpoint: 'https://api.example.com',
        siteKey: 'pk_demo',
        pageKey: '/demo',
        bootstrap: {
          ...bootstrap,
          threads: {
            ...bootstrap.threads,
            roots: [{ ...root, imageDescription: 'Portrait', ...dimensions }],
          },
        },
      });
    expect(markup({ imageWidth: 120, imageHeight: 512 })).toContain(
      'loading="lazy" decoding="async" width="75" height="320"',
    );
    expect(markup({})).toMatch(/<img loading="lazy" decoding="async" style="[^"]*max-height:320px/);
  });

  it('includes time elements for every comment', () => {
    expect(html).toContain('<time datetime="2026-08-01T00:00:00.000Z">');
  });
});
