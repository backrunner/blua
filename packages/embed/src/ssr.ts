// Server-side rendering helpers for integrators: render a readable static
// comment list plus the bootstrap payload the component hydrates from. This
// module is SSR-safe — no browser globals anywhere.

import { COMMENT_IMAGE_MAX_EDGE } from '@blua/contracts/comment-media';
import { translate, localeFor } from './widget-messages.js';
import type { ApiBootstrapResponse, ApiCommentPublic } from './api-client.js';
import type { BluaThemeMode } from './theme.js';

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
    if (
      !isRecord(parsed) ||
      !isRecord(parsed.site) ||
      !isRecord(parsed.site.features) ||
      !isRecord(parsed.page) ||
      !isRecord(parsed.threads) ||
      !Array.isArray(parsed.threads.roots) ||
      !isRecord(parsed.threads.repliesByRoot)
    ) {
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

export const commentImageBounds = 'max-width:min(100%,420px);max-height:320px;height:auto';

export function commentImageSize(image: { imageWidth?: number; imageHeight?: number }) {
  const { imageWidth, imageHeight } = image;
  if (
    !imageWidth ||
    !imageHeight ||
    !Number.isInteger(imageWidth) ||
    !Number.isInteger(imageHeight) ||
    imageWidth < 1 ||
    imageHeight < 1 ||
    imageWidth > COMMENT_IMAGE_MAX_EDGE ||
    imageHeight > COMMENT_IMAGE_MAX_EDGE
  )
    return;
  const scale = Math.min(1, 420 / imageWidth, 320 / imageHeight);
  return {
    width: Math.max(1, Math.round(imageWidth * scale)),
    height: Math.max(1, Math.round(imageHeight * scale)),
  };
}

export function commentImageUrl(endpoint: string, site: string, id: string) {
  const url =
    endpoint.replace(/\/+$/, '') +
    '/v1/sites/' +
    encodeURIComponent(site) +
    '/comments/' +
    encodeURIComponent(id) +
    '/image';
  try {
    if (/^https?:$/.test(new URL(url, 'https://blua.invalid').protocol)) return url;
  } catch {
    /* Invalid embed configuration. */
  }
  return undefined;
}

function renderSsrComment(
  comment: ApiCommentPublic,
  replies: ApiCommentPublic[],
  locale: string,
  endpoint: string,
  site: string,
): string {
  const tombstone = comment.status === 'deleted';
  const author = tombstone
    ? translate(locale, 'Deleted comment')
    : escapeHtmlText(comment.author.name);
  const body = tombstone
    ? `<p class="blua-ssr-tombstone"><em>${translate(locale, 'This comment was deleted.')}</em></p>`
    : // comment.safeHtml is SafeCommentHtml, sanitized server-side by
      // @blua/domain renderMarkdown — the same trust boundary as the live
      // component; it is the only value here that is not escaped.
      `<div class="blua-ssr-content">${comment.safeHtml}</div>`;
  const size = commentImageSize(comment);
  const url =
    comment.status === 'published' && comment.imageDescription && endpoint
      ? commentImageUrl(endpoint, site, comment.id)
      : undefined;
  const dimensions = size ? ` width="${size.width}" height="${size.height}"` : '';
  const children =
    replies.length > 0
      ? `<ol class="blua-ssr-replies">${replies.map((reply) => renderSsrComment(reply, [], locale, endpoint, site)).join('')}</ol>`
      : '';
  return (
    `<li><article>` +
    `<header><span class="blua-ssr-author">${author}</span>` +
    `<time datetime="${escapeHtmlAttribute(comment.createdAt)}">${escapeHtmlText(comment.createdAt)}</time></header>` +
    body +
    (url && comment.imageDescription
      ? `<a href="${escapeHtmlAttribute(url)}" target="_blank" rel="noopener noreferrer" title="${translate(locale, 'Open full-size image')}"><img loading="lazy" decoding="async"${dimensions} style="${commentImageBounds}" referrerpolicy="no-referrer" src="${escapeHtmlAttribute(url)}" alt="${escapeHtmlAttribute(comment.imageDescription)}"></a>`
      : '') +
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
  readonly theme?: BluaThemeMode;
  readonly bootstrap: ApiBootstrapResponse;
}

// Renders the `<blua-comments>` element with an inline bootstrap payload and
// a semantic static fallback list, so a server-rendered page shows readable
// comments without JS and the component takes over on connect.
export function renderBluaCommentsSsr(options: BluaCommentsSsrOptions): string {
  const locale = localeFor(options.locale);
  const heading = options.heading ?? translate(locale, 'Comments');
  const attributes = [
    `endpoint="${escapeHtmlAttribute(options.endpoint)}"`,
    `site-key="${escapeHtmlAttribute(options.siteKey)}"`,
    `page-key="${escapeHtmlAttribute(options.pageKey)}"`,
  ];
  if (options.pageTitle !== undefined) {
    attributes.push(`page-title="${escapeHtmlAttribute(options.pageTitle)}"`);
  }
  attributes.push(`heading="${escapeHtmlAttribute(heading)}"`);

  attributes.push(`locale="${locale}"`);
  if (options.theme) attributes.push(`theme="${escapeHtmlAttribute(options.theme)}"`);
  return `<blua-comments ${attributes.join(' ')}>${renderBluaFallback(options.bootstrap, locale, options.endpoint)}<blua-lazy></blua-lazy></blua-comments>`;
}
export function renderBluaFallback(bootstrap: ApiBootstrapResponse, locale = 'en', endpoint = '') {
  const roots = bootstrap.threads.roots;
  const items = roots
    .map((root) =>
      renderSsrComment(
        root,
        bootstrap.threads.repliesByRoot[root.id] ?? [],
        locale,
        endpoint,
        bootstrap.site.key,
      ),
    )
    .join('');

  return (
    `<script type="application/json" data-blua-bootstrap>${serializeBluaBootstrap(bootstrap)}</script>` +
    `<ol class="blua-ssr-comments">${items}</ol>`
  );
}
