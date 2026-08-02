import adapter from '@sveltejs/adapter-cloudflare';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

// Origins the browser may call directly from the component preview page.
// Loopback entries cover local `pnpm dev:api`; set BLUA_API_ORIGIN for a
// deployed API so the production preview keeps working under CSP.
const embedConnectOrigins = [
  'http://127.0.0.1:8787',
  'http://localhost:8787',
  ...(process.env.BLUA_API_ORIGIN ? [process.env.BLUA_API_ORIGIN] : []),
];

/** @type {import('@sveltejs/kit').Config} */
const config = {
  preprocess: vitePreprocess(),
  kit: {
    adapter: adapter({ config: 'wrangler.jsonc' }),
    csp: {
      mode: 'auto',
      directives: {
        'base-uri': ['self'],
        'connect-src': ['self', ...embedConnectOrigins],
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
  },
};

export default config;
