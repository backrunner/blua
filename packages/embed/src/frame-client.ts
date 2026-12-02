import type { BluaComments } from './blua-comments.js';
import type { BluaPluginErrorDetail, BluaRenderPlugin } from './plugins.js';
import { calloutsPlugin } from './plugins/callouts.js';
import { BLUA_THEME_TOKEN_NAMES, type BluaThemeToken } from './theme.js';

// Frame URLs carry CSS literals, never arbitrary declarations, resource URLs
// or references to other properties in the gateway document.
function frameTokenValue(token: BluaThemeToken, value: string): boolean {
  if (value.length > 300 || !/^[\w\p{L}\p{M}\p{N}\s#%.,()'"/+-]+$/u.test(value)) return false;
  for (const match of value.matchAll(/([\w-]+)\(/g)) {
    if (
      !/^(?:rgba?|hsla?|hwb|(?:ok)?l(?:ab|ch)|color(?:-mix)?|calc|min|max|clamp)$/i.test(
        match[1] ?? '',
      )
    )
      return false;
  }
  const property = token.startsWith('--blua-font-')
    ? 'font-family'
    : token.startsWith('--blua-radius-')
      ? 'border-radius'
      : token.startsWith('--blua-shadow-')
        ? 'box-shadow'
        : 'color';
  return CSS.supports(property, value);
}

async function loadFramePlugins(widget: BluaComments, names: string[]) {
  const plugins = await Promise.all(
    names.map(async (name) => {
      if (name === calloutsPlugin.name) return calloutsPlugin;
      try {
        const module = (await import(`/embed/plugins/${encodeURIComponent(name)}.js`)) as {
          default?: BluaRenderPlugin;
        };
        if (module.default?.name !== name || typeof module.default.enhance !== 'function')
          throw new Error('Invalid plugin');
        return module.default;
      } catch {
        widget.dispatchEvent(
          new CustomEvent<BluaPluginErrorDetail>('blua:plugin-error', {
            detail: { plugin: name, commentId: null },
            bubbles: true,
            composed: true,
          }),
        );
        return null;
      }
    }),
  );
  widget.plugins = plugins.filter((plugin) => plugin !== null);
}

function startFrame(parentOrigin: string) {
  const query = new URLSearchParams(location.search);
  const widget: BluaComments = document.createElement('blua-comments');
  widget.endpoint = location.origin;
  widget.frameParentOrigin = parentOrigin;
  widget.siteKey = query.get('siteKey') ?? '';
  widget.pageKey = query.get('pageKey') ?? '';
  widget.pageTitle = query.get('pageTitle') ?? '';
  widget.heading = query.get('heading') ?? '';
  widget.locale = document.documentElement.lang;
  const theme = query.get('theme');
  if (theme === 'light' || theme === 'dark') widget.theme = theme;
  const tokens: Partial<Record<BluaThemeToken, string>> = {};
  for (const name of BLUA_THEME_TOKEN_NAMES) {
    const value = query.get(name);
    if (value && frameTokenValue(name, value)) tokens[name] = value;
  }
  widget.themeTokens = tokens;
  const initial = document.body.querySelector('script[data-blua-bootstrap]');
  if (initial) widget.append(initial);
  document.body.append(widget);
  // The server has selected these names from the operator's catalogue.
  const enabled = document.body.dataset.plugins;
  if (enabled) void loadFramePlugins(widget, enabled.split(','));
  const measure = () => {
    const height = Math.ceil(widget.getBoundingClientRect().height);
    if (height > 0) parent.postMessage({ type: 'blua:resize', height }, parentOrigin);
  };
  window.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (
      event.source === parent &&
      event.origin === parentOrigin &&
      typeof event.data === 'object' &&
      event.data !== null &&
      'type' in event.data &&
      event.data.type === 'blua:measure'
    )
      measure();
  });
  new ResizeObserver(measure).observe(widget);
}

const parentOrigin = document.body.dataset.parentOrigin;
if (parentOrigin) startFrame(parentOrigin);
