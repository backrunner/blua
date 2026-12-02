import { BLUA_THEME_TOKEN_NAMES, type BluaThemeMode, type BluaThemeTokens } from './theme.js';

export interface BluaFrameOptions {
  readonly endpoint: string;
  readonly siteKey: string;
  readonly pageKey: string;
  readonly pageTitle?: string | undefined;
  readonly heading?: string | undefined;
  readonly locale?: string | undefined;
  readonly theme?: BluaThemeMode | undefined;
  readonly themeTokens?: BluaThemeTokens | undefined;
  readonly plugins?: readonly string[] | undefined;
  /** Set explicitly for sites that suppress the iframe navigation's Referer. */
  readonly parentOrigin?: string | undefined;
}

/** Can also be called from a server template or static site generator. */
export function createBluaFrameUrl(options: BluaFrameOptions): string {
  const url = new URL('/embed', options.endpoint);
  url.searchParams.set('siteKey', options.siteKey);
  url.searchParams.set('pageKey', options.pageKey);
  for (const key of ['pageTitle', 'heading', 'locale', 'theme', 'parentOrigin'] as const) {
    const value = options[key];
    if (value) url.searchParams.set(key, value);
  }
  if (options.plugins?.length) url.searchParams.set('plugins', options.plugins.join(','));
  for (const token of BLUA_THEME_TOKEN_NAMES) {
    const value = options.themeTokens?.[token];
    if (value) url.searchParams.set(token, value);
  }
  return url.href;
}

/** Fit this iframe to its discussion. Call the returned function on unmount. */
export function connectBluaFrame(frame: HTMLIFrameElement): () => void {
  const host = frame.ownerDocument.defaultView;
  if (!host) throw new Error('The iframe needs a host window.');
  const frameOrigin = () => URL.parse(frame.src, frame.ownerDocument.baseURI)?.origin ?? 'null';
  const measure = () => {
    const origin = frameOrigin();
    if (origin !== 'null') frame.contentWindow?.postMessage({ type: 'blua:measure' }, origin);
  };
  let lastHeight = 0;
  let prevHeight = 0;
  let lastWidth = 0;
  let lastResizeAt = 0;
  const resize = (event: MessageEvent<unknown>) => {
    if (
      !frame.contentWindow ||
      event.source !== frame.contentWindow ||
      event.origin === 'null' ||
      event.origin !== frameOrigin()
    )
      return;
    const message = event.data;
    if (
      typeof message !== 'object' ||
      message === null ||
      !('type' in message) ||
      message.type !== 'blua:resize' ||
      !('height' in message) ||
      typeof message.height !== 'number' ||
      !Number.isSafeInteger(message.height) ||
      message.height < 1
    )
      return;
    const now = Date.now();
    const width = frame.clientWidth;
    let nextHeight = message.height;
    if (
      now - lastResizeAt < 150 &&
      width !== lastWidth &&
      nextHeight === prevHeight &&
      nextHeight < lastHeight
    ) {
      nextHeight = lastHeight;
    }
    prevHeight = lastHeight;
    lastHeight = nextHeight;
    lastWidth = width;
    lastResizeAt = now;
    frame.style.height = nextHeight + 'px';
  };
  host.addEventListener('message', resize);
  frame.addEventListener('load', measure);
  // The child also reports on first layout. Request its current size when
  // attaching late without inspecting a cross-origin frame document.
  if (host.document.readyState === 'complete') measure();
  else host.addEventListener('load', measure, { once: true });
  return () => {
    host.removeEventListener('message', resize);
    host.removeEventListener('load', measure);
    frame.removeEventListener('load', measure);
  };
}
