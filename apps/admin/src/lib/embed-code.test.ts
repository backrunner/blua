import { describe, expect, it } from 'vitest';
import { embedCode, embedThemeTokens } from './embed-code.js';

const site = { endpoint: 'https://comments.example.org', siteKey: 'my-site', pageKey: '/a?b&c' };

describe('embed code', () => {
  it('preserves the preview styles in the HTML, plugin and iframe snippets', () => {
    const themeTokens = embedThemeTokens('#124578', 0);
    const options = { ...site, themeTokens };
    expect(themeTokens['--blua-color-primary-ink']).toBe('#fff');
    expect(embedThemeTokens('#eeeeee')['--blua-color-primary-ink']).toBe('#000');
    const html = embedCode('element', options, false);
    expect(html).toContain('--blua-color-primary: #124578');
    expect(html).toContain('--blua-radius-card: 0px');
    expect(embedCode('element', options, true)).toContain(JSON.stringify(themeTokens));
    const iframe = embedCode('iframe', options, true);
    const src = /src="([^"]+)"/.exec(iframe)?.[1] ?? '';
    const query = new URL(src.replaceAll('&amp;', '&')).searchParams;
    expect(query.get('pageKey')).toBe(site.pageKey);
    expect(query.get('plugins')).toBe('callouts');
    for (const [token, value] of Object.entries(themeTokens)) expect(query.get(token)).toBe(value);
  });

  it('uses inherited styles when the customization fields are cleared', () => {
    expect(embedThemeTokens('', undefined)).toEqual({});
    expect(embedThemeTokens('invalid', -1)).toEqual({});
    expect(embedCode('element', site, false)).not.toContain('style=');
    expect(embedCode('iframe', site, false)).not.toContain('--blua-');
  });
});
