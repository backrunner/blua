import {
  createBluaFrameUrl,
  serializeBluaBootstrap,
  translate,
  type BluaCommentsOptions,
  type BluaThemeToken,
} from '@blua/embed';

export function embedThemeTokens(buttonColor: string, cardRadius?: number) {
  const tokens: Partial<Record<BluaThemeToken, string>> = {};
  if (/^#[0-9a-f]{6}$/i.test(buttonColor)) {
    const channel = (offset: number) => {
      const srgb = Number.parseInt(buttonColor.slice(offset, offset + 2), 16) / 255;
      return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
    };
    const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
    // Pick the text color with the higher contrast against the chosen button.
    const darkText = (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05);
    tokens['--blua-color-primary'] = buttonColor;
    tokens['--blua-color-primary-ink'] = darkText ? '#000' : '#fff';
    tokens['--blua-color-primary-hover'] =
      `color-mix(in srgb, ${buttonColor} 85%, ${darkText ? 'white' : 'black'})`;
  }
  if (cardRadius !== undefined && Number.isFinite(cardRadius) && cardRadius >= 0)
    tokens['--blua-radius-card'] = cardRadius + 'px';
  return tokens;
}

function attribute(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

export function embedCode(
  mode: 'element' | 'iframe',
  options: Pick<
    BluaCommentsOptions,
    'endpoint' | 'siteKey' | 'pageKey' | 'locale' | 'theme' | 'themeTokens'
  >,
  callouts: boolean,
) {
  if (mode === 'iframe') {
    const src = createBluaFrameUrl({ ...options, plugins: callouts ? ['callouts'] : [] });
    return `<iframe title="${attribute(translate(options.locale ?? 'en', 'Comments'))}"
  src="${attribute(src)}"
  referrerpolicy="origin" loading="lazy"
  height="640" style="width: 100%; border: 0"></iframe>`;
  }
  const loader = new URL('/embed/lazy.js', options.endpoint).href;
  if (callouts) {
    const script = new URL('/embed.js', options.endpoint).href;
    const plugin = new URL('/embed/callouts.js', options.endpoint).href;
    return `<div id="discussion"></div>
<script type="module" fetchpriority="low">
  import { whenNear } from ${serializeBluaBootstrap(loader)};
  const discussion = document.getElementById('discussion');
  whenNear(discussion, async () => {
    const [{ mountBluaComments }, { calloutsPlugin }] = await Promise.all([
      import(${serializeBluaBootstrap(script)}),
      import(${serializeBluaBootstrap(plugin)})
    ]);
    if (discussion.isConnected) mountBluaComments(discussion, {
      ...${serializeBluaBootstrap(options)},
      plugins: [calloutsPlugin]
    });
  });
</script>`;
  }
  const styles = Object.entries(options.themeTokens ?? {}).map(
    ([name, value]) => `${name}: ${value}`,
  );
  const style = styles.length ? `\n  style="${attribute(styles.join('; '))}"` : '';
  return `<script type="module" fetchpriority="low" src="${attribute(loader)}"></script>
<blua-comments
  endpoint="${attribute(options.endpoint)}"
  site-key="${attribute(options.siteKey)}"
  page-key="${attribute(options.pageKey)}"
  locale="${attribute(options.locale ?? 'en')}"
  theme="${attribute(options.theme ?? 'auto')}"${style}
>
  <blua-lazy></blua-lazy>
</blua-comments>`;
}
