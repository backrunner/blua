import { commentImageHint, validateCommentImageInput } from './comment-image-input.js';
import { COMMENT_IMAGE_TYPES } from '@blua/contracts/comment-media';
import {
  commentImageBounds,
  commentImageSize,
  commentImageUrl,
  parseBootstrapScript,
} from './ssr.js';
import { translate } from './widget-messages.js';
import { whenNear } from './viewport.js';
import { takeBootstrap } from './bootstrap-request.js';
import { renderMarkdown } from '@blua/domain';
import {
  Bold,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  CircleUser,
  Code,
  Heart,
  ImagePlus,
  Info,
  Italic,
  Lock,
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
import { LitElement, css, html, nothing, render, unsafeCSS, type PropertyValues } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { ifDefined } from 'lit/directives/if-defined.js';
import { guard } from 'lit/directives/guard.js';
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
import { frameSiteFetch } from './frame-request.js';
import type { BluaPluginErrorDetail, BluaRenderPlugin } from './plugins.js';
import { createPreviewComments } from './preview-data.js';
import { formatRelativeTime } from './relative-time.js';
import {
  BLUA_DARK_THEME,
  BLUA_DEFAULT_THEME,
  BLUA_THEME_TOKEN_NAMES,
  type BluaThemeMode,
  type BluaThemeTokens,
} from './theme.js';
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

function icon(iconNode: IconNode, size = 17, filled = false) {
  return guard([iconNode, size, filled], () =>
    createElement(iconNode, {
      width: size,
      height: size,
      'stroke-width': 2,
      fill: filled ? 'currentColor' : 'none',
      'aria-hidden': 'true',
      focusable: 'false',
    }),
  );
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

function safeHttpUrl(value: string | undefined | null): string | undefined {
  if (!value) return undefined;
  const parsed = URL.parse(value);
  if (
    !parsed ||
    parsed.username ||
    parsed.password ||
    (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')
  )
    return undefined;
  return value;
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
  readonly action: string;
  readonly sitekey: string;
  readonly callback: (token: string) => void;
  readonly 'expired-callback': () => void;
  readonly 'error-callback': () => void;
}

interface TurnstileApi {
  render(element: HTMLElement, options: TurnstileRenderOptions): string;
  reset(widgetId: string): void;
  remove(widgetId: string): void;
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

type BluaToastTone = 'success' | 'error' | 'info';

export class BluaComments extends LitElement {
  static override properties = {
    comments: { attribute: false },
    plugins: { attribute: false },
    theme: { type: String, reflect: true },
    themeTokens: { attribute: false },
    frameParentOrigin: { attribute: false },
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
    _hasImage: { state: true },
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
    _accountOpen: { state: true },
    _imageOpen: { state: true },
    _toast: { state: true },
    _composerError: { state: true },
    _pageLocked: { state: true },
    _imagesEnabled: { state: true },
    _privacyUrl: { state: true },
    _challenge: { state: true },
    _loadingReplies: { state: true },
  };

  static override styles = css`
    :host([hidden]) {
      display: none;
    }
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

    :host([theme='dark']) {
      color-scheme: dark;
      ${unsafeCSS(darkAutoVars)}
    }

    @media (prefers-color-scheme: dark) {
      :host(:not([theme='light'])) {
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
      color: var(--blua-color-text, inherit);
      font-family: var(--blua-font-family, inherit);
      padding: 28px;
      border: 1px solid var(--blua-color-border, var(--blua-auto-color-border));
      border-radius: calc(var(--blua-radius-card, var(--blua-auto-radius-card)) + 6px);
      background: var(--blua-color-canvas, var(--blua-auto-color-canvas));
    }

    .heading-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px 16px;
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
      overflow-wrap: break-word;
      text-wrap: balance;
    }

    .comment-content img {
      ${unsafeCSS(commentImageBounds)};
    }

    .comment-image {
      display: block;
      ${unsafeCSS(commentImageBounds)};
      margin-block: 10px 2px;
      border: 1px solid var(--blua-color-border, var(--blua-auto-color-border));
      border-radius: var(--blua-radius-control, var(--blua-auto-radius-control));
    }

    .heading-tools {
      display: flex;
      flex: 0 0 auto;
      margin-inline-start: auto;
      align-items: center;
      gap: 8px;
    }

    .header-button {
      display: inline-flex;
      min-height: 44px;
      align-items: center;
      gap: 7px;
      padding: 0 14px;
      border: 1px solid var(--blua-color-border, var(--blua-auto-color-border));
      border-radius: var(--blua-radius-control, var(--blua-auto-radius-control));
      background: var(--blua-color-surface, var(--blua-auto-color-surface));
      box-shadow: var(--blua-shadow-control, var(--blua-auto-shadow-control));
      color: var(--blua-color-text-muted, var(--blua-auto-color-text-muted));
      cursor: pointer;
      font-size: 13px;
      font-weight: 700;
    }

    .header-button:hover,
    .header-button[aria-expanded='true'] {
      background: var(--blua-color-primary-soft, var(--blua-auto-color-primary-soft));
      color: var(--blua-color-accent, var(--blua-auto-color-accent));
    }

    blua-account-panel {
      margin-block: 0 14px;
    }

    .lock-notice {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 10px;
      padding: 14px 16px;
      border: 1px dashed var(--blua-color-border, var(--blua-auto-color-border));
      border-radius: var(--blua-radius-card, var(--blua-auto-radius-card));
      background: var(--blua-color-surface-soft, var(--blua-auto-color-surface-soft));
      color: var(--blua-color-text-muted, var(--blua-auto-color-text-muted));
      font-size: 13px;
      font-weight: 650;
    }

    .lock-notice .privacy-link {
      margin-inline-start: auto;
    }

    .privacy-link {
      color: var(--blua-color-text-muted, var(--blua-auto-color-text-muted));
      text-decoration-color: var(--blua-color-border, var(--blua-auto-color-border));
      text-underline-offset: 2px;
    }

    .privacy-link:hover {
      color: var(--blua-color-accent, var(--blua-auto-color-accent));
    }

    .composer-note .privacy-link::before {
      content: '·';
      display: inline-block;
      margin-inline: 4px;
      color: var(--blua-color-text-subtle, var(--blua-auto-color-text-subtle));
    }

    .compose-collapsed {
      display: flex;
      width: 100%;
      min-height: 60px;
      align-items: center;
      gap: 12px;
      padding: 8px 16px 8px 8px;
      border: 1px solid var(--blua-color-border, var(--blua-auto-color-border));
      border-radius: var(--blua-radius-card, var(--blua-auto-radius-card));
      background: var(--blua-color-surface, var(--blua-auto-color-surface));
      color: var(--blua-color-text-subtle, var(--blua-auto-color-text-subtle));
      cursor: text;
      font-size: 14px;
      text-align: start;
    }

    .compose-collapsed .avatar {
      width: 40px;
      height: 40px;
    }

    .compose-collapsed:hover {
      border-color: var(--blua-color-accent, var(--blua-auto-color-accent));
      color: var(--blua-color-text-muted, var(--blua-auto-color-text-muted));
    }

    .composer.inline {
      margin-block-start: 10px;
      padding: 14px;
      box-shadow: var(--blua-shadow-control, var(--blua-auto-shadow-control));
    }

    .composer.inline .context-chip {
      min-height: 36px;
      padding-block: 4px;
    }

    .composer-buttons {
      display: inline-flex;
      flex: 0 0 auto;
      gap: 8px;
      margin-inline-start: auto;
    }

    .composer-buttons button {
      white-space: nowrap;
    }

    .secondary-button {
      min-height: 44px;
      padding: 0 15px;
      border: 1px solid var(--blua-color-border, var(--blua-auto-color-border));
      border-radius: var(--blua-radius-control, var(--blua-auto-radius-control));
      background: transparent;
      color: var(--blua-color-text-muted, var(--blua-auto-color-text-muted));
      cursor: pointer;
      font-size: 13px;
      font-weight: 700;
    }

    .secondary-button:hover {
      background: var(--blua-color-surface-hover, var(--blua-auto-color-surface-hover));
      color: var(--blua-color-text, var(--blua-auto-color-text));
    }

    .composer-error {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      margin-block-start: 12px;
      padding: 10px 12px;
      border-radius: var(--blua-radius-control, var(--blua-auto-radius-control));
      background: var(--blua-color-danger-soft, var(--blua-auto-color-danger-soft));
      color: var(--blua-color-danger, var(--blua-auto-color-danger));
      font-size: 13px;
      font-weight: 650;
      line-height: 1.4;
    }

    .composer-error svg {
      flex: 0 0 auto;
      margin-block-start: 1px;
    }

    .image-picker {
      display: grid;
      gap: 10px;
      margin-block-start: 10px;
      padding: 12px;
      border: 1px dashed var(--blua-color-border, var(--blua-auto-color-border));
      border-radius: var(--blua-radius-control, var(--blua-auto-radius-control));
      background: var(--blua-color-surface-soft, var(--blua-auto-color-surface-soft));
      font-size: 13px;
    }

    .image-field {
      display: grid;
      gap: 5px;
    }

    .image-field > span {
      color: var(--blua-color-text-muted, var(--blua-auto-color-text-muted));
      font-size: 12px;
      font-weight: 700;
    }

    .image-field input[type='file'] {
      width: 100%;
      min-width: 0;
      max-width: 100%;
      font-size: 12px;
    }

    .image-field input[type='file']::file-selector-button {
      min-height: 36px;
      margin-inline-end: 10px;
      padding: 0 12px;
      border: 1px solid var(--blua-color-border, var(--blua-auto-color-border));
      border-radius: 10px;
      background: var(--blua-color-surface, var(--blua-auto-color-surface));
      color: var(--blua-color-text, var(--blua-auto-color-text));
      cursor: pointer;
      font: inherit;
      font-weight: 700;
    }

    .image-footer {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 6px 12px;
    }

    .image-footer small {
      color: var(--blua-color-text-subtle, var(--blua-auto-color-text-subtle));
      font-size: 11px;
    }

    .text-button {
      min-height: 36px;
      padding: 0 8px;
      border: 0;
      border-radius: 9px;
      background: transparent;
      color: var(--blua-color-danger, var(--blua-auto-color-danger));
      cursor: pointer;
      font-size: 12px;
      font-weight: 750;
    }

    .text-button:hover {
      background: var(--blua-color-danger-soft, var(--blua-auto-color-danger-soft));
    }

    .toast-region {
      position: sticky;
      z-index: 2;
      inset-block-end: 12px;
      display: flex;
      height: 0;
      justify-content: center;
      pointer-events: none;
    }

    .toast {
      position: absolute;
      inset-block-end: 0;
      display: flex;
      max-width: min(100%, 440px);
      align-items: center;
      gap: 9px;
      padding: 8px 8px 8px 14px;
      border: 1px solid var(--blua-color-border, var(--blua-auto-color-border));
      border-radius: var(--blua-radius-control, var(--blua-auto-radius-control));
      background: var(--blua-color-surface, var(--blua-auto-color-surface));
      box-shadow: var(--blua-shadow-card, var(--blua-auto-shadow-card));
      font-size: 13px;
      font-weight: 650;
      line-height: 1.4;
      pointer-events: auto;
    }

    .toast > svg {
      flex: 0 0 auto;
    }

    .toast.success > svg {
      color: var(--blua-color-success, var(--blua-auto-color-success));
    }

    .toast.info > svg {
      color: var(--blua-color-accent, var(--blua-auto-color-accent));
    }

    .toast.error {
      border-color: color-mix(
        in oklch,
        var(--blua-color-danger, var(--blua-auto-color-danger)) 35%,
        transparent
      );
    }

    .toast.error > svg {
      color: var(--blua-color-danger, var(--blua-auto-color-danger));
    }

    .toast-close {
      display: grid;
      width: 32px;
      height: 32px;
      flex: 0 0 auto;
      place-items: center;
      padding: 0;
      border: 0;
      border-radius: 9px;
      background: transparent;
      color: var(--blua-color-text-subtle, var(--blua-auto-color-text-subtle));
      cursor: pointer;
    }

    .toast-close:hover {
      background: var(--blua-color-surface-hover, var(--blua-auto-color-surface-hover));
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

    .avatar img {
      width: 100%;
      height: 100%;
      min-width: 0;
      min-height: 0;
      object-fit: cover;
      border-radius: inherit;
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

    .tool-button:disabled {
      cursor: default;
      opacity: 0.4;
    }

    .tool-button:hover:not(:disabled),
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
      flex-wrap: wrap;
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

    .character-count.near-limit {
      color: var(--blua-color-warning, var(--blua-auto-color-warning));
      font-weight: 700;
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
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px 16px;
      margin-block-start: 14px;
    }

    .composer-note {
      flex: 1 1 240px;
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

    .action-button:hover:not(:disabled) {
      background: var(--blua-color-surface-hover, var(--blua-auto-color-surface-hover));
      color: var(--blua-color-accent, var(--blua-auto-color-accent));
    }

    .action-button:disabled {
      cursor: default;
      opacity: 0.5;
    }

    .action-button.danger:hover:not(:disabled) {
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

      .toast {
        animation: blua-toast-in 180ms ease-out;
      }

      @keyframes blua-toast-in {
        from {
          opacity: 0;
          translate: 0 8px;
        }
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
      .toast,
      .header-button,
      .compose-collapsed,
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

      /* Stacked footer: the note's row basis must not become a height. */
      .composer-note {
        flex: 0 0 auto;
      }

      .composer-buttons {
        display: flex;
        margin-inline-start: 0;
      }

      .submit-button {
        flex: 1 1 auto;
      }

      .header-button span {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
      }

      .header-button {
        width: 44px;
        justify-content: center;
        padding: 0;
      }

      .thread-wrap {
        margin-inline-start: 8px;
        padding-inline-start: 14px;
      }

      /* Compact toolbar: smaller tool buttons; the counter appears only near
         the limit. */
      .tool-button {
        width: 38px;
      }

      .tool-separator {
        margin-inline: 2px;
      }

      .character-count.quiet {
        display: none;
      }

      /* An inline reply/edit composer uses the full thread width instead of
         inheriting the avatar indentation of the comment it belongs to. */
      .root-item > article .composer.inline {
        margin-inline-start: -57px;
      }

      .reply-item .composer.inline {
        margin-inline-start: -48px;
      }
    }

    @container (max-width: 24rem) {
      .root {
        padding: 12px;
        border-radius: var(--blua-radius-card, var(--blua-auto-radius-card));
      }

      .heading-row {
        gap: 10px;
      }

      h2 {
        font-size: 19px;
      }

      .sort-wrap select {
        min-width: 0;
        padding-inline: 12px 32px;
      }

      .sort-wrap svg {
        inset-inline-end: 10px;
      }

      .comment-grid {
        grid-template-columns: 36px minmax(0, 1fr);
        gap: 10px;
      }

      .comment-grid > .avatar {
        width: 36px;
        height: 36px;
        border-radius: 12px;
      }

      .reply-item .comment-grid {
        grid-template-columns: 30px minmax(0, 1fr);
        gap: 9px;
      }

      .reply-item .avatar {
        width: 30px;
        height: 30px;
        border-radius: 10px;
        font-size: 10px;
      }

      textarea {
        font-size: 16px;
      }

      .tool-button {
        width: 34px;
      }

      .tool-separator {
        display: none;
      }

      .root-item > article .composer.inline {
        margin-inline-start: -46px;
      }

      .reply-item .composer.inline {
        margin-inline-start: -39px;
      }

      .composer.inline {
        padding: 12px;
      }

      .composer.inline .composer-note {
        display: none;
      }
    }
  `;

  declare comments: readonly BluaCommentView[];
  declare plugins: readonly BluaRenderPlugin[];
  declare theme: BluaThemeMode;
  declare themeTokens: BluaThemeTokens | undefined;
  /** @internal Only set by the hosted iframe document. */
  declare frameParentOrigin: string;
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
  declare private _hasImage: boolean;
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
  declare private _accountOpen: boolean;
  declare private _imageOpen: boolean;
  declare private _toast: { text: string; tone: BluaToastTone } | null;
  declare private _composerError: string;

  declare private _pageLocked: boolean;
  declare private _imagesEnabled: boolean;
  private readonly _pendingVotes = new Set<string>();
  declare private _privacyUrl: string | undefined;
  declare private _challenge: ApiSiteChallenge | null;
  declare private _loadingReplies: ReadonlySet<string>;
  private _activated = false;
  private _stopObserving: (() => void) | undefined;
  private _accountMounted = false;
  private _composerActive = false;
  private _preparingChallenge = false;
  private _client: BluaApiClient | null = null;
  private _viewEpoch = 0;
  private _bootstrapAbort: AbortController | undefined;
  private _restartBootstrap = false;
  private _hydratedFromSsr = false;
  private _turnstileWidgetId: string | null = null;
  private _guestToken: string | null = null;
  private _honeypot = '';
  private _ownIds = new Set<string>();
  private _versions = new Map<string, number>();
  private _replyTrigger: HTMLElement | null = null;
  private _composerOpenedAt = Date.now();
  // The top-level draft is parked while the composer is moved inline to reply
  // to or edit a comment, and restored when that inline session ends.
  private _stashedDraft: string | null = null;
  private _turnstileContainer: HTMLElement | null = null;
  private _toastTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    super();
    this.comments = [];
    this.plugins = [];
    this.theme = 'auto';
    this.frameParentOrigin = '';
    this.endpoint = '';
    this.siteKey = '';
    this.pageKey = '';
    this.pageTitle = '';
    this.heading = '';
    this.locale = '';
    this.preview = false;
    this._hasImage = false;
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
    this._accountOpen = false;
    this._imageOpen = false;
    this._toast = null;
    this._composerError = '';
    this._pageLocked = false;
    this._imagesEnabled = false;
    this._privacyUrl = undefined;
    this._challenge = null;
    this._loadingReplies = new Set();
  }

  override disconnectedCallback(): void {
    clearTimeout(this._toastTimer);
    this._stopObserving?.();
    this._stopObserving = undefined;
    if (this._bootstrapAbort) {
      this._restartBootstrap = true;
      this._bootstrapAbort.abort();
    }
    if (this._activated) {
      super.disconnectedCallback();
      if (this._turnstileWidgetId) globalThis.turnstile?.remove(this._turnstileWidgetId);
      this._turnstileWidgetId = this._challengeToken = null;
      this._turnstileContainer = null;
      this._composerActive = false;
    }
  }

  override connectedCallback(): void {
    // Keep SSR light DOM readable until Lit actually takes over. If several
    // elements upgrade together, each starts its own work near the viewport.
    if (
      this._activated ||
      this.frameParentOrigin ||
      this.preview ||
      this.getAttribute('loading') === 'eager'
    ) {
      this.activate();
    } else {
      this._stopObserving = whenNear(this, () => this.activate());
    }
  }

  private activate() {
    this._activated = true;
    super.connectedCallback();
    this.locale ||= document.documentElement.lang || navigator.language || 'en';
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
      this.restoreOwnIds();
      // SSR hydrate: a server-rendered page embeds the bootstrap payload and
      // a static fallback list as light-DOM children; adopt them so the first
      // render already shows the comments (no fetch, no skeleton flash).
      const ssrBootstrap = this.readSsrBootstrap();
      if (ssrBootstrap !== null) {
        this.applyBootstrap(ssrBootstrap, true);
        this._hydratedFromSsr = true;
        this.replaceChildren();
      }
      if (this._restartBootstrap)
        void this.updateComplete.then(() => {
          if (this._restartBootstrap && this.isConnected && this.apiMode) void this.loadBootstrap();
        });
    }
  }

  private restoreOwnIds() {
    try {
      this._ownIds = new Set(
        (JSON.parse(storageGet(this.ownKey) ?? '[]') as string[]).filter(
          (id) => typeof id === 'string',
        ),
      );
    } catch {
      this._ownIds = new Set();
    }
  }

  private handleInvalidSession(error: unknown): boolean {
    if (
      !(error instanceof BluaApiError) ||
      (error.code !== 'guest_session_invalid' && error.status !== 401)
    )
      return false;
    this._guestToken = null;
    this._ownIds.clear();
    storageRemove(this.tokenKey);
    storageRemove(this.ownKey);
    this._threads = this._threads.map((root) => ({
      ...root,
      own: false,
      viewerVote: null,
      replies: root.replies.map((reply) => ({ ...reply, own: false, viewerVote: null })),
    }));
    return true;
  }

  private readSsrBootstrap(): ApiBootstrapResponse | null {
    const script = this.querySelector('script[data-blua-bootstrap]');
    if (script === null) {
      return null;
    }
    const data = parseBootstrapScript(script.textContent ?? '');
    return data?.site.key === this.siteKey && data.page.key === this.pageKey ? data : null;
  }

  protected override willUpdate(changedProperties: PropertyValues<this>): void {
    if (!this.locale) {
      this.locale =
        typeof document === 'undefined'
          ? 'en'
          : document.documentElement.lang || navigator.language || 'en';
    }
    if (!this.theme) {
      this.theme = 'auto';
    }
    if (
      changedProperties.has('endpoint') ||
      changedProperties.has('siteKey') ||
      changedProperties.has('frameParentOrigin') ||
      changedProperties.has('preview')
    ) {
      this._accountMounted = this._accountOpen = false;
      this._composerActive = false;
      // Replace the credential before rendering any child with the new endpoint.
      this._guestToken = this.apiMode ? storageGet(this.tokenKey) : null;
      this.restoreOwnIds();
    }
    if (!this.apiMode && (changedProperties.has('comments') || changedProperties.has('preview'))) {
      const source =
        this.comments.length > 0 ? this.comments : this.preview ? createPreviewComments() : [];
      this._threads = cloneViews(source);
      this._totalCount = countViews(source);
    }
  }

  protected override updated(changedProperties: PropertyValues<this>): void {
    if (changedProperties.has('themeTokens')) {
      const root = this.renderRoot.querySelector<HTMLElement>('[part="root"]');
      if (root) {
        for (const token of BLUA_THEME_TOKEN_NAMES) {
          const value = this.themeTokens?.[token];
          if (value === undefined) root.style.removeProperty(token);
          else root.style.setProperty(token, value);
        }
      }
    }
    const configChanged =
      changedProperties.has('frameParentOrigin') ||
      changedProperties.has('endpoint') ||
      changedProperties.has('siteKey') ||
      changedProperties.has('pageKey') ||
      changedProperties.has('pageTitle') ||
      changedProperties.has('preview');
    if (configChanged) {
      this._bootstrapAbort?.abort();
      this._composerActive = false;
      this._client = null;
      this._submitting = false;
      this._loadingMore = false;
      this._loadingReplies = new Set();
      this._editingId = this._confirmDeleteId = null;
      this._replyTarget = null;
      this._guestUrl = this._honeypot = '';
      this._versions.clear();
      if (this._turnstileWidgetId) globalThis.turnstile?.remove(this._turnstileWidgetId);
      this._turnstileWidgetId = this._challengeToken = null;
      this._turnstileContainer = null;
      this._stashedDraft = null;
      this._imageOpen = this._accountOpen = false;
      if (this.apiMode) {
        this.restoreOwnIds();
        this._guestToken = storageGet(this.tokenKey);
        this._guestName = storageGet(this.nameKey) ?? '';
        this.clearImage();
        this._draft = storageGet(this.draftKey) ?? '';
        if (this._hydratedFromSsr) {
          this._hydratedFromSsr = false;
          this.requireClient();
          void this.syncViewer(this._threads);
        } else {
          this._viewEpoch++;
          this._imagesEnabled = false;
          this._pageLocked = false;
          this._threads = [];
          this._challenge = null;
          this._privacyUrl = undefined;
          void this.loadBootstrap();
        }
      } else {
        this._viewEpoch++;
        this._imagesEnabled = false;
        this._pageLocked = false;
        this._challenge = null;
        this._privacyUrl = undefined;
      }
    } else if (changedProperties.has('sort')) {
      const nextSort: CommentSort = this.sort === 'oldest' ? 'oldest' : 'newest';
      if (nextSort !== this._sort) {
        this._sort = nextSort;
        if (this.apiMode) void this.loadBootstrap();
      }
    }
    this.syncTurnstileContainer();
  }

  // The composer moves between the top of the thread and inline reply/edit
  // positions, which replaces its DOM. Re-mount the challenge widget whenever
  // its container element changes so a fresh token is always available.
  private syncTurnstileContainer(): void {
    const turnstile = globalThis.turnstile;
    if (!this.isConnected || !this._composerActive || this._challenge === null || !turnstile)
      return;
    const container = this.renderRoot.querySelector<HTMLElement>('[data-turnstile]');
    if (container === this._turnstileContainer) return;
    if (this._turnstileWidgetId !== null) {
      try {
        turnstile.remove(this._turnstileWidgetId);
      } catch {
        // The old container is already detached; nothing left to clean up.
      }
    }
    this._turnstileWidgetId = null;
    this._turnstileContainer = null;
    if (this._challengeToken !== null) this._challengeToken = null;
    if (container) this.renderTurnstileWidget();
  }

  private get apiMode(): boolean {
    return Boolean(this.endpoint && this.siteKey) && !this.preview;
  }

  private get nameKey(): string {
    return this.tokenKey + ':name';
  }

  private get draftKey(): string {
    return this.tokenKey + ':draft:' + this.pageKey;
  }

  private get ownKey(): string {
    return this.tokenKey + ':own';
  }

  private get tokenKey(): string {
    let endpointOrigin: string;
    try {
      endpointOrigin = new URL(this.endpoint).origin;
    } catch {
      endpointOrigin = this.endpoint;
    }
    return `blua:${endpointOrigin}:${this.siteKey}:${this.frameParentOrigin || hostOrigin()}`;
  }

  private requireClient(): BluaApiClient {
    const parentOrigin = this.frameParentOrigin;
    this._client ??= createBluaApiClient({
      fetchImpl: (url, init) =>
        parentOrigin
          ? frameSiteFetch(parentOrigin, url, init)
          : ((init?.method === 'GET' ? takeBootstrap(this, url, init.signal) : undefined) ??
            fetch(url, init)),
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
      ...(dto.imageDescription ? { imageDescription: dto.imageDescription } : {}),
      ...(dto.imageWidth && dto.imageHeight
        ? { imageWidth: dto.imageWidth, imageHeight: dto.imageHeight }
        : {}),
      authorName: dto.author.name,
      ...(dto.author.avatarKey ? { avatarKey: dto.author.avatarKey } : {}),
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

  private applyBootstrap(response: ApiBootstrapResponse, deferReady = false): void {
    this._threads = response.threads.roots.map((root) =>
      this.dtoToView(root, response.threads.repliesByRoot[root.id] ?? []),
    );
    this._nextCursor = response.threads.nextCursor;
    this._totalCount = response.page.commentCount;
    this._imagesEnabled = response.site.features.commentImages === true;
    this._pageLocked = response.page.status !== 'active';
    this._replyCursors = {};
    this._loadingReplies = new Set();
    if (this.isConnected && this._client) void this.syncViewer(this._threads);
    this._loading = false;
    this._loadError = null;
    this._privacyUrl = safeHttpUrl(response.site.privacyUrl);
    this._challenge = response.site.challenge ?? null;
    if (this._composerActive) this.engageComposer();
    if (deferReady) {
      queueMicrotask(() => {
        if (this.isConnected) this.emit<BluaReadyDetail>('blua:ready', { mode: 'api' });
      });
    } else {
      this.emit<BluaReadyDetail>('blua:ready', { mode: 'api' });
    }
  }

  private async syncViewer(views: BluaCommentView[]) {
    const token = this._guestToken,
      client = this._client,
      epoch = this._viewEpoch;
    if (!client || !token) return;
    const ids = views.flatMap((v) => [v.id, ...v.replies.map((r) => r.id)]);
    try {
      for (let i = 0; i < ids.length; i += 80) {
        const batch = ids.slice(i, i + 80);
        const { items } = await client.viewerState(batch, token);
        if (this._client !== client || this._guestToken !== token || epoch !== this._viewEpoch)
          return;
        const states = new Map(items.map((item) => [item.id, item]));
        const apply = (v: BluaCommentView): BluaCommentView => {
          const state = states.get(v.id);
          return {
            ...v,
            ...(batch.includes(v.id)
              ? { own: state?.own ?? false, viewerVote: state?.vote ?? null }
              : {}),
            replies: v.replies.map(apply),
          };
        };
        this._threads = this._threads.map(apply);
      }
    } catch (error) {
      if (client === this._client && epoch === this._viewEpoch) {
        this.handleInvalidSession(error);
        this.emitError(error);
      }
    }
  }

  private async loadBootstrap(): Promise<void> {
    this._bootstrapAbort?.abort();
    this._restartBootstrap = !this.isConnected;
    if (this._restartBootstrap) return;
    const controller = new AbortController();
    this._bootstrapAbort = controller;
    const epoch = ++this._viewEpoch;
    this._loading = true;
    this._loadingMore = false;
    this._loadingReplies = new Set();
    this._loadError = null;
    const client = this.requireClient(),
      sort = this._sort;
    try {
      const response = await client.bootstrap(sort, 'compact', controller.signal);
      if (
        controller.signal.aborted ||
        client !== this._client ||
        sort !== this._sort ||
        epoch !== this._viewEpoch
      )
        return;
      this.applyBootstrap(response);
    } catch (error) {
      if (
        controller.signal.aborted ||
        client !== this._client ||
        sort !== this._sort ||
        epoch !== this._viewEpoch
      )
        return;
      this._loading = false;
      this._loadError = error instanceof Error ? error.message : 'Could not load comments.';
      this.emitError(error);
    } finally {
      if (this._bootstrapAbort === controller) this._bootstrapAbort = undefined;
    }
  }

  private readonly engageComposer = () => {
    this._composerActive = true;
    if (
      this._challenge &&
      !this._pageLocked &&
      !this._editingId &&
      !this._preparingChallenge &&
      !this._turnstileWidgetId
    ) {
      void this.prepareTurnstile();
    }
  };

  private async prepareTurnstile(): Promise<void> {
    this._preparingChallenge = true;
    try {
      if (!globalThis.turnstile) await loadTurnstileScript();
    } catch {
      if (this.isConnected && this._composerActive)
        this.notify('The anti-spam challenge could not be loaded.', 'error');
      return;
    } finally {
      this._preparingChallenge = false;
    }
    if (!this.isConnected || !this._composerActive) return;
    this.requestUpdate();
    await this.updateComplete;
    this.renderTurnstileWidget();
  }

  private renderTurnstileWidget(): void {
    const challenge = this._challenge;
    const turnstile = globalThis.turnstile;
    if (
      !this.isConnected ||
      !this._composerActive ||
      challenge === null ||
      this._turnstileWidgetId !== null ||
      !turnstile
    ) {
      return;
    }
    const container = this.renderRoot.querySelector<HTMLElement>('[data-turnstile]');
    if (container === null) {
      return;
    }
    this._turnstileContainer = container;
    this._turnstileWidgetId = turnstile.render(container, {
      sitekey: challenge.siteKey,
      action: 'comment-create',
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
    this._announcement = this.t(message);
  }

  // Outcomes a sighted reader must see (posted, failed, needs review) are
  // shown in a visible toast. The toast region is itself a polite live region,
  // so these messages are not duplicated in the screen-reader-only status.
  private notify(message: string, tone: BluaToastTone = 'info'): void {
    clearTimeout(this._toastTimer);
    this._toast = { text: this.t(message), tone };
    this._toastTimer = setTimeout(
      () => {
        this._toast = null;
      },
      tone === 'error' ? 9000 : 5000,
    );
  }

  private showComposerError(message: string): void {
    this._composerError = this.t(message);
  }

  private readonly dismissToast = (): void => {
    clearTimeout(this._toastTimer);
    this._toast = null;
  };

  private get inlineComposer(): boolean {
    return this._replyTarget !== null || this._editingId !== null;
  }

  private persistDraft(): void {
    // Only the top-level draft survives reloads; inline reply/edit text is
    // transient and must not overwrite it.
    if (!this.inlineComposer) storageSet(this.draftKey, this._draft);
  }

  private enterInline(draft: string): void {
    this._composerError = '';
    if (!this.inlineComposer) this._stashedDraft = this._draft;
    if (this._hasImage || this._imageOpen) this.clearImage();
    this._imageOpen = false;
    this._emojiOpen = false;
    this._draft = draft;
  }

  private exitInline(): void {
    this._composerError = '';
    this._replyTarget = null;
    this._editingId = null;
    this._draft = this._stashedDraft ?? storageGet(this.draftKey) ?? '';
    this._stashedDraft = null;
    this._imageOpen = false;
    this._emojiOpen = false;
  }

  private readonly closeInline = (): void => {
    if (this._submitting) return;
    if (this._replyTarget !== null) this.cancelReply();
    else if (this._editingId !== null) this.cancelEdit();
  };

  private t(key: string, params: Record<string, string | number> = {}) {
    return translate(this.locale, key, params);
  }
  private setIdentity = (event: CustomEvent<{ token: string; name: string }>) => {
    const switched = this._guestToken !== (event.detail.token || null);
    this._guestToken = event.detail.token || null;
    this._guestName = event.detail.name;
    if (this._guestToken) storageSet(this.tokenKey, this._guestToken);
    else storageRemove(this.tokenKey);
    storageSet(this.nameKey, this._guestName);
    this._client = null;
    this._submitting = this._loadingMore = false;
    this._loadingReplies = new Set();
    if (switched) {
      this._ownIds.clear();
      storageRemove(this.ownKey);
      this._versions.clear();
      this._editingId = this._confirmDeleteId = null;
    }
    this.requestUpdate();
    void this.loadBootstrap();
  };
  protected override render() {
    const roots = this.apiMode
      ? this._threads
      : [...this._threads].sort((left, right) =>
          this._sort === 'newest'
            ? Date.parse(right.createdAt) - Date.parse(left.createdAt)
            : Date.parse(left.createdAt) - Date.parse(right.createdAt),
        );

    const locked = this.apiMode && this._pageLocked;
    return html`
      <section class="root" part="root" lang=${this.locale} aria-labelledby="blua-heading">
        <p class="sr-only" role="status" aria-live="polite">${this._announcement}</p>

        <header class="heading-row" part="header">
          <div class="heading-copy">
            <h2 id="blua-heading" part="heading">${this.heading || this.t('Comments')}</h2>
            <span class="count-pill" part="count">${this._totalCount}</span>
            ${
              this.preview
                ? html`<span class="preview-pill">${icon(Sparkles, 12)} ${this.t('Preview')}</span>`
                : nothing
            }
          </div>

          <div class="heading-tools">
            ${
              this.apiMode
                ? html`<button
                    class="header-button"
                    part="account-toggle"
                    type="button"
                    aria-expanded=${String(this._accountOpen)}
                    aria-controls="blua-account"
                    @click=${this.toggleAccount}
                  >
                    ${icon(CircleUser, 16)}
                    <span>${this.t('Account')}</span>
                  </button>`
                : nothing
            }
            <label class="sort-wrap" part="sort">
              <span class="sr-only">${this.t('Sort comments')}</span>
              <select
                .value=${this._sort}
                @change=${this.handleSortChange}
                aria-label=${this.t('Sort comments')}
              >
                <option value="newest">${this.t('Newest')}</option>
                <option value="oldest">${this.t('Oldest')}</option>
              </select>
              ${icon(ChevronDown, 15)}
            </label>
          </div>
        </header>

        ${
          this.apiMode && this._accountMounted
            ? html`<blua-account-panel
                id="blua-account"
                bare
                ?hidden=${!this._accountOpen}
                part="account"
                exportparts="panel: account-panel"
                .endpoint=${this.endpoint}
                .siteKey=${this.siteKey}
                .frameParentOrigin=${this.frameParentOrigin}
                .locale=${this.locale}
                .token=${this._guestToken ?? ''}
                @blua:identity=${this.setIdentity}
              ></blua-account-panel>`
            : nothing
        }
        ${
          locked
            ? html`<div class="lock-notice" part="lock-notice">
                ${icon(Lock, 16)}
                <span>${this.t('Comments are closed for this page.')}</span>
                ${this.renderPrivacyLink()}
              </div>`
            : this.apiMode && this._loadError !== null
              ? nothing
              : this.inlineComposer
                ? html`<button class="compose-collapsed" type="button" @click=${this.startTopLevel}>
                    <span
                      class="avatar ${avatarToneForName(this._guestName.trim() || this.t('Guest'))}"
                      aria-hidden="true"
                      >${initialsForName(this._guestName.trim() || this.t('Guest'))}</span
                    >
                    <span>${this.t('Write a comment')}</span>
                  </button>`
                : this.renderComposer()
        }
        ${this.renderThreadArea(roots)}
        <div class="toast-region" role="status" aria-live="polite">
          ${
            this._toast
              ? html`<div class="toast ${this._toast.tone}" part="toast">
                  ${icon(
                    this._toast.tone === 'error'
                      ? CircleAlert
                      : this._toast.tone === 'success'
                        ? CircleCheck
                        : Info,
                    17,
                  )}
                  <span>${this._toast.text}</span>
                  <button
                    class="toast-close"
                    type="button"
                    aria-label=${this.t('Dismiss')}
                    title=${this.t('Dismiss')}
                    @click=${this.dismissToast}
                  >
                    ${icon(X, 15)}
                  </button>
                </div>`
              : nothing
          }
        </div>
      </section>
    `;
  }

  private renderPrivacyLink() {
    const href = safeHttpUrl(this._privacyUrl);
    return this.apiMode && href
      ? html`<a class="privacy-link" part="privacy" href=${href} target="_blank" rel="noreferrer"
          >${this.t('Privacy notice')}</a
        >`
      : nothing;
  }

  private readonly toggleAccount = (): void => {
    this._accountOpen = !this._accountOpen;
    if (this._accountOpen && !this._accountMounted) {
      this._accountMounted = true;
      void import('./account-panel.js').catch((error: unknown) => {
        this._accountMounted = this._accountOpen = false;
        this.emitError(error);
        this.notify('Request failed', 'error');
      });
    }
  };

  private readonly startTopLevel = (): void => {
    this.exitInline();
    this._replyTrigger = null;
    this.announce(this.t('Join the conversation'));
    void this.updateComplete.then(() => this.composerInput()?.focus());
  };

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
          <strong>${this.t('Comments could not be loaded')}</strong>
          <span>${this.t('Check your connection, then try again.')}</span>
          <button class="retry-button" type="button" @click=${() => void this.loadBootstrap()}>
            ${this.t('Try again')}
          </button>
        </div>
      `;
    }

    if (roots.length === 0) {
      return html`
        <div class="empty-state">
          <span class="empty-icon" aria-hidden="true">💬</span>
          <strong>${this.t('No comments yet — be the first!')}</strong>
          <span>${this.t('Your comment can be the first one here.')}</span>
        </div>
      `;
    }

    return html`
      <ol class="comments-list" part="comments" aria-label=${this.t('Comments')}>
        ${repeat(
          roots,
          (comment) => comment.id,
          (comment) => this.renderRootComment(comment),
        )}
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
                  ${this._loadingMore ? this.t('Loading…') : this.t('Load more comments')}
                </button>
              </div>
            `
          : nothing
      }
    `;
  }

  private renderRootComment(comment: BluaCommentView) {
    const loadedPublished = comment.replies.filter((reply) => reply.status !== 'pending').length;
    const repliesExhausted =
      Object.hasOwn(this._replyCursors, comment.id) && this._replyCursors[comment.id] === null;
    const remainingReplies = repliesExhausted
      ? 0
      : Math.max(0, comment.replyCount - loadedPublished);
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
    const loadingReplies = this._loadingReplies.has(comment.id);
    return html`
      <div class="thread-wrap">
        ${comment.replies.length > 0 ? this.renderRepliesList(comment) : nothing}
        ${
          this.apiMode && remainingReplies > 0
            ? html`
                <button
                  class="more-button"
                  type="button"
                  ?disabled=${loadingReplies}
                  @click=${() => void this.loadMoreReplies(comment)}
                >
                  ${
                    loadingReplies
                      ? this.t('Loading…')
                      : this.t('More replies ({n})', { n: remainingReplies })
                  }
                </button>
              `
            : nothing
        }
      </div>
    `;
  }

  private renderRepliesList(comment: BluaCommentView) {
    return html`
      <ol
        class="replies-list"
        aria-label=${this.t('Replies to {name}', { name: comment.authorName })}
      >
        ${repeat(
          comment.replies,
          (reply) => reply.id,
          (reply) => html` <li class="reply-item">${this.renderCommentArticle(reply, true)}</li> `,
        )}
      </ol>
    `;
  }

  private renderCommentArticle(comment: BluaCommentView, isReply: boolean) {
    const tombstone = comment.status === 'deleted';
    // Tombstones have no author name; hide the reply chip when the target's
    // name is empty instead of rendering a dangling "→ @".
    const replyToName =
      comment.replyToId && (!isReply || comment.replyToId !== comment.rootId)
        ? (findView(this._threads, comment.replyToId)?.authorName ?? null)
        : null;
    const size = comment.imageDescription ? commentImageSize(comment) : undefined;
    const imageUrl =
      comment.status === 'published' && comment.imageDescription && this.apiMode
        ? commentImageUrl(this.endpoint, this.siteKey, comment.id)
        : undefined;
    const editingHere = this._editingId === comment.id;
    const replyingHere = this._replyTarget?.commentId === comment.id;
    const safeAuthorUrl = safeHttpUrl(comment.authorUrl);
    return html`
      <article part="comment ${isReply ? 'reply' : ''}" data-comment-id=${comment.id}>
        <div class="comment-grid">
          <span
            part="avatar"
            class="avatar ${tombstone ? 'tombstone' : comment.avatarTone}"
            aria-hidden="true"
            >${comment.avatarKey && !tombstone ? html`<img part="avatar-image" alt="" loading="lazy" decoding="async" width="40" height="40" src=${this.endpoint.replace(/\/+$/, '') + '/v1/avatars/' + encodeURIComponent(comment.avatarKey)} />` : tombstone ? '·' : comment.initials}</span
          >
          <div class="comment-main">
            <header class="author-row" part="author">
              ${
                tombstone
                  ? html`<span class="author-name">${this.t('Deleted comment')}</span>`
                  : safeAuthorUrl
                    ? html`<a
                        class="author-name"
                        href=${safeAuthorUrl}
                        rel="nofollow ugc noopener"
                        target="_blank"
                        >${comment.authorName}</a
                      >`
                    : html`<span class="author-name">${comment.authorName}</span>`
              }
              ${replyToName ? html`<span class="reply-chip">→ @${replyToName}</span>` : nothing}
              ${
                comment.authorBadge
                  ? html`<span class="badge author">${comment.authorBadge}</span>`
                  : nothing
              }
              ${
                comment.status === 'pending'
                  ? html`<span class="badge pending">${this.t('pending')}</span>`
                  : nothing
              }
              <time datetime=${comment.createdAt}
                >${formatRelativeTime(comment.createdAt, this.locale)}</time
              >
            </header>

            ${
              tombstone
                ? html`<p class="tombstone">${this.t('This comment was deleted.')}</p>`
                : editingHere
                  ? this.renderComposer()
                  : html`
                      <div class="comment-content" part="content">${this.renderBody(comment)}</div>
                      ${
                        imageUrl
                          ? html`<a
                              href=${imageUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              title=${this.t('Open full-size image')}
                              ><img
                                class="comment-image"
                                part="image"
                                loading="lazy"
                                decoding="async"
                                width=${ifDefined(size?.width)}
                                height=${ifDefined(size?.height)}
                                referrerpolicy="no-referrer"
                                src=${imageUrl}
                                alt=${comment.imageDescription}
                            /></a>`
                          : nothing
                      }
                    `
            }
            ${tombstone || editingHere ? nothing : this.renderActions(comment)}
            ${
              this._confirmDeleteId === comment.id
                ? html`
                    <span
                      class="confirm-delete"
                      role="group"
                      aria-label=${this.t('Confirm delete')}
                    >
                      ${this.t('Delete this comment?')}
                      <button type="button" @click=${() => void this.confirmDelete(comment.id)}>
                        ${this.t('Delete')}
                      </button>
                      <button type="button" @click=${this.cancelDelete}>${this.t('Cancel')}</button>
                    </span>
                  `
                : nothing
            }
            ${replyingHere ? this.renderComposer() : nothing}
          </div>
        </div>
      </article>
    `;
  }

  private renderBody(comment: BluaCommentView) {
    // Only the server/domain-sanitized body enters the HTML sink. Plugins
    // operate on DOM nodes and cannot supply a replacement HTML string.
    const fallback = unsafeHTML(comment.html);
    if (!this.plugins?.length) return fallback;
    return guard([comment, this.locale, this.plugins], () => {
      const body = this.ownerDocument.createDocumentFragment();
      render(fallback, body);
      for (const plugin of this.plugins) {
        try {
          plugin.enhance(body, { comment, locale: this.locale });
        } catch {
          this.emit<BluaPluginErrorDetail>('blua:plugin-error', {
            plugin: plugin.name,
            commentId: comment.id,
          });
          return fallback;
        }
      }
      for (const image of body.querySelectorAll('img')) {
        image.loading = 'lazy';
        image.decoding = 'async';
      }
      return body;
    });
  }

  private renderActions(comment: BluaCommentView) {
    const locked = this.apiMode && this._pageLocked;
    const canInteract = !locked && comment.status === 'published';
    const upActive = comment.viewerVote === 'up';
    const downActive = comment.viewerVote === 'down';
    return html`
      <footer class="comment-actions" part="actions">
        <button
          class="action-button"
          type="button"
          ?disabled=${!canInteract || this._pendingVotes.has(comment.id)}
          aria-pressed=${String(upActive)}
          aria-label=${this.t(upActive ? 'Remove like' : 'Like') + ' · ' + comment.authorName}
          @click=${() => void this.toggleVote(comment, 'up')}
        >
          ${icon(Heart, 16, upActive)}
          <span>${comment.upVotes}</span>
        </button>
        <button
          class="action-button"
          type="button"
          ?disabled=${!canInteract || this._pendingVotes.has(comment.id)}
          aria-pressed=${String(downActive)}
          aria-label=${this.t(downActive ? 'Remove downvote' : 'Downvote') + ' · ' + comment.authorName}
          @click=${() => void this.toggleVote(comment, 'down')}
        >
          ${icon(ThumbsDown, 16, downActive)}
          <span>${comment.downVotes}</span>
        </button>
        <button
          class="action-button"
          type="button"
          ?disabled=${!canInteract || this._submitting}
          aria-label=${this.t('Reply to {name}', { name: comment.authorName })}
          @click=${(event: MouseEvent) => this.beginReply(event, comment)}
        >
          ${icon(Reply, 16)}
          <span>${this.t('Reply')}</span>
        </button>
        ${
          comment.own
            ? html`
                <button
                  class="action-button"
                  type="button"
                  ?disabled=${locked || this._submitting}
                  aria-label=${this.t('Edit your comment')}
                  @click=${() => void this.beginEdit(comment)}
                >
                  ${icon(Pencil, 16)}
                  <span>${this.t('Edit')}</span>
                </button>
                <button
                  class="action-button danger"
                  type="button"
                  ?disabled=${this._submitting}
                  aria-label=${this.t('Delete your comment')}
                  @click=${() => this.requestDelete(comment.id)}
                >
                  ${icon(Trash2, 16)}
                  <span>${this.t('Delete')}</span>
                </button>
              `
            : nothing
        }
      </footer>
    `;
  }

  private renderComposer() {
    const editing = this._editingId !== null;
    const inline = this.inlineComposer;
    const name = this._guestName.trim() || this.t('Guest');
    // A missing name is reported on submit (with focus moved to the field)
    // instead of silently disabling the button.
    const submitDisabled =
      this._submitting ||
      this._draft.trim().length === 0 ||
      (this.apiMode && !editing && this._challenge !== null && this._challengeToken === null);
    const imageOpen = this._imageOpen || this._hasImage;
    const canAttach = this.apiMode && this._imagesEnabled && !editing;
    return html`
      <form
        class="composer ${inline ? 'inline' : ''}"
        part="composer"
        @focusin=${this.engageComposer}
        @pointerdown=${this.engageComposer}
        @submit=${this.handleSubmit}
        @keydown=${this.handleComposerKeydown}
      >
        ${
          inline
            ? nothing
            : html`<div class="composer-top">
                <span class="avatar ${avatarToneForName(name)}" aria-hidden="true"
                  >${initialsForName(name)}</span
                >
                <span>
                  <strong class="composer-title">${this.t('Join the conversation')}</strong>
                  <span class="composer-identity">
                    ${this.apiMode ? this.t('Posting as {name}', { name }) : this.t('Local preview — nothing leaves this page')}
                  </span>
                </span>
              </div>`
        }
        ${
          this._replyTarget
            ? html`
                <div class="context-chip">
                  ${icon(Reply, 15)}
                  <span
                    >${this.t('Replying to {name}', { name: this._replyTarget.authorName })}</span
                  >
                  <button
                    class="chip-close"
                    type="button"
                    ?disabled=${this._submitting}
                    title=${this.t('Cancel reply')}
                    aria-label=${this.t('Cancel reply')}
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
                  <span>${this.t('Editing your comment')}</span>
                  <button
                    class="chip-close"
                    type="button"
                    ?disabled=${this._submitting}
                    title=${this.t('Cancel edit')}
                    aria-label=${this.t('Cancel edit')}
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
          <label class="sr-only" for="blua-comment-draft">${this.t('Comment')}</label>
          <textarea
            id="blua-comment-draft"
            part="input"
            data-composer-input
            ?disabled=${this._submitting}
            maxlength=${DRAFT_MAX_LENGTH}
            placeholder=${this._replyTarget ? this.t('Replying to {name}', { name: this._replyTarget.authorName }) + '…' : this.t('Share what stood out to you…')}
            .value=${this._draft}
            aria-describedby="blua-character-count"
            @input=${this.handleDraftInput}
            @keydown=${this.handleDraftKeydown}
          ></textarea>

          <div
            class="composer-toolbar"
            part="composer-toolbar"
            role="toolbar"
            aria-label=${this.t('Comment formatting')}
          >
            ${this.renderFormatButton(Bold, this.t('Bold'), 'bold')}
            ${this.renderFormatButton(Italic, this.t('Italic'), 'italic')}
            ${this.renderFormatButton(Code, this.t('Code'), 'code')}
            ${this.renderFormatButton(Link, this.t('Insert link'), 'link')}
            <span class="tool-separator" aria-hidden="true"></span>
            <button
              class="tool-button"
              type="button"
              title=${this.t('Add emoji')}
              aria-label=${this.t('Add emoji')}
              aria-expanded=${String(this._emojiOpen)}
              aria-controls="blua-emoji-panel"
              @click=${this.toggleEmojiPanel}
            >
              ${icon(Smile)}
            </button>
            ${
              canAttach
                ? html`<button
                    class="tool-button"
                    type="button"
                    title=${this.t('Attach an image')}
                    aria-label=${this.t('Attach an image')}
                    aria-expanded=${String(imageOpen)}
                    aria-controls="blua-image-picker"
                    ?disabled=${this._hasImage}
                    @click=${this.toggleImagePicker}
                  >
                    ${icon(ImagePlus)}
                  </button>`
                : nothing
            }
            <span
              class="character-count ${this._draft.length > DRAFT_MAX_LENGTH * 0.9 ? 'near-limit' : ''} ${this._draft.length < DRAFT_MAX_LENGTH * 0.75 ? 'quiet' : ''}"
              id="blua-character-count"
            >
              ${this._draft.length} / ${DRAFT_MAX_LENGTH}
            </span>
          </div>
        </div>

        ${
          this._emojiOpen
            ? html`
                <div
                  class="emoji-panel"
                  id="blua-emoji-panel"
                  role="group"
                  aria-label=${this.t('Emoji')}
                >
                  ${emojiChoices.map(
                    ([key, , emoji]) => html`
                      <button
                        class="emoji-button"
                        type="button"
                        title=${emoji}
                        aria-label=${this.t('Add emoji') + ' ' + emoji}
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
          canAttach && imageOpen
            ? html`<div class="image-picker" id="blua-image-picker" part="image-picker">
                <label class="image-field"
                  ><span>${this.t('Image file')}</span>
                  <input
                    data-comment-image
                    type="file"
                    accept=${COMMENT_IMAGE_TYPES.join(',')}
                    aria-describedby="comment-image-hint"
                    ?disabled=${this._submitting}
                    @change=${async (e: Event) => {
                      const input = e.currentTarget as HTMLInputElement;
                      this._hasImage = Boolean(input.files?.length);
                      if (!(await validateCommentImageInput(input, this.t(commentImageHint))))
                        input.reportValidity();
                    }}
                /></label>
                ${
                  this._hasImage
                    ? html`<label class="image-field"
                        ><span>${this.t('Image description')}</span>
                        <input
                          class="guest-input"
                          data-image-description
                          type="text"
                          required
                          maxlength="160"
                          ?disabled=${this._submitting}
                          @input=${(e: Event) => (e.currentTarget as HTMLInputElement).setCustomValidity('')}
                      /></label>`
                    : nothing
                }
                <div class="image-footer">
                  <small id="comment-image-hint">${this.t(commentImageHint)}</small>
                  <button
                    class="text-button"
                    type="button"
                    ?disabled=${this._submitting}
                    @click=${this.removeImage}
                  >
                    ${this._hasImage ? this.t('Remove image') : this.t('Cancel')}
                  </button>
                </div>
              </div>`
            : nothing
        }
        ${
          this.apiMode && this._challenge !== null && !editing
            ? html`
                <div
                  class="turnstile-wrap"
                  data-turnstile
                  aria-label=${this.t('Anti-spam challenge')}
                ></div>
              `
            : nothing
        }
        ${
          this._composerError
            ? html`<p class="composer-error" role="alert">
                ${icon(CircleAlert, 16)}<span>${this._composerError}</span>
              </p>`
            : nothing
        }
        <div class="composer-footer">
          <span class="composer-note">
            ${this.t('Markdown supported · ⌘/Ctrl+Enter to post')}${inline ? ' · ' + this.t('Esc to cancel') : ''}
            ${inline ? nothing : this.renderPrivacyLink()}
          </span>
          <span class="composer-buttons">
            ${
              inline
                ? html`<button
                    class="secondary-button"
                    type="button"
                    ?disabled=${this._submitting}
                    @click=${this.closeInline}
                  >
                    ${this.t('Cancel')}
                  </button>`
                : nothing
            }
            <button class="submit-button" part="submit" type="submit" ?disabled=${submitDisabled}>
              ${icon(Send, 16)}
              ${
                this._submitting
                  ? this.t('Posting…')
                  : editing
                    ? this.t('Save edit')
                    : this._replyTarget
                      ? this.t('Post reply')
                      : this.t('Post comment')
              }
            </button>
          </span>
        </div>
      </form>
    `;
  }

  private readonly toggleImagePicker = (): void => {
    this._imageOpen = !this._imageOpen;
    if (this._imageOpen)
      void this.updateComplete.then(() =>
        this.renderRoot.querySelector<HTMLInputElement>('[data-comment-image]')?.focus(),
      );
  };

  private readonly removeImage = (): void => {
    this.clearImage();
    this._imageOpen = false;
  };

  private readonly handleComposerKeydown = (event: KeyboardEvent): void => {
    if (
      event.key !== 'Escape' ||
      event.defaultPrevented ||
      event.isComposing ||
      event.keyCode === 229 ||
      this._submitting
    )
      return;
    if (this._emojiOpen) {
      event.preventDefault();
      this._emojiOpen = false;
      return;
    }
    if (this.inlineComposer) {
      event.preventDefault();
      this.closeInline();
    }
  };

  private renderGuestRow() {
    return html`
      <div class="guest-row">
        <label class="sr-only" for="blua-guest-name">${this.t('Display name')}</label>
        <input
          id="blua-guest-name"
          class="guest-input"
          type="text"
          ?required=${this.apiMode}
          maxlength="80"
          placeholder=${this.t('Your name')}
          autocomplete="nickname"
          .value=${this._guestName}
          @input=${this.handleNameInput}
        />
        ${
          this._urlOpen
            ? html`
                <label class="sr-only" for="blua-guest-url">${this.t('Website (optional)')}</label>
                <input
                  id="blua-guest-url"
                  class="guest-input"
                  type="url"
                  placeholder="https://example.com"
                  .value=${this._guestUrl}
                  @input=${this.handleUrlInput}
                />
              `
            : html`
                <button class="url-toggle" type="button" @click=${this.openUrlInput}>
                  ${this.t('+ Website')}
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
    this._composerError = '';
    storageSet(this.nameKey, this._guestName);
  };

  private readonly handleUrlInput = (event: InputEvent): void => {
    const input = event.currentTarget as HTMLInputElement;
    input.setCustomValidity('');
    this._guestUrl = input.value;
    this._composerError = '';
  };

  private readonly handleDraftInput = (event: InputEvent): void => {
    const input = event.currentTarget as HTMLTextAreaElement;
    this._draft = input.value;
    this._composerError = '';
    this.persistDraft();
    input.style.height = 'auto';
    input.style.height = `${input.scrollHeight}px`;
  };

  private readonly handleDraftKeydown = (event: KeyboardEvent): void => {
    if (event.isComposing || event.keyCode === 229) return;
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
      this._threads = this._sort === 'oldest' ? [...this._threads, view] : [view, ...this._threads];
      return;
    }
    this._threads = updateView(this._threads, view.rootId, (root) => ({
      ...root,
      replyCount: root.replyCount + 1,
      replies: [...root.replies, view],
    }));
    if (view.parentId !== view.rootId) {
      this._threads = updateView(this._threads, view.parentId, (parent) => ({
        ...parent,
        replyCount: parent.replyCount + 1,
      }));
    }
  }
  private adjustReplyCount(view: BluaCommentView, delta: number) {
    if (!view.parentId) return;
    for (const id of new Set([view.parentId, view.rootId])) {
      this._threads = updateView(this._threads, id, (current) => ({
        ...current,
        replyCount: Math.max(0, current.replyCount + delta),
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
        this._replyTarget
          ? this.t('Reply posted to {name}.', { name: this._replyTarget.authorName })
          : 'Comment posted.',
      );
      this.emit('blua:comment-created', detail);
      return;
    }

    if (this._challenge && !this._challengeToken) {
      this.engageComposer();
      return;
    }
    if (!this._guestName.trim()) {
      const nameInput = this.renderRoot.querySelector<HTMLInputElement>('#blua-guest-name');
      nameInput?.focus();
      nameInput?.reportValidity();
      this.showComposerError('Add your name to post.');
      return;
    }
    const rawGuestUrl = this._guestUrl.trim();
    const validGuestUrl = rawGuestUrl ? safeHttpUrl(rawGuestUrl) : undefined;
    if (rawGuestUrl && !validGuestUrl) {
      const urlInput = this.renderRoot.querySelector<HTMLInputElement>('#blua-guest-url');
      urlInput?.setCustomValidity(this.t('Website (optional)'));
      urlInput?.focus();
      urlInput?.reportValidity();
      return;
    }
    const imageInput = this.renderRoot.querySelector<HTMLInputElement>('[data-comment-image]');
    const file = imageInput?.files?.[0];
    const clientBeforeValidation = this._client;
    const descriptionInput = this.renderRoot.querySelector<HTMLInputElement>(
      '[data-image-description]',
    );
    const description = descriptionInput?.value.trim();
    if (file && !description) {
      descriptionInput?.setCustomValidity(this.t('Image description'));
      descriptionInput?.reportValidity();
      return;
    }
    if (
      file &&
      imageInput &&
      !(await validateCommentImageInput(imageInput, this.t(commentImageHint)))
    ) {
      imageInput.reportValidity();
      return;
    }
    if (
      this._submitting ||
      clientBeforeValidation !== this._client ||
      file !== imageInput?.files?.[0]
    )
      return;
    const name = this._guestName.trim();
    if (!name) {
      return;
    }
    const submittedInline = this.inlineComposer;
    const submittedReplyTarget = this._replyTarget;
    const token = this._guestToken;
    const tempId = `pending-${crypto.randomUUID()}`;
    const rendered = renderMarkdown(content);
    const optimistic: BluaCommentView = {
      id: tempId,
      parentId: submittedReplyTarget?.commentId ?? null,
      rootId: submittedReplyTarget?.rootId ?? tempId,
      replyToId: submittedReplyTarget?.commentId ?? null,
      depth: 0,
      authorName: name,
      ...(validGuestUrl ? { authorUrl: validGuestUrl } : {}),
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
        ...(!this.frameParentOrigin && /^https?:$/.test(location.protocol)
          ? { canonicalUrl: location.origin + location.pathname }
          : {}),
        ...(this.pageTitle ? { title: this.pageTitle } : {}),
      },
      content: { format: 'markdown', value: content },
      author: {
        displayName: name,
        ...(validGuestUrl ? { websiteUrl: validGuestUrl } : {}),
      },
      client: {
        sdkVersion: SDK_VERSION,
        timeToSubmitMs,
        ...(this._honeypot ? { honeypot: this._honeypot } : {}),
      },
      ...(submittedReplyTarget
        ? { parentId: submittedReplyTarget.commentId, replyToId: submittedReplyTarget.commentId }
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

    const client = this.requireClient();
    try {
      let image: CreateCommentPayload['image'];
      if (file && description) {
        image = { file, description };
      }
      if (client !== this._client) return;
      const response = await client.createComment(image ? { ...payload, image } : payload, {
        idempotencyKey: crypto.randomUUID(),
        ...(token !== null ? { guestToken: token } : {}),
      });
      if (client !== this._client) return;
      if (response.guestToken !== undefined) {
        this._guestToken = response.guestToken;
        storageSet(this.tokenKey, response.guestToken);
      }
      const confirmed = { ...this.dtoToView(response.comment, []), own: true };
      this._threads = updateView(this._threads, tempId, () => confirmed);
      this._ownIds.add(response.comment.id);
      storageSet(this.ownKey, JSON.stringify([...this._ownIds]));
      this._versions.set(response.comment.id, 1);
      if (response.disposition === 'published') this._totalCount += 1;
      else this.adjustReplyCount(optimistic, -1);
      if (response.disposition === 'pending')
        this.finishSubmit('Comment submitted for review.', 'info', submittedInline);
      else
        this.finishSubmit(
          submittedReplyTarget
            ? this.t('Reply posted to {name}.', { name: submittedReplyTarget.authorName })
            : 'Comment posted.',
          'success',
          submittedInline,
        );
      this.emit('blua:comment-created', detail);
    } catch (error) {
      if (client !== this._client) return;
      this._threads = removeView(this._threads, tempId);
      this.adjustReplyCount(optimistic, -1);
      if (submittedInline === this.inlineComposer) this._draft = content;
      if (this.handleInvalidSession(error)) {
        this.showComposerError('Your session expired. Sign in, or post again as a guest.');
      } else if (error instanceof BluaApiError && error.code === 'image_quota') {
        this.showComposerError(
          'This site has reached its image limit. Remove the image to post the comment.',
        );
      } else if (
        error instanceof BluaApiError &&
        (error.code === 'invalid_image' || error.code === 'payload_too_large')
      ) {
        this.showComposerError(commentImageHint);
      } else if (error instanceof BluaApiError && error.code === 'image_processing_unavailable') {
        this.showComposerError(
          'Image uploads are temporarily unavailable. Try again later or remove the image to post.',
        );
      } else if (error instanceof BluaApiError && error.code === 'challenge_failed') {
        this.showComposerError('The anti-spam challenge failed — please try again.');
        this.resetTurnstile();
      } else {
        this.showComposerError('Could not post the comment. Please try again.');
      }
      this.emitError(error);
    } finally {
      if (client === this._client) this._submitting = false;
    }
  }

  private clearImage() {
    this._hasImage = false;
    const picker = this.renderRoot.querySelector<HTMLInputElement>('[data-comment-image]');
    if (picker) {
      picker.value = '';
      picker.setCustomValidity('');
      picker.removeAttribute('aria-invalid');
    }
  }

  private finishSubmit(
    announcement: string,
    tone: BluaToastTone = 'success',
    wasInline: boolean = this.inlineComposer,
  ): void {
    const trigger = this._replyTrigger;
    const editedId = this._editingId;
    this.clearImage();
    this._imageOpen = false;
    this.resetTurnstile();
    this._emojiOpen = false;
    if (wasInline) {
      if (this.inlineComposer) this.exitInline();
    } else {
      this._draft = '';
      storageRemove(this.draftKey);
    }
    this._replyTrigger = null;
    this._composerError = '';
    this._composerOpenedAt = Date.now();
    this.notify(announcement, tone);
    void this.updateComplete.then(() => {
      const input = this.composerInput();
      if (input) {
        input.style.height = 'auto';
      }
      // Return focus to where the reader was, not to the top of the thread.
      if (trigger?.isConnected) trigger.focus();
      else if (editedId !== null) this.focusCommentActions(editedId);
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
      this.showComposerError('Cannot edit without a guest session.');
      return;
    }
    const previous = findView(this._threads, commentId);
    const version = this._versions.get(commentId) ?? 1;
    this._submitting = true;
    const client = this.requireClient();
    try {
      const response = await client.updateComment(
        commentId,
        { content: { format: 'markdown', value: content }, version },
        this._guestToken,
      );
      if (client !== this._client) return;
      const updated = this.dtoToView(response.comment, []);
      this._threads = updateView(this._threads, commentId, (comment) => ({
        ...updated,
        own: true,
        viewerVote: comment.viewerVote,
        replies: comment.replies,
      }));
      if (previous && previous.status !== updated.status) {
        if (previous.status === 'published' && updated.status === 'pending') {
          this._totalCount = Math.max(0, this._totalCount - 1);
          this.adjustReplyCount(previous, -1);
        } else if (previous.status === 'pending' && updated.status === 'published') {
          this._totalCount += 1;
          this.adjustReplyCount(previous, 1);
        }
      }
      this._versions.set(commentId, version + 1);
      if (updated.status === 'pending')
        this.finishSubmit('Comment submitted for review.', 'info', true);
      else this.finishSubmit('Comment updated.', 'success', true);
      this.emit<BluaCommentUpdateDetail>('blua:comment-updated', { commentId, content });
    } catch (error) {
      if (client !== this._client) return;
      if (this.handleInvalidSession(error)) {
        this.exitInline();
        this.notify('Your session expired. Sign in, or post again as a guest.', 'error');
      } else if (error instanceof BluaApiError && error.code === 'version_conflict') {
        this.exitInline();
        this.notify('This comment changed elsewhere — reloading.', 'info');
        await this.loadBootstrap();
      } else {
        this.showComposerError('Could not update the comment. Please try again.');
        this.emitError(error);
      }
    } finally {
      if (client === this._client) this._submitting = false;
    }
  }

  private readonly beginReply = (event: MouseEvent, comment: BluaCommentView): void => {
    if (this._submitting) return;
    this._replyTrigger = event.currentTarget as HTMLElement;
    this.enterInline(this._replyTarget?.commentId === comment.id ? this._draft : '');
    this._editingId = null;
    this._replyTarget = {
      commentId: comment.id,
      rootId: comment.rootId,
      authorName: comment.authorName,
    };
    this._composerOpenedAt = Date.now();
    this.announce(this.t('Replying to {name}', { name: comment.authorName }));
    void this.updateComplete.then(() => this.composerInput()?.focus());
  };

  private readonly cancelReply = (): void => {
    if (this._submitting) return;
    const trigger = this._replyTrigger;
    this.exitInline();
    this._replyTrigger = null;
    this.announce('Reply cancelled.');
    void this.updateComplete.then(() => trigger?.focus());
  };

  private readonly beginEdit = async (comment: BluaCommentView): Promise<void> => {
    if (this._submitting) return;
    let markdown = comment.plainText;
    if (this.apiMode) {
      if (!this._guestToken) return;
      const client = this.requireClient();
      const epoch = this._viewEpoch;
      try {
        const original = await client.source(comment.id, this._guestToken);
        if (client !== this._client || epoch !== this._viewEpoch || this._submitting) return;
        markdown = original.markdown;
        this._versions.set(comment.id, original.version);
      } catch (error) {
        if (client !== this._client || epoch !== this._viewEpoch) return;
        this.handleInvalidSession(error);
        this.emitError(error);
        this.notify('Could not load the original comment.', 'error');
        return;
      }
    }
    this.enterInline(markdown);
    this._editingId = comment.id;
    this._replyTarget = null;
    this._replyTrigger = null;
    this.announce('Editing your comment.');
    void this.updateComplete.then(() => this.composerInput()?.focus());
  };

  private readonly cancelEdit = (): void => {
    if (this._submitting) return;
    const editedId = this._editingId;
    this.exitInline();
    this.announce('Edit cancelled.');
    void this.updateComplete.then(() => this.focusCommentActions(editedId));
  };

  private focusCommentActions(commentId: string | null): void {
    if (commentId === null) return;
    const article = this.renderRoot.querySelector<HTMLElement>(
      `article[data-comment-id="${CSS.escape(commentId)}"]`,
    );
    article?.querySelector<HTMLElement>('.comment-actions button:not(:disabled)')?.focus();
  }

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
        if (view) this.adjustReplyCount(view, -1);
      }
    };

    if (this.apiMode) {
      if (this._guestToken === null) {
        this.notify('Cannot delete without a guest session.', 'error');
        return;
      }
      const client = this.requireClient();
      try {
        await client.deleteComment(commentId, this._guestToken);
        if (client !== this._client) return;
      } catch (error) {
        if (client !== this._client) return;
        this.handleInvalidSession(error);
        this.notify('Could not delete the comment. Please try again.', 'error');
        this.emitError(error);
        return;
      }
    }
    if (this._replyTarget?.commentId === commentId || this._editingId === commentId) {
      this.exitInline();
      this._replyTrigger = null;
    }
    applyDelete();
    if (this.apiMode) await this.loadBootstrap();
    this.notify('Comment deleted.', 'success');
    this.emit<BluaCommentDeleteDetail>('blua:comment-deleted', { commentId });
  }

  private async toggleVote(comment: BluaCommentView, value: BluaVoteValue): Promise<void> {
    if (this._pendingVotes.has(comment.id)) return;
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
      this.notify('Post a comment first to vote.', 'info');
      return;
    }
    const client = this.requireClient();
    try {
      this._pendingVotes.add(comment.id);
      const response = await client.vote(comment.id, next, this._guestToken);
      if (client !== this._client) return;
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
      if (client !== this._client) return;
      if (!this.handleInvalidSession(error)) apply(comment.viewerVote);
      this.notify('Vote failed. Please try again.', 'error');
      this.emitError(error);
    } finally {
      this._pendingVotes.delete(comment.id);
      this.requestUpdate();
    }
  }

  private async loadMoreRoots(): Promise<void> {
    if (this._nextCursor === null || this._loadingMore) {
      return;
    }
    this._loadingMore = true;
    const client = this.requireClient();
    const epoch = this._viewEpoch;
    try {
      const response = await client.listComments(this._sort, this._nextCursor);
      if (client !== this._client || epoch !== this._viewEpoch) return;
      const existing = new Set(this._threads.map((root) => root.id));
      const fresh = response.threads.roots
        .filter((root) => !existing.has(root.id))
        .map((root) => this.dtoToView(root, response.threads.repliesByRoot[root.id] ?? []));
      this._threads = [...this._threads, ...fresh];
      void this.syncViewer(fresh);
      this._nextCursor = response.threads.nextCursor;
    } catch (error) {
      if (client !== this._client || epoch !== this._viewEpoch) return;
      this.notify('Could not load more comments.', 'error');
      this.emitError(error);
    } finally {
      if (client === this._client && epoch === this._viewEpoch) this._loadingMore = false;
    }
  }

  private async loadMoreReplies(root: BluaCommentView): Promise<void> {
    if (
      this._loadingReplies.has(root.id) ||
      (Object.hasOwn(this._replyCursors, root.id) && this._replyCursors[root.id] === null)
    ) {
      return;
    }
    this._loadingReplies = new Set([...this._loadingReplies, root.id]);
    const client = this.requireClient();
    const epoch = this._viewEpoch;
    try {
      const cursor = this._replyCursors[root.id] ?? undefined;
      const response = await client.loadReplies(root.id, cursor);
      if (client !== this._client || epoch !== this._viewEpoch) return;
      let added: BluaCommentView[] = [];
      this._threads = updateView(this._threads, root.id, (current) => {
        const existing = new Set(current.replies.map((reply) => reply.id));
        added = response.replies
          .filter((reply) => !existing.has(reply.id))
          .map((reply) => this.dtoToView(reply, []));
        const merged = [...current.replies, ...added].sort(
          (left, right) =>
            Date.parse(left.createdAt) - Date.parse(right.createdAt) ||
            left.id.localeCompare(right.id),
        );
        return { ...current, replies: merged };
      });
      this._replyCursors = { ...this._replyCursors, [root.id]: response.nextCursor };
      if (added.length) void this.syncViewer(added);
    } catch (error) {
      if (client !== this._client || epoch !== this._viewEpoch) return;
      this.notify('Could not load more replies.', 'error');
      this.emitError(error);
    } finally {
      if (client === this._client && epoch === this._viewEpoch) {
        const next = new Set(this._loadingReplies);
        next.delete(root.id);
        this._loadingReplies = next;
      }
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
    this.persistDraft();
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
    this.persistDraft();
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
