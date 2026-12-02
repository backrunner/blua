export const MARKDOWN_RENDERER_VERSION = 1;

export interface RenderedMarkdown {
  readonly html: string;
  readonly plainText: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isWebUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

function renderLink(text: string, rawUrl: string): string | null {
  if (!isWebUrl(rawUrl)) {
    return null;
  }
  return `<a href="${escapeHtml(rawUrl)}" rel="nofollow ugc noopener" target="_blank">${escapeHtml(text)}</a>`;
}

// Renders inline markdown to safe HTML. Every text node is HTML-escaped and
// stashed fragments are already-safe HTML, so no raw input can reach the output.
function renderInline(source: string): string {
  const stashed: string[] = [];
  const stash = (html: string): string => {
    stashed.push(html);
    return `\uE000${stashed.length - 1}\uE000`;
  };

  // Strip private-use placeholder chars so user input can never forge a stash placeholder.
  let text = source.replace(/\uE000/g, '');

  // Code spans first: their content is literal and never re-interpreted.
  text = text.replace(/`([^`\n]+)`/g, (_match, code: string) =>
    stash(`<code>${escapeHtml(code)}</code>`),
  );

  // Markdown links with http(s) URLs; anything else stays literal text.
  // The lookbehind keeps image syntax `![alt](src)` literal.
  text = text.replace(
    /(?<!!)\[([^\]\n]*)\]\(([^)\s]+)\)/g,
    (match, label: string, rawUrl: string) => {
      const link = renderLink(label, rawUrl);
      return link === null ? match : stash(link);
    },
  );

  // Autolink bare http(s) URLs, trimming trailing sentence punctuation.
  text = text.replace(/https?:\/\/[^\s<>"'`]+/g, (rawUrl: string) => {
    let url = rawUrl;
    let trailing = '';
    while (/[.,;:!?)]$/.test(url)) {
      trailing = url.slice(-1) + trailing;
      url = url.slice(0, -1);
    }
    const link = renderLink(url, url);
    return link === null ? rawUrl : stash(link) + trailing;
  });

  text = escapeHtml(text);
  text = text.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  text = text.replace(/(^|[^\w])_([^_\n]+)_(?=[^\w]|$)/g, '$1<em>$2</em>');

  // Restore stashed fragments; loop because fragments may nest placeholders
  // (e.g. a code span inside link text).
  while (text.includes('\uE000')) {
    text = text.replace(
      /\uE000(\d+)\uE000/g,
      (_match, index: string) => stashed[Number(index)] ?? '',
    );
  }
  return text;
}

function renderBlock(lines: string[]): string {
  if (lines.length > 0 && lines.every((line) => /^> ?/.test(line))) {
    const inner = lines.map((line) => renderInline(line.replace(/^> ?/, ''))).join('<br>\n');
    return `<blockquote><p>${inner}</p></blockquote>`;
  }
  return `<p>${lines.map((line) => renderInline(line)).join('<br>\n')}</p>`;
}

export function renderMarkdown(markdown: string): RenderedMarkdown {
  const normalized = markdown
    .replace(/\r\n/g, '\n')
    .replace(/^[ \t]+$/gm, '')
    .trim();
  if (normalized === '') {
    return { html: '', plainText: '' };
  }

  const blocks = normalized
    .split(/\n{2,}/)
    .map((block) => block.split('\n').filter((line) => line.trim() !== ''))
    .filter((lines) => lines.length > 0);

  const html = blocks.map((lines) => renderBlock(lines)).join('\n');
  return { html, plainText: toPlainText(normalized) };
}

function toPlainText(markdown: string): string {
  let text = markdown;
  text = text.replace(/`([^`\n]+)`/g, '$1');
  text = text.replace(/!\[([^\]\n]*)\]\([^)\s]+\)/g, '$1');
  text = text.replace(/\[([^\]\n]*)\]\(([^)\s]+)\)/g, '$1 ($2)');
  text = text.replace(/\*\*([^*\n]+)\*\*/g, '$1');
  text = text.replace(/\*([^*\n]+)\*/g, '$1');
  text = text.replace(/(^|[^\w])_([^_\n]+)_(?=[^\w]|$)/g, '$1$2');
  text = text.replace(/^> ?/gm, '');
  return text.replace(/\n{3,}/g, '\n\n').trim();
}
