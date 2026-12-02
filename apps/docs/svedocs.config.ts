import { defineConfig } from 'svedocs/config';
import { messages } from './src/lib/messages.ts';

export default defineConfig({
  site: {
    name: 'Blua',
    title: 'Blua',
    description: 'Self-hosted comments for independent websites.',
    url: process.env.BLUA_DOCS_URL ?? 'https://blua.pwp.sh',
  },
  build: { mode: 'static' },
  theme: {
    defaultMode: 'system',
    readingStyle: 'plain',
    palette: { accent: '#a83153' },
    fonts: {
      sans: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans", sans-serif',
      display:
        'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans", sans-serif',
      mono: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
    },
    radius: '8px',
    nav: [
      { label: 'Handbook', labelKey: 'nav.handbook', href: '/docs' },
      { label: 'Playground', labelKey: 'nav.playground', href: '/playground' },
      { label: 'API', href: '/docs/api' },
    ],
    brand: { label: 'Blua', href: '/', mark: false },
    code: { copyButton: true, wrap: true },
  },
  search: { provider: 'local', scope: 'current' },
  ai: false,
  agent: { enabled: true, markdown: true, llms: true, negotiation: false },
  seo: { ogImage: false },
  checks: { assets: true, translations: true },
  i18n: {
    defaultLocale: 'zh',
    prefixDefaultLocale: false,
    locales: [
      { code: 'zh', label: '简体中文', hreflang: 'zh-CN', ogLocale: 'zh_CN' },
      { code: 'en', label: 'English', hreflang: 'en', ogLocale: 'en_US' },
      { code: 'ja', label: '日本語', hreflang: 'ja', ogLocale: 'ja_JP' },
    ],
    messages,
  },
});
