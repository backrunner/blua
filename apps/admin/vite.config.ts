import nodeAdapter from '@sveltejs/adapter-node';
import adapter from '@sveltejs/adapter-cloudflare';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

type WebOrigin =
  | `https://${string}.${string}`
  | `http://${string}.${string}`
  | `http://localhost:${number}`
  | `https://localhost:${number}`;
function previewOrigin(value: string): WebOrigin {
  const url = new URL(value);
  if (!['https:', 'http:'].includes(url.protocol) || url.origin !== value)
    throw new Error('BLUA_API_ORIGIN must be a bare HTTP or HTTPS origin');
  return url.origin as WebOrigin;
}
const embedConnectOrigins = [
  previewOrigin('http://127.0.0.1:8787'),
  previewOrigin('http://localhost:8787'),
  ...(process.env.BLUA_API_ORIGIN ? [previewOrigin(process.env.BLUA_API_ORIGIN)] : []),
];

export default defineConfig({
  plugins: [
    sveltekit({
      preprocess: vitePreprocess(),
      adapter:
        process.env.BLUA_TARGET === 'node' ? nodeAdapter() : adapter({ config: 'wrangler.jsonc' }),
      csp: {
        mode: 'auto',
        directives: {
          'base-uri': ['self'],
          'connect-src': ['self', 'https://challenges.cloudflare.com', ...embedConnectOrigins],
          'default-src': ['self'],
          'font-src': ['self'],
          'form-action': ['self'],
          'frame-ancestors': ['none'],
          'img-src': ['self', 'data:'],
          'object-src': ['none'],
          // Cloudflare Turnstile (comment challenge) is loaded at runtime by the
          // embedded blua-comments component on the components page.
          'script-src': ['self', 'https://challenges.cloudflare.com'],
          'frame-src': ['https://challenges.cloudflare.com'],
          // 'unsafe-hashes' + hashes allow the two framework-generated style
          // attributes (SvelteKit's display:contents wrapper and the route
          // announcer) without opening style attributes to anything else.
          'style-src': [
            'self',
            'unsafe-hashes',
            'sha256-tcbDxjMo+xKqM21aCGYbs/QAJqB7yUXC06oPWDapBgc=',
            'sha256-S8qMpvofolR8Mpjy4kQvEm7m1q8clzU4dfDH0AmvZjo=',
          ],
        },
      },
      csrf: { trustedOrigins: [] },
    }),
  ],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: false,
  },
});
