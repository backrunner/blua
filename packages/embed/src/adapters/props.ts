import { loadWhenNear } from '../viewport.js';
import type { ApiBootstrapResponse } from '../api-client.js';
import type { BluaComments } from '../blua-comments.js';
import type { BluaRenderPlugin } from '../plugins.js';
import type { BluaThemeMode, BluaThemeTokens } from '../theme.js';
export interface CommentProps {
  endpoint: string;
  siteKey: string;
  pageKey: string;
  pageTitle?: string | undefined;
  locale?: string | undefined;
  heading?: string | undefined;
  theme?: BluaThemeMode | undefined;
  themeTokens?: BluaThemeTokens | undefined;
  plugins?: readonly BluaRenderPlugin[] | undefined;
  bootstrap?: ApiBootstrapResponse | undefined;
}
export function attributes(p: CommentProps): Record<string, string> {
  const entries: [string, string | undefined][] = [
    ['endpoint', p.endpoint],
    ['site-key', p.siteKey],
    ['page-key', p.pageKey],
    ['page-title', p.pageTitle],
    ['locale', p.locale],
    ['heading', p.heading],
    ['theme', p.theme],
  ];
  return Object.fromEntries(
    entries.filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
}

const noPlugins: readonly BluaRenderPlugin[] = [];

// Assign rich values as DOM properties even before customElements.define()
// upgrades the element (including React 18 and server-hydrated markup).
export function configureElement(
  element: BluaComments,
  plugins: CommentProps['plugins'],
  tokens: CommentProps['themeTokens'],
) {
  element.plugins = plugins ?? noPlugins;
  element.themeTokens = tokens;
}

export function registerWhenNear(element: BluaComments) {
  return loadWhenNear(element, () => import('../register.js'));
}
