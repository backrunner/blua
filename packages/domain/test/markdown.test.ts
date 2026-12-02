import { describe, expect, it } from 'vitest';

import { MARKDOWN_RENDERER_VERSION, renderMarkdown } from '../src/index.js';

describe('renderMarkdown', () => {
  it('renders paragraphs split on blank lines and single-line breaks', () => {
    const { html } = renderMarkdown('first paragraph\nsecond line\n\nsecond paragraph');

    expect(html).toBe('<p>first paragraph<br>\nsecond line</p>\n<p>second paragraph</p>');
  });

  it('renders bold, italic, and inline code', () => {
    const { html } = renderMarkdown('**bold** and _italic_ and *also italic* and `code`');

    expect(html).toBe(
      '<p><strong>bold</strong> and <em>italic</em> and <em>also italic</em> and <code>code</code></p>',
    );
  });

  it('renders http(s) links with safe attributes', () => {
    const { html } = renderMarkdown('see [the docs](https://example.com/docs?a=1&b=2)');

    expect(html).toBe(
      '<p>see <a href="https://example.com/docs?a=1&amp;b=2" rel="nofollow ugc noopener" target="_blank">the docs</a></p>',
    );
  });

  it('renders blockquotes', () => {
    const { html } = renderMarkdown('> quoted line\n> second quoted line');

    expect(html).toBe('<blockquote><p>quoted line<br>\nsecond quoted line</p></blockquote>');
  });

  it('escapes raw HTML instead of emitting it', () => {
    const { html } = renderMarkdown('<script>alert(1)</script>');

    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('escapes attribute-breaking characters in text', () => {
    const { html } = renderMarkdown('"quoted" & <tagged> \'apostrophe\'');

    expect(html).toBe('<p>&quot;quoted&quot; &amp; &lt;tagged&gt; &#39;apostrophe&#39;</p>');
  });

  it('renders javascript: links as plain text', () => {
    const { html } = renderMarkdown('[click me](javascript:alert(1))');

    expect(html).not.toContain('<a');
    expect(html).toContain('[click me](javascript:alert(1))');
  });

  it('renders event handler injection attempts as inert text', () => {
    const { html } = renderMarkdown('<img src=x onerror=alert(1)>');

    expect(html).not.toContain('<img');
    expect(html).toBe('<p>&lt;img src=x onerror=alert(1)&gt;</p>');
  });

  it('does not render images, keeping the markup as literal text', () => {
    const { html } = renderMarkdown('![evil](https://example.com/x.png)');

    expect(html).not.toContain('<img');
    expect(html).toContain('![evil](');
  });

  it('handles nested emphasis inside bold', () => {
    const { html } = renderMarkdown('**bold _italic_**');

    expect(html).toBe('<p><strong>bold <em>italic</em></strong></p>');
  });

  it('keeps emphasis markers inside code spans literal', () => {
    const { html } = renderMarkdown('`**not bold**`');

    expect(html).toBe('<p><code>**not bold**</code></p>');
  });

  it('strips markdown to readable plain text', () => {
    const { plainText } = renderMarkdown(
      '**Hello** _world_, see [docs](https://example.com).\n\n> quoted',
    );

    expect(plainText).toBe('Hello world, see docs (https://example.com).\n\nquoted');
  });

  it('returns empty output for empty input', () => {
    expect(renderMarkdown('  \n\n ')).toEqual({ html: '', plainText: '' });
  });

  it('treats whitespace-only lines between paragraphs as blank separators instead of blockquotes', () => {
    const { html, plainText } = renderMarkdown('first\n\n   \n\t\nsecond');

    expect(html).toBe('<p>first</p>\n<p>second</p>');
    expect(plainText).toBe('first\n\nsecond');
  });

  it('exposes the renderer version', () => {
    expect(MARKDOWN_RENDERER_VERSION).toBe(1);
  });
});
