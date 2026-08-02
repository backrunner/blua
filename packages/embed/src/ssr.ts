// Server-side rendering helpers for integrators: render a readable static
// comment list plus the bootstrap payload the component hydrates from. This
// module is SSR-safe — no browser globals anywhere.

import type { ApiBootstrapResponse, ApiCommentPublic } from './api-client.js';

const JSON_ESCAPES: Record<string, string> = {
  '<': '\\u003c',
  '>': '\\u003e',
  '&': '\\u0026',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029',
};

// Serializes the bootstrap payload for inline embedding in a
// `<script type="application/json">` tag. `<`, `>`, `&` and the JS line
// separators are escaped so the payload can never break out of the script
// element (`</script>` injection) or change its parsing context.
export function serializeBluaBootstrap(data: unknown): string {
  return JSON.stringify(data).replace(/[<>&\u2028\u2029]/g, (char) => JSON_ESCAPES[char] ?? char);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

// Pure parse step for the embedded bootstrap JSON; used by the component's
// hydrate path. Returns null on any malformed or unexpected payload so the
// caller can fall back to the network.
export function parseBootstrapScript(text: string): ApiBootstrapResponse | null {
  try {
    const parsed: unknown = JSON.parse(text);
    if (!isRecord(parsed) || !isRecord(parsed.site) || !isRecord(parsed.threads)) {
      return null;
    }
    return parsed as unknown as ApiBootstrapResponse;
  } catch {
    return null;
  }
}

function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeHtmlAttribute(value: string): string {
  return escapeHtmlText(value);
}

function renderSsrComment(comment: ApiCommentPublic, replies: ApiCommentPublic[]): string {
  const tombstone = comment.status === 'deleted';
  const author = tombstone ? 'Deleted comment' : escapeHtmlText(comment.author.name);
  const body = tombstone
    ? '<p class="blua-ssr-tombstone"><em>This comment was deleted.</em></p>'
    : // comment.safeHtml is SafeCommentHtml, sanitized server-side by
      // @blua/domain renderMarkdown — the same trust boundary as the live
      // component; it is the only value here that is not escaped.
      `<div class="blua-ssr-content">${comment.safeHtml}</div>`;
  const children =
    replies.length > 0
      ? `<ol class="blua-ssr-replies">${replies.map((reply) => renderSsrComment(reply, [])).join('')}</ol>`
      : '';
  return (
    `<li><article>` +
    `<header><span class="blua-ssr-author">${author}</span>` +
    `<time datetime="${escapeHtmlAttribute(comment.createdAt)}">${escapeHtmlText(comment.createdAt)}</time></header>` +
    body +
    `</article>${children}</li>`
  );
}

export interface BluaCommentsSsrOptions {
  readonly endpoint: string;
  readonly siteKey: string;
  readonly pageKey: string;
  readonly pageTitle?: string | undefined;
  readonly heading?: string | undefined;
  readonly locale?: string | undefined;
  readonly bootstrap: ApiBootstrapResponse;
}

// Renders the `<blua-comments>` element with an inline bootstrap payload and
// a semantic static fallback list, so a server-rendered page shows readable
// comments without JS and the component takes over on connect.
export function renderBluaCommentsSsr(options: BluaCommentsSsrOptions): string {
  const heading = options.heading ?? 'Comments';
  const attributes = [
    `endpoint="${escapeHtmlAttribute(options.endpoint)}"`,
    `site-key="${escapeHtmlAttribute(options.siteKey)}"`,
    `page-key="${escapeHtmlAttribute(options.pageKey)}"`,
  ];
  if (options.pageTitle !== undefined) {
    attributes.push(`page-title="${escapeHtmlAttribute(options.pageTitle)}"`);
  }
  attributes.push(`heading="${escapeHtmlAttribute(heading)}"`);

  const roots = options.bootstrap.threads.roots;
  const items = roots
    .map((root) => renderSsrComment(root, options.bootstrap.threads.repliesByRoot[root.id] ?? []))
    .join('');

  return (
    `<blua-comments ${attributes.join(' ')}>` +
    `<script type="application/json" data-blua-bootstrap>${serializeBluaBootstrap(options.bootstrap)}</script>` +
    `<ol class="blua-ssr-comments">${items}</ol>` +
    `</blua-comments>`
  );
}
