import { renderMarkdown } from '@blua/domain';
import {
  Bold,
  ChevronDown,
  Code,
  Heart,
  Italic,
  Link,
  Pencil,
  Reply,
  Send,
  Smile,
  Sparkles,
  ThumbsDown,
  Trash2,
  X,
  createElement,
  type IconNode,
} from 'lucide';
import { LitElement, css, html, nothing, unsafeCSS, type PropertyValues } from 'lit';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';

import {
  BluaApiError,
  createBluaApiClient,
  type ApiBootstrapResponse,
  type ApiCommentPublic,
  type ApiSiteChallenge,
  type BluaApiClient,
  type CommentSort,
  type CreateCommentPayload,
} from './api-client.js';
import { formatDraft, type BluaDraftFormat } from './formatting.js';
import { parseBootstrapScript } from './ssr.js';
import { BLUA_PREVIEW_COMMENTS } from './preview-data.js';
import { formatRelativeTime } from './relative-time.js';
import { BLUA_DARK_THEME, BLUA_DEFAULT_THEME } from './theme.js';
import {
  avatarToneForName,
  initialsForName,
  type BluaCommentCreateDetail,
  type BluaCommentDeleteDetail,
  type BluaCommentUpdateDetail,
  type BluaCommentView,
  type BluaErrorDetail,
  type BluaReadyDetail,
  type BluaReplyTarget,
  type BluaVoteDetail,
  type BluaVoteValue,
} from './types.js';

const SDK_VERSION = '0.0.0';
const DRAFT_MAX_LENGTH = 2000;

const emojiChoices = [
  ['sparkles', 'Sparkles', '✨'],
  ['heart', 'Heart', '❤️'],
  ['celebrate', 'Celebrate', '🎉'],
  ['smile', 'Smile', '😊'],
  ['sakura', 'Cherry blossom', '🌸'],
  ['peach', 'Peach', '🍑'],
  ['bunny', 'Bunny', '🐰'],
  ['strawberry', 'Strawberry', '🍓'],
  ['star', 'Star', '⭐'],
  ['pleading', 'Pleading', '🥺'],
  ['thumbs-up', 'Thumbs up', '👍'],
  ['cake', 'Cake', '🍰'],
] as const;

function icon(iconNode: IconNode, size = 17, filled = false): SVGElement {
  return createElement(iconNode, {
    width: size,
    height: size,
    'stroke-width': 2,
    fill: filled ? 'currentColor' : 'none',
    'aria-hidden': 'true',
    focusable: 'false',
  });
}

function storageGet(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string): void {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // Private browsing or blocked storage: persistence is best-effort.
  }
}

function storageRemove(key: string): void {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // See storageSet.
  }
}

function cloneViews(threads: readonly BluaCommentView[]): BluaCommentView[] {
  return threads.map((comment) => ({ ...comment, replies: cloneViews(comment.replies) }));
}

function countViews(threads: readonly BluaCommentView[]): number {
  return threads.reduce((total, comment) => total + 1 + countViews(comment.replies), 0);
}

// Replies render as a flat list under their root, so tree updates only need
// to walk roots and their direct reply arrays.
function updateView(
  threads: readonly BluaCommentView[],
  id: string,
  update: (comment: BluaCommentView) => BluaCommentView,
): BluaCommentView[] {
  return threads.map((root) => {
    if (root.id === id) {
      return update(root);
    }
    if (root.replies.some((reply) => reply.id === id)) {
      return {
        ...root,
        replies: root.replies.map((reply) => (reply.id === id ? update(reply) : reply)),
      };
    }
    return root;
  });
}

function removeView(threads: readonly BluaCommentView[], id: string): BluaCommentView[] {
  return threads
    .filter((root) => root.id !== id)
    .map((root) => ({ ...root, replies: root.replies.filter((reply) => reply.id !== id) }));
}

function findView(threads: readonly BluaCommentView[], id: string): BluaCommentView | undefined {
  for (const root of threads) {
    if (root.id === id) return root;
    const reply = root.replies.find((candidate) => candidate.id === id);
    if (reply) return reply;
  }
  return undefined;
}

function hostOrigin(): string {
  return typeof location === 'undefined' ? '' : location.origin;
}

function defaultPageKey(): string {
  if (typeof location === 'undefined') {
    return '/';
  }
  return location.pathname || '/';
}

let turnstileScriptPromise: Promise<void> | null = null;

// Intentional third-party script load: Cloudflare Turnstile is the comment
// challenge provider. The script is loaded at most once, and only when the
// site's bootstrap advertises a challenge.
function loadTurnstileScript(): Promise<void> {
  turnstileScriptPromise ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      turnstileScriptPromise = null;
      reject(new Error('Turnstile script failed to load.'));
    };
    document.head.append(script);
  });
  return turnstileScriptPromise;
}

interface TurnstileRenderOptions {
  readonly sitekey: string;
  readonly callback: (token: string) => void;
  readonly 'expired-callback': () => void;
  readonly 'error-callback': () => void;
}

interface TurnstileApi {
  render(element: HTMLElement, options: TurnstileRenderOptions): string;
  reset(widgetId: string): void;
}

declare global {
  // Cloudflare Turnstile attaches itself to the global scope.
  var turnstile: TurnstileApi | undefined;
}

// The light/dark token values are injected as `--blua-auto-*` variables; every
// declaration below reads `var(--blua-x, var(--blua-auto-x))` so an explicitly
// set `--blua-x` always wins and the auto value follows prefers-color-scheme.
const lightAutoVars = Object.entries(BLUA_DEFAULT_THEME)
  .map(([token, value]) => `${token.replace('--blua-', '--blua-auto-')}: ${value};`)
  .join('\n');
const darkAutoVars = Object.entries(BLUA_DARK_THEME)
  .map(([token, value]) => `${token.replace('--blua-', '--blua-auto-')}: ${value};`)
  .join('\n');

export class BluaComments extends LitElement {
  static override properties = {
    comments: { attribute: false },
    endpoint: { type: String },
    siteKey: { type: String, attribute: 'site-key' },
    pageKey: { type: String, attribute: 'page-key' },
    pageTitle: { type: String, attribute: 'page-title' },
    heading: { type: String },
    locale: { type: String },
    preview: { type: Boolean, reflect: true },
    sort: { type: String },
    _announcement: { state: true },
    _challengeToken: { state: true },
    _confirmDeleteId: { state: true },
    _draft: { state: true },
    _editingId: { state: true },
    _emojiOpen: { state: true },
    _guestName: { state: true },
    _guestUrl: { state: true },
    _loadError: { state: true },
    _loading: { state: true },
    _loadingMore: { state: true },
    _nextCursor: { state: true },
    _replyCursors: { state: true },
    _replyTarget: { state: true },
    _sort: { state: true },
    _submitting: { state: true },
    _threads: { state: true },
    _totalCount: { state: true },
    _urlOpen: { state: true },
  };

  static override styles = css`
    :host {
      display: block;
      min-width: 0;
      color: var(--blua-color-text, var(--blua-auto-color-text));
      color-scheme: light;
      container-type: inline-size;
      font-family: var(--blua-font-family, var(--blua-auto-font-family));
      font-size: 15px;
      font-synthesis: none;
      line-height: 1.55;
      text-rendering: optimizeLegibility;
      -webkit-font-smoothing: antialiased;
      ${unsafeCSS(lightAutoVars)}
    }

    @media (prefers-color-scheme: dark) {
      :host {
        color-scheme: dark;
        ${unsafeCSS(darkAutoVars)}
      }
    }

    *,
    *::before,
    *::after {
      box-sizing: border-box;
      letter-spacing: 0;
    }

    button,
    input,
    select,
    textarea {
      color: inherit;
      font: inherit;
    }

    button,
    select {
      touch-action: manipulation;
      -webkit-tap-highlight-color: transparent;
    }

    button:focus-visible,
    input:focus-visible,
    select:focus-visible,
    textarea:focus-visible,
    a:focus-visible {
      outline: 2px solid var(--blua-color-focus, var(--blua-auto-color-focus));
      outline-offset: 3px;
    }

    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      margin: -1px;
      padding: 0;
      overflow: hidden;
      border: 0;
      clip: rect(0 0 0 0);
      clip-path: inset(50%);
      white-space: nowrap;
    }

    .root {
      min-width: 0;
      padding: 28px;
      border: 1px solid var(--blua-color-border, var(--blua-auto-color-border));
      border-radius: calc(var(--blua-radius-card, var(--blua-auto-radius-card)) + 6px);
      background: var(--blua-color-canvas, var(--blua-auto-color-canvas));
    }

    .heading-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      margin-block-end: 18px;
    }

    .heading-copy {
      display: flex;
      min-width: 0;
      align-items: center;
      gap: 9px;
    }

    h2,
    h3,
    p {
      margin: 0;
    }

    h2 {
      font-size: 23px;
      font-weight: 750;
      line-height: 1.25;
      overflow-wrap: anywhere;
      text-wrap: balance;
    }

    .count-pill,
    .preview-pill {
      display: inline-flex;
      min-height: 24px;
      flex: 0 0 auto;
      align-items: center;
      gap: 5px;
      padding-inline: 10px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 750;
      line-height: 1;
    }

    .count-pill {
      background: var(--blua-color-surface-soft, var(--blua-auto-color-surface-soft));
      color: var(--blua-color-text-muted, var(--blua-auto-color-text-muted));
      font-variant-numeric: tabular-nums;
    }

    .preview-pill {
      background: var(--blua-color-primary-soft, var(--blua-auto-color-primary-soft));
      color: var(--blua-color-primary, var(--blua-auto-color-primary));
    }

    .sort-wrap {
      position: relative;
      flex: 0 0 auto;
    }

    .sort-wrap select {
      min-width: 124px;
      min-height: 44px;
      appearance: none;
      padding: 0 38px 0 14px;
      border: 1px solid var(--blua-color-border, var(--blua-auto-color-border));
      border-radius: var(--blua-radius-control, var(--blua-auto-radius-control));
      background: var(--blua-color-surface, var(--blua-auto-color-surface));
      box-shadow: var(--blua-shadow-control, var(--blua-auto-shadow-control));
      cursor: pointer;
      font-size: 13px;
      font-weight: 700;
    }

    .sort-wrap svg {
      position: absolute;
      inset-block-start: 50%;
      inset-inline-end: 13px;
      color: var(--blua-color-text-muted, var(--blua-auto-color-text-muted));
      pointer-events: none;
      transform: translateY(-50%);
    }

    .composer {
      padding: 20px;
      border: 1px solid var(--blua-color-border, var(--blua-auto-color-border));
      border-radius: var(--blua-radius-card, var(--blua-auto-radius-card));
      background: var(--blua-color-surface, var(--blua-auto-color-surface));
      box-shadow: var(--blua-shadow-card, var(--blua-auto-shadow-card));
    }

    .composer-top {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-block-end: 14px;
    }

    .avatar {
      display: grid;
      width: 44px;
      height: 44px;
      flex: 0 0 auto;
      place-items: center;
      border: 2px solid var(--blua-color-surface, var(--blua-auto-color-surface));
      border-radius: var(--blua-radius-avatar, var(--blua-auto-radius-avatar));
      box-shadow: 0 0 0 1px var(--blua-color-border, var(--blua-auto-color-border));
      font-size: 12px;
      font-weight: 800;
      line-height: 1;
    }

    .avatar.pink {
      background: var(--blua-avatar-pink-bg, var(--blua-auto-avatar-pink-bg));
      color: var(--blua-avatar-pink-ink, var(--blua-auto-avatar-pink-ink));
    }
    .avatar.mint {
      background: var(--blua-avatar-mint-bg, var(--blua-auto-avatar-mint-bg));
      color: var(--blua-avatar-mint-ink, var(--blua-auto-avatar-mint-ink));
    }
    .avatar.sky {
      background: var(--blua-avatar-sky-bg, var(--blua-auto-avatar-sky-bg));
      color: var(--blua-avatar-sky-ink, var(--blua-auto-avatar-sky-ink));
    }
    .avatar.lilac {
      background: var(--blua-avatar-lilac-bg, var(--blua-auto-avatar-lilac-bg));
      color: var(--blua-avatar-lilac-ink, var(--blua-auto-avatar-lilac-ink));
    }
    .avatar.butter {
      background: var(--blua-avatar-butter-bg, var(--blua-auto-avatar-butter-bg));
      color: var(--blua-avatar-butter-ink, var(--blua-auto-avatar-butter-ink));
    }
    .avatar.peach {
      background: var(--blua-avatar-peach-bg, var(--blua-auto-avatar-peach-bg));
      color: var(--blua-avatar-peach-ink, var(--blua-auto-avatar-peach-ink));
    }
    .avatar.rose {
      background: var(--blua-avatar-rose-bg, var(--blua-auto-avatar-rose-bg));
      color: var(--blua-avatar-rose-ink, var(--blua-auto-avatar-rose-ink));
    }
    .avatar.aqua {
      background: var(--blua-avatar-aqua-bg, var(--blua-auto-avatar-aqua-bg));
      color: var(--blua-avatar-aqua-ink, var(--blua-auto-avatar-aqua-ink));
    }

    .avatar.tombstone {
      background: var(--blua-color-surface-soft, var(--blua-auto-color-surface-soft));
      color: var(--blua-color-text-subtle, var(--blua-auto-color-text-subtle));
    }

    .composer-title {
      display: block;
      font-size: 15px;
      font-weight: 750;
      line-height: 1.3;
    }

    .composer-identity {
      display: block;
      margin-block-start: 3px;
      color: var(--blua-color-text-muted, var(--blua-auto-color-text-muted));
      font-size: 12px;
      line-height: 1.35;
    }

    .context-chip {
      display: flex;
      min-height: 42px;
      align-items: center;
      gap: 9px;
      margin-block-end: 10px;
      padding: 7px 8px 7px 12px;
      border-radius: var(--blua-radius-control, var(--blua-auto-radius-control));
      background: var(--blua-color-primary-soft, var(--blua-auto-color-primary-soft));
      color: var(--blua-color-accent, var(--blua-auto-color-accent));
      font-size: 12px;
      font-weight: 700;
    }

    .context-chip span {
      min-width: 0;
      flex: 1;
      overflow-wrap: anywhere;
    }

    .chip-close,
    .tool-button,
    .emoji-button {
      display: grid;
      width: 44px;
      height: 44px;
      flex: 0 0 auto;
      padding: 0;
      place-items: center;
      border: 0;
      border-radius: 11px;
      background: transparent;
      color: var(--blua-color-text-muted, var(--blua-auto-color-text-muted));
      cursor: pointer;
    }

    .chip-close {
      width: 36px;
      height: 36px;
      color: currentColor;
    }

    .tool-button:hover,
    .tool-button[aria-expanded='true'],
    .emoji-button:hover {
      background: var(--blua-color-surface-hover, var(--blua-auto-color-surface-hover));
      color: var(--blua-color-accent, var(--blua-auto-color-accent));
    }

    .guest-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-block-end: 10px;
    }

    .guest-input {
      min-width: 0;
      min-height: 44px;
      flex: 1 1 160px;
      padding: 0 14px;
      border: 1px solid var(--blua-color-border, var(--blua-auto-color-border));
      border-radius: var(--blua-radius-control, var(--blua-auto-radius-control));
      background: var(--blua-color-surface, var(--blua-auto-color-surface));
      font-size: 13px;
    }

    .guest-input::placeholder {
      color: var(--blua-color-text-subtle, var(--blua-auto-color-text-subtle));
    }

    .url-toggle {
      min-height: 44px;
      padding: 0 14px;
      border: 1px dashed var(--blua-color-border, var(--blua-auto-color-border));
      border-radius: var(--blua-radius-control, var(--blua-auto-radius-control));
      background: transparent;
      color: var(--blua-color-text-muted, var(--blua-auto-color-text-muted));
      cursor: pointer;
      font-size: 12px;
      font-weight: 700;
    }

    .url-toggle:hover {
      color: var(--blua-color-accent, var(--blua-auto-color-accent));
    }

    .hp-field {
      position: absolute;
      inset-inline-start: -10000px;
      width: 1px;
      height: 1px;
      overflow: hidden;
    }

    .input-frame {
      overflow: hidden;
      border: 1px solid var(--blua-color-border, var(--blua-auto-color-border));
      border-radius: var(--blua-radius-control, var(--blua-auto-radius-control));
      background: var(--blua-color-surface, var(--blua-auto-color-surface));
    }

    .input-frame:focus-within {
      border-color: var(--blua-color-accent, var(--blua-auto-color-accent));
      box-shadow: 0 0 0 3px
        color-mix(in oklch, var(--blua-color-focus, var(--blua-auto-color-focus)) 16%, transparent);
    }

    textarea {
      display: block;
      width: 100%;
      min-height: 96px;
      max-height: 320px;
      resize: none;
      padding: 14px 15px;
      border: 0;
      outline: 0;
      background: transparent;
      font-size: 15px;
      line-height: 1.55;
    }

    textarea::placeholder {
      color: var(--blua-color-text-subtle, var(--blua-auto-color-text-subtle));
      opacity: 1;
    }

    .composer-toolbar {
      display: flex;
      min-height: 52px;
      align-items: center;
      gap: 1px;
      padding: 3px 5px;
      border-block-start: 1px solid var(--blua-color-border, var(--blua-auto-color-border));
      background: color-mix(
        in oklch,
        var(--blua-color-surface-soft, var(--blua-auto-color-surface-soft)) 55%,
        var(--blua-color-surface, var(--blua-auto-color-surface))
      );
    }

    .tool-separator {
      width: 1px;
      height: 20px;
      margin-inline: 5px;
      background: var(--blua-color-border, var(--blua-auto-color-border));
    }

    .character-count {
      margin-inline-start: auto;
      padding-inline: 9px;
      color: var(--blua-color-text-subtle, var(--blua-auto-color-text-subtle));
      font-family: var(--blua-font-mono, var(--blua-auto-font-mono));
      font-size: 11px;
      font-variant-numeric: tabular-nums;
    }

    .emoji-panel {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      width: max-content;
      max-width: 100%;
      margin-block-start: 8px;
      padding: 5px;
      border: 1px solid var(--blua-color-border, var(--blua-auto-color-border));
      border-radius: var(--blua-radius-control, var(--blua-auto-radius-control));
      background: var(--blua-color-surface, var(--blua-auto-color-surface));
      box-shadow: var(--blua-shadow-control, var(--blua-auto-shadow-control));
    }

    .emoji-button {
      font-size: 19px;
    }

    .turnstile-wrap {
      min-height: 65px;
      margin-block-start: 12px;
    }

    .composer-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      margin-block-start: 14px;
    }

    .composer-note {
      color: var(--blua-color-text-muted, var(--blua-auto-color-text-muted));
      font-size: 12px;
      line-height: 1.4;
    }

    .submit-button {
      display: inline-flex;
      min-height: 44px;
      flex: 0 0 auto;
      align-items: center;
      justify-content: center;
      gap: 8px;
      padding: 0 17px;
      border: 0;
      border-radius: var(--blua-radius-control, var(--blua-auto-radius-control));
      background: var(--blua-color-primary, var(--blua-auto-color-primary));
      color: var(--blua-color-primary-ink, var(--blua-auto-color-primary-ink));
      box-shadow: 0 5px 14px
        color-mix(
          in oklch,
          var(--blua-color-primary, var(--blua-auto-color-primary)) 24%,
          transparent
        );
      cursor: pointer;
      font-size: 13px;
      font-weight: 750;
    }

    .submit-button:hover:not(:disabled) {
      background: var(--blua-color-primary-hover, var(--blua-auto-color-primary-hover));
    }

    .submit-button:disabled {
      cursor: not-allowed;
      opacity: 0.48;
      box-shadow: none;
    }

    .comments-list,
    .replies-list {
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .comments-list {
      display: grid;
      gap: 4px;
      margin-block-start: 20px;
    }

    .root-item {
      min-width: 0;
      padding-block: 14px;
    }

    .root-item + .root-item {
      border-block-start: 1px solid var(--blua-color-border, var(--blua-auto-color-border));
    }

    .comment-grid {
      display: grid;
      grid-template-columns: 44px minmax(0, 1fr);
      gap: 13px;
    }

    .comment-main {
      min-width: 0;
    }

    .author-row {
      display: flex;
      min-width: 0;
      min-height: 24px;
      align-items: center;
      flex-wrap: wrap;
      gap: 4px 8px;
    }

    .author-name {
      min-width: 0;
      color: var(--blua-color-text, var(--blua-auto-color-text));
      font-size: 14px;
      font-weight: 780;
      line-height: 1.35;
      overflow-wrap: anywhere;
      text-decoration: none;
    }

    a.author-name:hover {
      color: var(--blua-color-accent, var(--blua-auto-color-accent));
      text-decoration: underline;
    }

    .reply-chip {
      display: inline-flex;
      min-height: 22px;
      align-items: center;
      padding-inline: 8px;
      border-radius: 999px;
      background: var(--blua-color-surface-soft, var(--blua-auto-color-surface-soft));
      color: var(--blua-color-text-muted, var(--blua-auto-color-text-muted));
      font-size: 11px;
      font-weight: 700;
      line-height: 1;
    }

    .badge {
      display: inline-flex;
      min-height: 22px;
      align-items: center;
      padding-inline: 8px;
      border-radius: 999px;
      font-size: 10px;
      font-weight: 800;
      line-height: 1;
    }

    .badge.author {
      background: var(--blua-color-primary-soft, var(--blua-auto-color-primary-soft));
      color: var(--blua-color-primary, var(--blua-auto-color-primary));
    }

    .badge.pending {
      background: var(--blua-color-warning-soft, var(--blua-auto-color-warning-soft));
      color: var(--blua-color-warning, var(--blua-auto-color-warning));
    }

    time {
      margin-inline-start: auto;
      color: var(--blua-color-text-subtle, var(--blua-auto-color-text-subtle));
      flex: 0 0 auto;
      font-size: 12px;
      font-variant-numeric: tabular-nums;
      line-height: 1.35;
    }

    .comment-content {
      margin-block-start: 6px;
      font-size: 14px;
      line-height: 1.65;
      overflow-wrap: anywhere;
      text-wrap: pretty;
    }

    .comment-content p {
      margin: 0 0 8px;
    }

    .comment-content p:last-child {
      margin-block-end: 0;
    }

    .comment-content a {
      color: var(--blua-color-accent, var(--blua-auto-color-accent));
    }

    .comment-content code {
      padding: 2px 6px;
      border-radius: 7px;
      background: var(--blua-color-surface-soft, var(--blua-auto-color-surface-soft));
      font-family: var(--blua-font-mono, var(--blua-auto-font-mono));
      font-size: 12.5px;
    }

    .comment-content blockquote {
      margin: 0 0 8px;
      padding-inline-start: 12px;
      border-inline-start: 3px solid var(--blua-color-border, var(--blua-auto-color-border));
      color: var(--blua-color-text-muted, var(--blua-auto-color-text-muted));
    }

    .tombstone {
      margin-block-start: 6px;
      color: var(--blua-color-text-subtle, var(--blua-auto-color-text-subtle));
      font-size: 13px;
      font-style: italic;
    }

    .comment-actions {
      display: flex;
      align-items: center;
      gap: 2px;
      margin-block-start: 6px;
      margin-inline-start: -10px;
    }

    .action-button {
      display: inline-flex;
      min-width: 44px;
      min-height: 44px;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 0 10px;
      border: 0;
      border-radius: 11px;
      background: transparent;
      color: var(--blua-color-text-subtle, var(--blua-auto-color-text-subtle));
      cursor: pointer;
      font-size: 12px;
      font-weight: 700;
    }

    .comment-actions:hover .action-button,
    .comment-actions:focus-within .action-button {
      color: var(--blua-color-text-muted, var(--blua-auto-color-text-muted));
    }

    .action-button:hover {
      background: var(--blua-color-surface-hover, var(--blua-auto-color-surface-hover));
      color: var(--blua-color-accent, var(--blua-auto-color-accent));
    }

    .action-button.danger:hover {
      color: var(--blua-color-danger, var(--blua-auto-color-danger));
    }

    .action-button[aria-pressed='true'] {
      color: var(--blua-color-primary, var(--blua-auto-color-primary));
    }

    .confirm-delete {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      margin-block-start: 8px;
      padding: 8px 10px;
      border-radius: var(--blua-radius-control, var(--blua-auto-radius-control));
      background: var(--blua-color-danger-soft, var(--blua-auto-color-danger-soft));
      color: var(--blua-color-danger, var(--blua-auto-color-danger));
      font-size: 12px;
      font-weight: 700;
    }

    .confirm-delete button {
      min-height: 32px;
      padding: 0 10px;
      border: 0;
      border-radius: 9px;
      background: transparent;
      color: inherit;
      cursor: pointer;
      font-size: 12px;
      font-weight: 750;
    }

    .confirm-delete button:hover {
      background: color-mix(
        in oklch,
        var(--blua-color-danger, var(--blua-auto-color-danger)) 12%,
        transparent
      );
    }

    .thread-wrap {
      position: relative;
      margin-block-start: 4px;
      margin-inline-start: 21px;
      padding-inline-start: 18px;
    }

    .thread-wrap::before {
      position: absolute;
      inset-block: 4px 8px;
      inset-inline-start: 0;
      width: 2px;
      border-radius: 2px;
      background: var(--blua-color-border, var(--blua-auto-color-border));
      content: '';
    }

    .replies-list {
      display: grid;
      gap: 4px;
    }

    .reply-item {
      min-width: 0;
      padding-block: 10px;
    }

    .reply-item .comment-grid {
      grid-template-columns: 36px minmax(0, 1fr);
      gap: 12px;
    }

    .reply-item .avatar {
      width: 36px;
      height: 36px;
      border-radius: 12px;
      font-size: 11px;
    }

    .more-button {
      display: inline-flex;
      min-height: 44px;
      align-items: center;
      margin-block-start: 6px;
      padding: 0 14px;
      border: 1px dashed var(--blua-color-border, var(--blua-auto-color-border));
      border-radius: var(--blua-radius-control, var(--blua-auto-radius-control));
      background: transparent;
      color: var(--blua-color-text-muted, var(--blua-auto-color-text-muted));
      cursor: pointer;
      font-size: 12px;
      font-weight: 750;
    }

    .more-button:hover:not(:disabled) {
      color: var(--blua-color-accent, var(--blua-auto-color-accent));
      border-color: var(--blua-color-accent, var(--blua-auto-color-accent));
    }

    .load-more-roots {
      display: flex;
      justify-content: center;
      margin-block-start: 14px;
    }

    .empty-state,
    .error-state {
      display: grid;
      min-height: 190px;
      margin-block-start: 18px;
      place-items: center;
      align-content: center;
      padding: 24px;
      border: 1px dashed var(--blua-color-border, var(--blua-auto-color-border));
      border-radius: var(--blua-radius-card, var(--blua-auto-radius-card));
      color: var(--blua-color-text-muted, var(--blua-auto-color-text-muted));
      text-align: center;
    }

    .empty-icon {
      display: grid;
      width: 52px;
      height: 52px;
      margin-block-end: 10px;
      place-items: center;
      border-radius: 16px;
      background: var(--blua-color-primary-soft, var(--blua-auto-color-primary-soft));
      font-size: 26px;
    }

    .empty-state strong,
    .error-state strong {
      color: var(--blua-color-text, var(--blua-auto-color-text));
      font-size: 14px;
    }

    .empty-state span,
    .error-state span {
      margin-block-start: 3px;
      font-size: 12px;
    }

    .retry-button {
      min-height: 44px;
      margin-block-start: 12px;
      padding: 0 18px;
      border: 0;
      border-radius: var(--blua-radius-control, var(--blua-auto-radius-control));
      background: var(--blua-color-primary, var(--blua-auto-color-primary));
      color: var(--blua-color-primary-ink, var(--blua-auto-color-primary-ink));
      cursor: pointer;
      font-size: 13px;
      font-weight: 750;
    }

    .skeleton-list {
      display: grid;
      gap: 18px;
      margin-block-start: 20px;
    }

    .skeleton-row {
      display: grid;
      grid-template-columns: 44px minmax(0, 1fr);
      gap: 13px;
    }

    .skeleton-avatar,
    .skeleton-line {
      border-radius: 12px;
      background: var(--blua-color-surface-soft, var(--blua-auto-color-surface-soft));
    }

    .skeleton-avatar {
      width: 44px;
      height: 44px;
      border-radius: var(--blua-radius-avatar, var(--blua-auto-radius-avatar));
    }

    .skeleton-lines {
      display: grid;
      gap: 8px;
      padding-block-start: 4px;
    }

    .skeleton-line {
      height: 12px;
    }

    .skeleton-line.short {
      width: 55%;
    }

    @media (prefers-reduced-motion: no-preference) {
      button,
      select,
      .input-frame {
        transition:
          background-color 140ms ease-out,
          border-color 140ms ease-out,
          color 140ms ease-out,
          box-shadow 140ms ease-out,
          scale 140ms ease-out;
      }

      button:active:not(:disabled) {
        scale: 0.96;
      }

      .skeleton-avatar,
      .skeleton-line {
        animation: blua-skeleton-pulse 1.4s ease-in-out infinite;
      }

      @keyframes blua-skeleton-pulse {
        0%,
        100% {
          opacity: 1;
        }
        50% {
          opacity: 0.45;
        }
      }
    }

    @media (forced-colors: active) {
      .composer,
      .input-frame,
      .sort-wrap select,
      .submit-button,
      .more-button,
      .retry-button {
        border: 1px solid CanvasText;
      }
    }

    @container (max-width: 34rem) {
      .root {
        padding: 16px;
        border-radius: calc(var(--blua-radius-card, var(--blua-auto-radius-card)) + 2px);
      }

      h2 {
        font-size: 21px;
      }

      .sort-wrap select {
        min-width: 112px;
      }

      .composer {
        padding: 15px;
      }

      .composer-footer {
        align-items: stretch;
        flex-direction: column;
        gap: 11px;
      }

      .submit-button {
        width: 100%;
      }
    }

    @container (max-width: 24rem) {
      .root {
        padding: 12px;
        border-radius: var(--blua-radius-card, var(--blua-auto-radius-card));
      }

      .heading-row {
        align-items: stretch;
        flex-direction: column;
        gap: 12px;
      }

      .sort-wrap,
      .sort-wrap select {
        width: 100%;
      }

      .guest-row {
        flex-direction: column;
      }

      /* In a column flex container flex-basis applies to height — reset it so
         the name/website inputs keep their 44px min-height instead of
         stretching to the 160px row basis. */
      .guest-row .guest-input {
        flex: 0 0 auto;
      }

      textarea {
        font-size: 16px;
      }

      .composer-toolbar {
        flex-wrap: wrap;
      }

      .character-count {
        flex: 1 0 100%;
        min-width: 0;
        margin-inline-start: 0;
        padding-block: 2px 6px;
        text-align: end;
      }
    }
  `;

  declare comments: readonly BluaCommentView[];
  declare endpoint: string;
  declare siteKey: string;
  declare pageKey: string;
  declare pageTitle: string;
  declare heading: string;
  declare locale: string;
  declare preview: boolean;
  declare sort: string;

  declare private _announcement: string;
  declare private _challengeToken: string | null;
  declare private _confirmDeleteId: string | null;
  declare private _draft: string;
  declare private _editingId: string | null;
  declare private _emojiOpen: boolean;
  declare private _guestName: string;
  declare private _guestUrl: string;
  declare private _loadError: string | null;
  declare private _loading: boolean;
  declare private _loadingMore: boolean;
  declare private _nextCursor: string | null;
  declare private _replyCursors: Record<string, string | null>;
  declare private _replyTarget: BluaReplyTarget | null;
  declare private _sort: CommentSort;
  declare private _submitting: boolean;
  declare private _threads: BluaCommentView[];
  declare private _totalCount: number;
  declare private _urlOpen: boolean;

  private _challenge: ApiSiteChallenge | null = null;
  private _client: BluaApiClient | null = null;
  private _hydratedFromSsr = false;
  private _turnstileWidgetId: string | null = null;
  private _guestToken: string | null = null;
  private _honeypot = '';
  private _ownIds = new Set<string>();
  private _versions = new Map<string, number>();
  private _replyTrigger: HTMLElement | null = null;
  private _composerOpenedAt = Date.now();

  constructor() {
    super();
    this.comments = [];
    this.endpoint = '';
    this.siteKey = '';
    this.pageKey = '';
    this.pageTitle = '';
    this.heading = 'Comments';
    this.locale = 'en';
    this.preview = false;
    this.sort = 'newest';
    this._announcement = '';
    this._challengeToken = null;
    this._confirmDeleteId = null;
    this._draft = '';
    this._editingId = null;
    this._emojiOpen = false;
    this._guestName = '';
    this._guestUrl = '';
    this._loadError = null;
    this._loading = false;
    this._loadingMore = false;
    this._nextCursor = null;
    this._replyCursors = {};
    this._replyTarget = null;
    this._sort = 'newest';
    this._submitting = false;
    this._threads = [];
    this._totalCount = 0;
    this._urlOpen = false;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (!this.pageKey) {
      this.pageKey = defaultPageKey();
    }
    if (this.sort === 'oldest') {
      this._sort = 'oldest';
    }
    this._guestName = storageGet(this.nameKey) ?? this._guestName;
    this._draft = storageGet(this.draftKey) ?? this._draft;
    if (this.apiMode) {
      this._guestToken = storageGet(this.tokenKey);
      try {
        this._ownIds = new Set(
          (JSON.parse(storageGet(this.ownKey) ?? '[]') as string[]).filter(
            (id) => typeof id === 'string',
          ),
        );
      } catch {
        this._ownIds = new Set();
      }
      // SSR hydrate: a server-rendered page embeds the bootstrap payload and
      // a static fallback list as light-DOM children; adopt them so the first
      // render already shows the comments (no fetch, no skeleton flash).
      const ssrBootstrap = this.readSsrBootstrap();
      if (ssrBootstrap !== null) {
        this.applyBootstrap(ssrBootstrap);
        this._hydratedFromSsr = true;
        this.replaceChildren();
      }
    }
  }

  private readSsrBootstrap(): ApiBootstrapResponse | null {
    const script = this.querySelector('script[data-blua-bootstrap]');
    if (script === null) {
      return null;
    }
    return parseBootstrapScript(script.textContent ?? '');
  }

  protected override willUpdate(changedProperties: PropertyValues<this>): void {
    if (!this.apiMode && (changedProperties.has('comments') || changedProperties.has('preview'))) {
      const source =
        this.comments.length > 0 ? this.comments : this.preview ? BLUA_PREVIEW_COMMENTS : [];
      this._threads = cloneViews(source);
      this._totalCount = countViews(source);
    }
  }

  protected override updated(changedProperties: PropertyValues<this>): void {
    const configChanged =
      changedProperties.has('endpoint') ||
      changedProperties.has('siteKey') ||
      changedProperties.has('pageKey') ||
      changedProperties.has('pageTitle') ||
      changedProperties.has('preview');
    if (configChanged) {
      this._client = null;
      if (this.apiMode) {
        if (this._hydratedFromSsr) {
          this._hydratedFromSsr = false;
        } else {
          void this.loadBootstrap();
        }
      }
    }
  }

  private get apiMode(): boolean {
    return Boolean(this.endpoint && this.siteKey) && !this.preview;
  }

  private get nameKey(): string {
    return `blua:name:${this.siteKey}`;
  }

  private get draftKey(): string {
    return `blua:draft:${this.siteKey}:${this.pageKey}`;
  }

  private get ownKey(): string {
    return `blua:own:${this.siteKey}`;
  }

  private get tokenKey(): string {
    let endpointOrigin: string;
    try {
      endpointOrigin = new URL(this.endpoint).origin;
    } catch {
      endpointOrigin = this.endpoint;
    }
    return `blua:${endpointOrigin}:${this.siteKey}:${hostOrigin()}`;
  }

  private requireClient(): BluaApiClient {
    this._client ??= createBluaApiClient({
      endpoint: this.endpoint,
      siteKey: this.siteKey,
      pageKey: this.pageKey,
      ...(this.pageTitle ? { pageTitle: this.pageTitle } : {}),
    });
    return this._client;
  }

  private dtoToView(dto: ApiCommentPublic, replies: ApiCommentPublic[]): BluaCommentView {
    return {
      id: dto.id,
      parentId: dto.parentId,
      rootId: dto.rootId,
      replyToId: dto.replyToId,
      depth: dto.depth,
      authorName: dto.author.name,
      ...(dto.author.websiteUrl !== undefined ? { authorUrl: dto.author.websiteUrl } : {}),
      ...(dto.author.badge !== undefined ? { authorBadge: dto.author.badge } : {}),
      initials: initialsForName(dto.author.name || 'Guest'),
      avatarTone: avatarToneForName(dto.author.name || dto.id),
      html: dto.safeHtml,
      plainText: dto.plainText,
      createdAt: dto.createdAt,
      status: dto.status,
      upVotes: dto.upVotes,
      downVotes: dto.downVotes,
      replyCount: dto.replyCount,
      viewerVote: dto.viewerVote ?? null,
      own: (dto.ownComment ?? false) || this._ownIds.has(dto.id),
      replies: replies.map((reply) => this.dtoToView(reply, [])),
    };
  }

  private applyBootstrap(response: ApiBootstrapResponse): void {
    this._threads = response.threads.roots.map((root) =>
      this.dtoToView(root, response.threads.repliesByRoot[root.id] ?? []),
    );
    this._nextCursor = response.threads.nextCursor;
    this._totalCount = response.page.commentCount;
    this._replyCursors = {};
    this._loading = false;
    this._loadError = null;
    this._challenge = response.site.challenge ?? null;
    if (this._challenge !== null) {
      void this.prepareTurnstile();
    }
    this.emit<BluaReadyDetail>('blua:ready', { mode: 'api' });
  }

  private async loadBootstrap(): Promise<void> {
    this._loading = true;
    this._loadError = null;
    try {
      const response = await this.requireClient().bootstrap(this._sort);
      this.applyBootstrap(response);
    } catch (error) {
      this._loading = false;
      this._loadError = error instanceof Error ? error.message : 'Could not load comments.';
      this.emitError(error);
    }
  }

  private async prepareTurnstile(): Promise<void> {
    try {
      await loadTurnstileScript();
    } catch {
      this.announce('The anti-spam challenge could not be loaded.');
      return;
    }
    this.requestUpdate();
    await this.updateComplete;
    this.renderTurnstileWidget();
  }

  private renderTurnstileWidget(): void {
    const challenge = this._challenge;
    const turnstile = globalThis.turnstile;
    if (challenge === null || this._turnstileWidgetId !== null || !turnstile) {
      return;
    }
    const container = this.renderRoot.querySelector<HTMLElement>('[data-turnstile]');
    if (container === null) {
      return;
    }
    this._turnstileWidgetId = turnstile.render(container, {
      sitekey: challenge.siteKey,
      callback: (token) => {
        this._challengeToken = token;
      },
      'expired-callback': () => {
        this._challengeToken = null;
      },
      'error-callback': () => {
        this._challengeToken = null;
      },
    });
  }

  private resetTurnstile(): void {
    if (this._turnstileWidgetId !== null && globalThis.turnstile) {
      globalThis.turnstile.reset(this._turnstileWidgetId);
    }
    this._challengeToken = null;
  }

  private emit<T>(type: string, detail: T): void {
    this.dispatchEvent(new CustomEvent<T>(type, { bubbles: true, composed: true, detail }));
  }

  private emitError(error: unknown): void {
    const detail: BluaErrorDetail =
      error instanceof BluaApiError
        ? { code: error.code, message: error.message }
        : { code: 'client_error', message: error instanceof Error ? error.message : 'Error.' };
    this.emit('blua:error', detail);
  }

  private announce(message: string): void {
    this._announcement = message;
  }

  protected override render() {
    const roots = this.apiMode
      ? this._threads
      : [...this._threads].sort((left, right) =>
          this._sort === 'newest'
            ? Date.parse(right.createdAt) - Date.parse(left.createdAt)
            : Date.parse(left.createdAt) - Date.parse(right.createdAt),
        );

    return html`
      <section class="root" aria-labelledby="blua-heading">
        <p class="sr-only" role="status" aria-live="polite">${this._announcement}</p>

        <header class="heading-row">
          <div class="heading-copy">
            <h2 id="blua-heading">${this.heading}</h2>
            <span class="count-pill">${this._totalCount}</span>
            ${
              this.preview
                ? html`<span class="preview-pill">${icon(Sparkles, 12)} Preview</span>`
                : nothing
            }
          </div>

          <label class="sort-wrap" part="sort">
            <span class="sr-only">Sort comments</span>
            <select
              .value=${this._sort}
              @change=${this.handleSortChange}
              aria-label="Sort comments"
            >
              <option value="newest">Newest</option>
              <option value="oldest">Oldest</option>
            </select>
            ${icon(ChevronDown, 15)}
          </label>
        </header>

        ${this.renderComposer()} ${this.renderThreadArea(roots)}
      </section>
    `;
  }

  private renderThreadArea(roots: readonly BluaCommentView[]) {
    if (this._loading) {
      return html`
        <div class="skeleton-list" aria-hidden="true">
          ${[0, 1, 2].map(
            () => html`
              <div class="skeleton-row">
                <span class="skeleton-avatar"></span>
                <div class="skeleton-lines">
                  <span class="skeleton-line"></span>
                  <span class="skeleton-line short"></span>
                </div>
              </div>
            `,
          )}
        </div>
      `;
    }

    if (this._loadError !== null) {
      return html`
        <div class="error-state">
          <span class="empty-icon" aria-hidden="true">🌧️</span>
          <strong>Comments could not be loaded</strong>
          <span>${this._loadError}</span>
          <button class="retry-button" type="button" @click=${() => void this.loadBootstrap()}>
            Try again
          </button>
        </div>
      `;
    }

    if (roots.length === 0) {
      return html`
        <div class="empty-state">
          <span class="empty-icon" aria-hidden="true">💬</span>
          <strong>No comments yet — be the first!</strong>
          <span>Your comment can be the first one here.</span>
        </div>
      `;
    }

    return html`
      <ol class="comments-list" aria-label="Comments">
        ${roots.map((comment) => this.renderRootComment(comment))}
      </ol>
      ${
        this.apiMode && this._nextCursor !== null
          ? html`
              <div class="load-more-roots">
                <button
                  class="more-button"
                  type="button"
                  ?disabled=${this._loadingMore}
                  @click=${() => void this.loadMoreRoots()}
                >
                  ${this._loadingMore ? 'Loading…' : 'Load more comments'}
                </button>
              </div>
            `
          : nothing
      }
    `;
  }

  private renderRootComment(comment: BluaCommentView) {
    const remainingReplies = comment.replyCount - comment.replies.length;
    return html`
      <li class="root-item">
        ${this.renderCommentArticle(comment, false)}
        ${
          comment.replies.length > 0 || (this.apiMode && remainingReplies > 0)
            ? this.renderThreadWrap(comment, remainingReplies)
            : nothing
        }
      </li>
    `;
  }

  private renderThreadWrap(comment: BluaCommentView, remainingReplies: number) {
    return html`
      <div class="thread-wrap">
        ${comment.replies.length > 0 ? this.renderRepliesList(comment) : nothing}
        ${
          this.apiMode && remainingReplies > 0
            ? html`
                <button
                  class="more-button"
                  type="button"
                  ?disabled=${this._loadingMore}
                  @click=${() => void this.loadMoreReplies(comment)}
                >
                  View ${remainingReplies} more ${remainingReplies === 1 ? 'reply' : 'replies'}
                </button>
              `
            : nothing
        }
      </div>
    `;
  }

  private renderRepliesList(comment: BluaCommentView) {
    return html`
      <ol class="replies-list" aria-label=${`Replies to ${comment.authorName}`}>
        ${comment.replies.map(
          (reply) => html` <li class="reply-item">${this.renderCommentArticle(reply, true)}</li> `,
        )}
      </ol>
    `;
  }

  private renderCommentArticle(comment: BluaCommentView, isReply: boolean) {
    const tombstone = comment.status === 'deleted';
    // Tombstones have no author name; hide the reply chip when the target's
    // name is empty instead of rendering a dangling "→ @".
    const replyToAuthor = comment.replyToId
      ? (findView(this._threads, comment.replyToId)?.authorName ?? '')
      : '';
    const replyToName = replyToAuthor === '' ? null : replyToAuthor;
    return html`
      <article part="comment ${isReply ? 'reply' : ''}">
        <div class="comment-grid">
          <span class="avatar ${tombstone ? 'tombstone' : comment.avatarTone}" aria-hidden="true"
            >${tombstone ? '·' : comment.initials}</span
          >
          <div class="comment-main">
            <header class="author-row" part="author">
              ${
                tombstone
                  ? html`<span class="author-name">Deleted comment</span>`
                  : comment.authorUrl
                    ? html`<a
                        class="author-name"
                        href=${comment.authorUrl}
                        rel="nofollow ugc noopener"
                        target="_blank"
                        >${comment.authorName}</a
                      >`
                    : html`<span class="author-name">${comment.authorName}</span>`
              }
              ${
                replyToName !== null
                  ? html`<span class="reply-chip">→ @${replyToName}</span>`
                  : nothing
              }
              ${
                comment.authorBadge
                  ? html`<span class="badge author">${comment.authorBadge}</span>`
                  : nothing
              }
              ${
                comment.status === 'pending'
                  ? html`<span class="badge pending">pending</span>`
                  : nothing
              }
              <time datetime=${comment.createdAt}
                >${formatRelativeTime(comment.createdAt, this.locale)}</time
              >
            </header>

            ${
              tombstone
                ? html`<p class="tombstone">This comment was deleted.</p>`
                : html`
                    <!-- SafeCommentHtml sink — server-rendered and sanitized by
                       @blua/domain renderMarkdown; never inject unsanitized
                       strings here. -->
                    <div class="comment-content" part="content">${unsafeHTML(comment.html)}</div>
                  `
            }
            ${tombstone ? nothing : this.renderActions(comment)}
            ${
              this._confirmDeleteId === comment.id
                ? html`
                    <span class="confirm-delete" role="group" aria-label="Confirm delete">
                      Delete this comment?
                      <button type="button" @click=${() => void this.confirmDelete(comment.id)}>
                        Delete
                      </button>
                      <button type="button" @click=${this.cancelDelete}>Cancel</button>
                    </span>
                  `
                : nothing
            }
          </div>
        </div>
      </article>
    `;
  }

  private renderActions(comment: BluaCommentView) {
    const upActive = comment.viewerVote === 'up';
    const downActive = comment.viewerVote === 'down';
    return html`
      <footer class="comment-actions" part="actions">
        <button
          class="action-button"
          type="button"
          aria-pressed=${String(upActive)}
          aria-label=${`${upActive ? 'Remove like from' : 'Like'} comment by ${comment.authorName}`}
          @click=${() => void this.toggleVote(comment, 'up')}
        >
          ${icon(Heart, 16, upActive)}
          <span>${comment.upVotes}</span>
        </button>
        <button
          class="action-button"
          type="button"
          aria-pressed=${String(downActive)}
          aria-label=${`${downActive ? 'Remove downvote from' : 'Downvote'} comment by ${comment.authorName}`}
          @click=${() => void this.toggleVote(comment, 'down')}
        >
          ${icon(ThumbsDown, 16, downActive)}
          <span>${comment.downVotes}</span>
        </button>
        <button
          class="action-button"
          type="button"
          aria-label=${`Reply to ${comment.authorName}`}
          @click=${(event: MouseEvent) => this.beginReply(event, comment)}
        >
          ${icon(Reply, 16)}
          <span>Reply</span>
        </button>
        ${
          comment.own
            ? html`
                <button
                  class="action-button"
                  type="button"
                  aria-label="Edit your comment"
                  @click=${() => this.beginEdit(comment)}
                >
                  ${icon(Pencil, 16)}
                  <span>Edit</span>
                </button>
                <button
                  class="action-button danger"
                  type="button"
                  aria-label="Delete your comment"
                  @click=${() => this.requestDelete(comment.id)}
                >
                  ${icon(Trash2, 16)}
                  <span>Delete</span>
                </button>
              `
            : nothing
        }
      </footer>
    `;
  }

  private renderComposer() {
    const editing = this._editingId !== null;
    const name = this._guestName.trim() || 'Guest';
    const submitDisabled =
      this._submitting ||
      this._draft.trim().length === 0 ||
      (this.apiMode && !editing && this._guestName.trim().length === 0) ||
      (this.apiMode && !editing && this._challenge !== null && this._challengeToken === null);
    return html`
      <form class="composer" part="composer" @submit=${this.handleSubmit}>
        <div class="composer-top">
          <span class="avatar ${avatarToneForName(name)}" aria-hidden="true"
            >${initialsForName(name)}</span
          >
          <span>
            <strong class="composer-title">
              ${editing ? 'Edit your comment' : 'Join the conversation'}
            </strong>
            <span class="composer-identity">
              ${this.apiMode ? `Posting as ${name}` : 'Local preview — nothing leaves this page'}
            </span>
          </span>
        </div>

        ${
          this._replyTarget
            ? html`
                <div class="context-chip">
                  ${icon(Reply, 15)}
                  <span>Replying to ${this._replyTarget.authorName}</span>
                  <button
                    class="chip-close"
                    type="button"
                    title="Cancel reply"
                    aria-label="Cancel reply"
                    @click=${this.cancelReply}
                  >
                    ${icon(X, 16)}
                  </button>
                </div>
              `
            : nothing
        }
        ${
          editing
            ? html`
                <div class="context-chip">
                  ${icon(Pencil, 15)}
                  <span>Editing your comment</span>
                  <button
                    class="chip-close"
                    type="button"
                    title="Cancel edit"
                    aria-label="Cancel edit"
                    @click=${this.cancelEdit}
                  >
                    ${icon(X, 16)}
                  </button>
                </div>
              `
            : nothing
        }
        ${!editing ? this.renderGuestRow() : nothing}

        <input
          class="hp-field"
          type="text"
          tabindex="-1"
          aria-hidden="true"
          autocomplete="off"
          .value=${this._honeypot}
          @input=${(event: InputEvent) => {
            this._honeypot = (event.currentTarget as HTMLInputElement).value;
          }}
        />

        <div class="input-frame">
          <label class="sr-only" for="blua-comment-draft">Comment</label>
          <textarea
            id="blua-comment-draft"
            data-composer-input
            maxlength=${DRAFT_MAX_LENGTH}
            placeholder="Share what stood out to you…"
            .value=${this._draft}
            aria-describedby="blua-character-count"
            @input=${this.handleDraftInput}
            @keydown=${this.handleDraftKeydown}
          ></textarea>

          <div class="composer-toolbar" part="composer-toolbar" aria-label="Comment formatting">
            ${this.renderFormatButton(Bold, 'Bold', 'bold')}
            ${this.renderFormatButton(Italic, 'Italic', 'italic')}
            ${this.renderFormatButton(Code, 'Code', 'code')}
            ${this.renderFormatButton(Link, 'Insert link', 'link')}
            <span class="tool-separator" aria-hidden="true"></span>
            <button
              class="tool-button"
              type="button"
              title="Add emoji"
              aria-label="Add emoji"
              aria-expanded=${String(this._emojiOpen)}
              aria-controls="blua-emoji-panel"
              @click=${this.toggleEmojiPanel}
            >
              ${icon(Smile)}
            </button>
            <span class="character-count" id="blua-character-count">
              ${this._draft.length} / ${DRAFT_MAX_LENGTH}
            </span>
          </div>
        </div>

        ${
          this._emojiOpen
            ? html`
                <div class="emoji-panel" id="blua-emoji-panel" role="group" aria-label="Emoji">
                  ${emojiChoices.map(
                    ([key, label, emoji]) => html`
                      <button
                        class="emoji-button"
                        type="button"
                        title=${label}
                        aria-label=${`Add ${label.toLowerCase()} emoji`}
                        data-emoji=${key}
                        @click=${() => this.insertEmoji(emoji)}
                      >
                        ${emoji}
                      </button>
                    `,
                  )}
                </div>
              `
            : nothing
        }
        ${
          this.apiMode && this._challenge !== null
            ? html`
                <div class="turnstile-wrap" data-turnstile aria-label="Anti-spam challenge"></div>
              `
            : nothing
        }

        <div class="composer-footer">
          <span class="composer-note">Markdown supported · ⌘/Ctrl+Enter to post</span>
          <button class="submit-button" type="submit" ?disabled=${submitDisabled}>
            ${icon(Send, 16)}
            ${
              this._submitting
                ? 'Posting…'
                : editing
                  ? 'Save edit'
                  : this._replyTarget
                    ? 'Post reply'
                    : 'Post comment'
            }
          </button>
        </div>
      </form>
    `;
  }

  private renderGuestRow() {
    return html`
      <div class="guest-row">
        <label class="sr-only" for="blua-guest-name">Display name</label>
        <input
          id="blua-guest-name"
          class="guest-input"
          type="text"
          maxlength="80"
          placeholder="Your name"
          autocomplete="nickname"
          .value=${this._guestName}
          @input=${this.handleNameInput}
        />
        ${
          this._urlOpen
            ? html`
                <label class="sr-only" for="blua-guest-url">Website (optional)</label>
                <input
                  id="blua-guest-url"
                  class="guest-input"
                  type="url"
                  placeholder="https://your-site.example (optional)"
                  .value=${this._guestUrl}
                  @input=${this.handleUrlInput}
                />
              `
            : html`
                <button class="url-toggle" type="button" @click=${this.openUrlInput}>
                  + Website
                </button>
              `
        }
      </div>
    `;
  }

  private readonly openUrlInput = (): void => {
    this._urlOpen = true;
  };

  private renderFormatButton(iconNode: IconNode, label: string, format: BluaDraftFormat) {
    return html`
      <button
        class="tool-button"
        type="button"
        title=${label}
        aria-label=${label}
        @click=${() => this.applyDraftFormat(format)}
      >
        ${icon(iconNode)}
      </button>
    `;
  }

  private readonly handleSortChange = (event: Event): void => {
    const target = event.currentTarget as HTMLSelectElement;
    this._sort = target.value === 'oldest' ? 'oldest' : 'newest';
    if (this.apiMode) {
      void this.loadBootstrap();
    }
  };

  private readonly handleNameInput = (event: InputEvent): void => {
    this._guestName = (event.currentTarget as HTMLInputElement).value;
    storageSet(this.nameKey, this._guestName);
  };

  private readonly handleUrlInput = (event: InputEvent): void => {
    this._guestUrl = (event.currentTarget as HTMLInputElement).value;
  };

  private readonly handleDraftInput = (event: InputEvent): void => {
    const input = event.currentTarget as HTMLTextAreaElement;
    this._draft = input.value;
    storageSet(this.draftKey, this._draft);
    input.style.height = 'auto';
    input.style.height = `${input.scrollHeight}px`;
  };

  private readonly handleDraftKeydown = (event: KeyboardEvent): void => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && this._draft.trim()) {
      event.preventDefault();
      void this.submitDraft();
    }
  };

  private readonly handleSubmit = (event: SubmitEvent): void => {
    event.preventDefault();
    void this.submitDraft();
  };

  private async submitDraft(): Promise<void> {
    if (this._editingId !== null) {
      await this.submitEdit();
      return;
    }
    await this.submitCreate();
  }

  private buildLocalView(content: string): BluaCommentView {
    const parent = this._replyTarget
      ? findView(this._threads, this._replyTarget.commentId)
      : undefined;
    const name = this._guestName.trim() || 'You';
    const rendered = renderMarkdown(content);
    const id = `local-${Date.now().toString(36)}`;
    return {
      id,
      parentId: this._replyTarget?.commentId ?? null,
      rootId: this._replyTarget?.rootId ?? id,
      replyToId: this._replyTarget?.commentId ?? null,
      depth: parent ? parent.depth + 1 : 0,
      authorName: name,
      initials: initialsForName(name),
      avatarTone: avatarToneForName(name),
      html: rendered.html,
      plainText: rendered.plainText,
      createdAt: new Date().toISOString(),
      status: 'published',
      upVotes: 0,
      downVotes: 0,
      replyCount: 0,
      viewerVote: null,
      own: true,
      replies: [],
    };
  }

  private insertView(view: BluaCommentView): void {
    if (view.parentId === null) {
      this._threads = [view, ...this._threads];
      return;
    }
    this._threads = updateView(this._threads, view.rootId, (root) => ({
      ...root,
      replyCount: root.id === view.parentId ? root.replyCount + 1 : root.replyCount,
      replies: [...root.replies, view],
    }));
    if (view.parentId !== view.rootId) {
      this._threads = updateView(this._threads, view.parentId, (parent) => ({
        ...parent,
        replyCount: parent.replyCount + 1,
      }));
    }
  }

  private async submitCreate(): Promise<void> {
    const content = this._draft.trim();
    if (!content || this._submitting) {
      return;
    }

    const detail: BluaCommentCreateDetail = {
      content,
      parentId: this._replyTarget?.commentId ?? null,
    };

    if (!this.apiMode) {
      const view = this.buildLocalView(content);
      this.insertView(view);
      this._totalCount += 1;
      this.finishSubmit(
        this._replyTarget ? `Reply posted to ${this._replyTarget.authorName}.` : 'Comment posted.',
      );
      this.emit('blua:comment-created', detail);
      return;
    }

    const name = this._guestName.trim();
    if (!name) {
      return;
    }
    const token = this._guestToken;
    const tempId = `pending-${crypto.randomUUID()}`;
    const rendered = renderMarkdown(content);
    const optimistic: BluaCommentView = {
      id: tempId,
      parentId: this._replyTarget?.commentId ?? null,
      rootId: this._replyTarget?.rootId ?? tempId,
      replyToId: this._replyTarget?.commentId ?? null,
      depth: 0,
      authorName: name,
      ...(this._guestUrl.trim() ? { authorUrl: this._guestUrl.trim() } : {}),
      initials: initialsForName(name),
      avatarTone: avatarToneForName(name),
      html: rendered.html,
      plainText: rendered.plainText,
      createdAt: new Date().toISOString(),
      status: 'published',
      upVotes: 0,
      downVotes: 0,
      replyCount: 0,
      viewerVote: null,
      own: true,
      replies: [],
    };
    this.insertView(optimistic);
    this._submitting = true;
    const timeToSubmitMs = Math.max(0, Date.now() - this._composerOpenedAt);
    const payload: CreateCommentPayload = {
      page: {
        key: this.pageKey,
        ...(this.pageTitle ? { title: this.pageTitle } : {}),
      },
      content: { format: 'markdown', value: content },
      author: {
        displayName: name,
        ...(this._guestUrl.trim() ? { websiteUrl: this._guestUrl.trim() } : {}),
      },
      client: {
        sdkVersion: SDK_VERSION,
        timeToSubmitMs,
        ...(this._honeypot ? { honeypot: this._honeypot } : {}),
      },
      ...(this._replyTarget
        ? { parentId: this._replyTarget.commentId, replyToId: this._replyTarget.commentId }
        : {}),
      ...(this._challenge !== null && this._challengeToken !== null
        ? {
            challenge: {
              provider: 'turnstile' as const,
              token: this._challengeToken,
              action: 'comment-create' as const,
            },
          }
        : {}),
    };

    try {
      const response = await this.requireClient().createComment(payload, {
        idempotencyKey: crypto.randomUUID(),
        ...(token !== null ? { guestToken: token } : {}),
      });
      if (response.guestToken !== undefined) {
        this._guestToken = response.guestToken;
        storageSet(this.tokenKey, response.guestToken);
      }
      const confirmed = { ...this.dtoToView(response.comment, []), own: true };
      this._threads = updateView(this._threads, tempId, () => confirmed);
      this._ownIds.add(response.comment.id);
      storageSet(this.ownKey, JSON.stringify([...this._ownIds]));
      this._versions.set(response.comment.id, 1);
      this._totalCount += 1;
      this.finishSubmit(
        response.disposition === 'pending'
          ? 'Comment submitted for review.'
          : this._replyTarget
            ? `Reply posted to ${this._replyTarget.authorName}.`
            : 'Comment posted.',
      );
      this.emit('blua:comment-created', detail);
    } catch (error) {
      this._threads = removeView(this._threads, tempId);
      this._draft = content;
      if (error instanceof BluaApiError && error.code === 'challenge_failed') {
        this.announce('The anti-spam challenge failed — please try again.');
        this.resetTurnstile();
      } else {
        this.announce('Could not post the comment. Please try again.');
      }
      this.emitError(error);
    } finally {
      this._submitting = false;
    }
  }

  private finishSubmit(announcement: string): void {
    this._draft = '';
    storageRemove(this.draftKey);
    this.resetTurnstile();
    this._emojiOpen = false;
    this._replyTarget = null;
    this._replyTrigger = null;
    this._editingId = null;
    this._composerOpenedAt = Date.now();
    this.announce(announcement);
    void this.updateComplete.then(() => {
      const input = this.composerInput();
      if (input) {
        input.style.height = 'auto';
      }
    });
  }

  private async submitEdit(): Promise<void> {
    const commentId = this._editingId;
    const content = this._draft.trim();
    if (commentId === null || !content || this._submitting) {
      return;
    }

    if (!this.apiMode) {
      const rendered = renderMarkdown(content);
      this._threads = updateView(this._threads, commentId, (comment) => ({
        ...comment,
        html: rendered.html,
        plainText: rendered.plainText,
      }));
      this.finishSubmit('Comment updated.');
      this.emit<BluaCommentUpdateDetail>('blua:comment-updated', { commentId, content });
      return;
    }

    if (this._guestToken === null) {
      this.announce('Cannot edit without a guest session.');
      return;
    }
    const version = this._versions.get(commentId) ?? 1;
    this._submitting = true;
    try {
      const response = await this.requireClient().updateComment(
        commentId,
        { content: { format: 'markdown', value: content }, version },
        this._guestToken,
      );
      const updated = this.dtoToView(response.comment, []);
      this._threads = updateView(this._threads, commentId, (comment) => ({
        ...updated,
        own: true,
        replies: comment.replies,
      }));
      this._versions.set(commentId, version + 1);
      this.finishSubmit('Comment updated.');
      this.emit<BluaCommentUpdateDetail>('blua:comment-updated', { commentId, content });
    } catch (error) {
      if (error instanceof BluaApiError && error.code === 'version_conflict') {
        this._editingId = null;
        this._draft = '';
        this.announce('This comment changed elsewhere — reloading.');
        await this.loadBootstrap();
      } else {
        this.announce('Could not update the comment. Please try again.');
        this.emitError(error);
      }
    } finally {
      this._submitting = false;
    }
  }

  private readonly beginReply = (event: MouseEvent, comment: BluaCommentView): void => {
    this._replyTrigger = event.currentTarget as HTMLElement;
    this._editingId = null;
    this._replyTarget = {
      commentId: comment.id,
      rootId: comment.rootId,
      authorName: comment.authorName,
    };
    this._composerOpenedAt = Date.now();
    this.announce(`Replying to ${comment.authorName}.`);
    void this.updateComplete.then(() => this.composerInput()?.focus());
  };

  private readonly cancelReply = (): void => {
    const trigger = this._replyTrigger;
    this._replyTarget = null;
    this._replyTrigger = null;
    this.announce('Reply cancelled.');
    void this.updateComplete.then(() => trigger?.focus());
  };

  private readonly beginEdit = (comment: BluaCommentView): void => {
    this._editingId = comment.id;
    this._replyTarget = null;
    this._draft = comment.plainText;
    this.announce('Editing your comment.');
    void this.updateComplete.then(() => this.composerInput()?.focus());
  };

  private readonly cancelEdit = (): void => {
    this._editingId = null;
    this._draft = '';
    this.announce('Edit cancelled.');
  };

  private readonly requestDelete = (commentId: string): void => {
    this._confirmDeleteId = commentId;
    this.announce('Confirm comment deletion.');
  };

  private readonly cancelDelete = (): void => {
    this._confirmDeleteId = null;
    this.announce('Delete cancelled.');
  };

  private async confirmDelete(commentId: string): Promise<void> {
    this._confirmDeleteId = null;
    const view = findView(this._threads, commentId);
    const tombstone = (view?.replyCount ?? 0) > 0;

    const applyDelete = (): void => {
      if (tombstone) {
        this._threads = updateView(this._threads, commentId, (comment) => ({
          ...comment,
          status: 'deleted' as const,
          html: '',
          plainText: '',
          authorName: '',
        }));
      } else {
        this._threads = removeView(this._threads, commentId);
        this._totalCount = Math.max(0, this._totalCount - 1);
        if (view?.parentId) {
          this._threads = updateView(this._threads, view.parentId, (parent) => ({
            ...parent,
            replyCount: Math.max(0, parent.replyCount - 1),
          }));
        }
      }
    };

    if (this.apiMode) {
      if (this._guestToken === null) {
        this.announce('Cannot delete without a guest session.');
        return;
      }
      try {
        await this.requireClient().deleteComment(commentId, this._guestToken);
      } catch (error) {
        this.announce('Could not delete the comment. Please try again.');
        this.emitError(error);
        return;
      }
    }
    applyDelete();
    this.announce('Comment deleted.');
    this.emit<BluaCommentDeleteDetail>('blua:comment-deleted', { commentId });
  }

  private async toggleVote(comment: BluaCommentView, value: BluaVoteValue): Promise<void> {
    const removing = comment.viewerVote === value;
    const next: BluaVoteValue | null = removing ? null : value;

    const apply = (vote: BluaVoteValue | null): void => {
      this._threads = updateView(this._threads, comment.id, (current) => {
        const upDelta = (vote === 'up' ? 1 : 0) - (current.viewerVote === 'up' ? 1 : 0);
        const downDelta = (vote === 'down' ? 1 : 0) - (current.viewerVote === 'down' ? 1 : 0);
        return {
          ...current,
          viewerVote: vote,
          upVotes: Math.max(0, current.upVotes + upDelta),
          downVotes: Math.max(0, current.downVotes + downDelta),
        };
      });
    };

    apply(next);
    this.emit<BluaVoteDetail>('blua:voted', { commentId: comment.id, value: next });

    if (!this.apiMode) {
      this.announce(
        removing ? 'Vote removed.' : next === 'up' ? 'Liked this comment.' : 'Vote recorded.',
      );
      return;
    }
    if (this._guestToken === null) {
      apply(comment.viewerVote);
      this.announce('Post a comment first to vote.');
      return;
    }
    try {
      const response = await this.requireClient().vote(comment.id, next, this._guestToken);
      const confirmed = this.dtoToView(response.comment, []);
      this._threads = updateView(this._threads, comment.id, (current) => ({
        ...confirmed,
        own: current.own,
        replies: current.replies,
      }));
      this.announce(
        next === null ? 'Vote removed.' : next === 'up' ? 'Liked this comment.' : 'Vote recorded.',
      );
    } catch (error) {
      apply(comment.viewerVote);
      this.announce('Vote failed. Please try again.');
      this.emitError(error);
    }
  }

  private async loadMoreRoots(): Promise<void> {
    if (this._nextCursor === null || this._loadingMore) {
      return;
    }
    this._loadingMore = true;
    try {
      const response = await this.requireClient().listComments(this._sort, this._nextCursor);
      const existing = new Set(this._threads.map((root) => root.id));
      const fresh = response.threads.roots
        .filter((root) => !existing.has(root.id))
        .map((root) => this.dtoToView(root, response.threads.repliesByRoot[root.id] ?? []));
      this._threads = [...this._threads, ...fresh];
      this._nextCursor = response.threads.nextCursor;
    } catch (error) {
      this.announce('Could not load more comments.');
      this.emitError(error);
    } finally {
      this._loadingMore = false;
    }
  }

  private async loadMoreReplies(root: BluaCommentView): Promise<void> {
    if (this._loadingMore) {
      return;
    }
    this._loadingMore = true;
    try {
      const cursor = this._replyCursors[root.id] ?? undefined;
      const response = await this.requireClient().loadReplies(root.id, cursor);
      const existing = new Set(root.replies.map((reply) => reply.id));
      const fresh = response.replies
        .filter((reply) => !existing.has(reply.id))
        .map((reply) => this.dtoToView(reply, []));
      this._threads = updateView(this._threads, root.id, (current) => ({
        ...current,
        replies: [...current.replies, ...fresh],
      }));
      this._replyCursors = { ...this._replyCursors, [root.id]: response.nextCursor };
    } catch (error) {
      this.announce('Could not load more replies.');
      this.emitError(error);
    } finally {
      this._loadingMore = false;
    }
  }

  private readonly toggleEmojiPanel = (): void => {
    this._emojiOpen = !this._emojiOpen;
  };

  private insertEmoji(emoji: string): void {
    const input = this.composerInput();
    const start = input?.selectionStart ?? this._draft.length;
    const end = input?.selectionEnd ?? start;
    this._draft = `${this._draft.slice(0, start)}${emoji}${this._draft.slice(end)}`;
    storageSet(this.draftKey, this._draft);
    this._emojiOpen = false;
    const cursor = start + emoji.length;
    void this.updateComplete.then(() => {
      const nextInput = this.composerInput();
      nextInput?.focus();
      nextInput?.setSelectionRange(cursor, cursor);
    });
  }

  private applyDraftFormat(format: BluaDraftFormat): void {
    const input = this.composerInput();
    const formatted = formatDraft(
      this._draft,
      input?.selectionStart ?? this._draft.length,
      input?.selectionEnd ?? this._draft.length,
      format,
    );
    this._draft = formatted.value;
    storageSet(this.draftKey, this._draft);
    void this.updateComplete.then(() => {
      const nextInput = this.composerInput();
      nextInput?.focus();
      nextInput?.setSelectionRange(formatted.selectionStart, formatted.selectionEnd);
    });
  }

  private composerInput(): HTMLTextAreaElement | null {
    return this.renderRoot.querySelector<HTMLTextAreaElement>('[data-composer-input]');
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'blua-comments': BluaComments;
  }
}
