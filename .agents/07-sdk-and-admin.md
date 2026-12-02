# SDK, account panel and admin

## HTML and CSR

Serve the compiled browser module from the public Blua gateway. Register the exact embedding origin under the site's settings before enabling writes. HTTPS is required on public origins. Browsers treat localhost as a secure context for development.

```html
<script type="module" fetchpriority="low" src="https://comments.example.org/embed/lazy.js"></script>
<blua-comments
  endpoint="https://comments.example.org"
  site-key="privateplot"
  page-key="my-first-article"
  page-title="My first article"
  locale="ja"
>
  <blua-lazy></blua-lazy>
</blua-comments>
```

The module registers one custom element per browser registry. Each instance owns a scoped guest token, draft, pagination and composer. The browser can read public threads without an account. Typing an author name and posting issues a site capability. The first-party account page offers a default nickname and private avatar for new sites. Each new site receives its own avatar object and can customize its profile independently. In the composer, **Attach an image** accepts one JPEG, PNG or WebP and a description. The operator opens the private preview under **Comments** and approves or rejects the submission. The browser and SSR render the description as the approved image’s alternative text. The account panel permits nickname/avatar changes, personal export, opt-in notifications for registered users, and an erasure request.

In **Components**, choose a theme, button color and card radius and preview them together. **Embed code** copies those settings into either integration. For further changes, use `--blua-*` properties from packages/embed/src/theme.ts for theme tokens and shadow parts for element-specific styles. Integrators that need complete control of the markup can render the headless client's public DTOs. Keep the distinction between escaped plain text and server-rendered safe HTML.

```css
blua-comments::part(composer) { border-radius: 6px; }
blua-comments::part(content) { line-height: 1.7; }
blua-comments::part(account) { margin-block: 1rem; }
```

## Vanilla JavaScript and render plugins

`mountBluaComments(container, options)` appends one configured element and returns it. Attach DOM listeners to that element, assign a new `plugins` array or `themeTokens` object to update it, and call `remove()` on unmount. In a browser module served by the gateway, use the same imports from `https://comments.example.org/embed.js` and `https://comments.example.org/embed/callouts.js`.

```ts
import { mountBluaComments } from '@blua/embed/register';
import { calloutsPlugin } from '@blua/embed/plugins/callouts';
import type { BluaRenderPlugin } from '@blua/embed';

const codeLabels: BluaRenderPlugin = {
  name: 'code-labels',
  enhance(body) {
    for (const code of body.querySelectorAll('code')) {
      code.part.add('inline-code');
    }
  },
};

const thread = mountBluaComments(document.querySelector<HTMLElement>('#discussion')!, {
  endpoint: 'https://comments.example.org',
  siteKey: 'privateplot',
  pageKey: 'my-first-article',
  theme: 'light',
  themeTokens: { '--blua-color-primary': '#3859a8', '--blua-radius-card': '8px' },
  plugins: [calloutsPlugin, codeLabels],
});
thread.addEventListener('blua:comment-created', () => console.log('Comment submitted'));
```

Style the part introduced above with `blua-comments::part(inline-code)`. Built-in parts include `root`, `header`, `heading`, `count`, `sort`, `composer`, `input`, `composer-toolbar`, `submit`, `comments`, `comment`, `reply`, `avatar`, `author`, `content`, `actions`, `image-picker`, `privacy`, `lock-notice`, `toast`, `account-toggle`, `account` and `account-panel`. Replies and edits open the composer inline under the comment; Escape cancels. The exported `BLUA_THEME_TOKEN_NAMES` lists every supported CSS token. Ancestor CSS variables can theme a whole section. Use `themeTokens` for per-instance overrides and `theme` to select `auto`, `light` or `dark`.

Plugins run synchronously in array order on the detached, sanitized body of each visible comment or reply. The second argument provides `comment` and `locale`. Use DOM methods and `textContent` to build new content. Include only plugin code you trust on your site. If a plugin throws, the widget restores that comment's original Markdown rendering and emits `blua:plugin-error` with `{ plugin, commentId }`. Deleted comments keep their tombstones. SSR and no-JavaScript readers receive the original sanitized Markdown rendering.

To try `callouts`, post the following Markdown. The plugin preserves links and inline formatting inside the quote and exposes `callout`, `callout-tip` and `callout-title` parts. Other supported markers are `[!NOTE]`, `[!IMPORTANT]`, `[!WARNING]` and `[!CAUTION]`.

```md
> [!TIP]
> Keep the **page key** stable when renaming an article.
```

## Hosted iframe

Use the public gateway's `/embed` URL in a CMS iframe block. Set a descriptive title and height. A plain iframe scrolls as its thread grows. The required parameters are `siteKey` and `pageKey`. Optional parameters include `pageTitle`, `heading`, `locale`, `theme`, `plugins` and individual `--blua-*` tokens.

```html
<iframe
  id="discussion"
  title="Article comments"
  src="https://comments.example.org/embed?siteKey=privateplot&amp;pageKey=my-first-article&amp;theme=dark&amp;plugins=callouts&amp;--blua-radius-card=8px"
  referrerpolicy="origin"
  loading="lazy"
  height="640"
  style="width: 100%; border: 0"
></iframe>
```

Register the parent site's exact origin in **Sites → Allowed origins**. The gateway reads the origin from the iframe navigation's referrer. If the host strips referrers, include `parentOrigin=https%3A%2F%2Fblog.example.org` in the URL. The response restricts framing to that registered origin. The host's CSP must allow the gateway in `frame-src`. For installations using Turnstile, include the gateway hostname in the challenge configuration for iframe use.

Stylesheets on the parent page can style the iframe box. Pass CSS token values in the URL to style its contents. Colors, lengths, font families and shadows use CSS literals. Encode them with `createBluaFrameUrl`, including color values that contain a hash.

The gateway ships `callouts`. Operators can also serve a trusted browser ES module at `/embed/plugins/<name>.js`, for example by placing it in `apps/admin/static/embed/plugins/` before building or serving it from the gateway's reverse proxy. The module must default-export a plugin whose `name` matches the filename. Set the gateway's `BLUA_FRAME_PLUGINS` environment variable to the comma-separated names to enable. Names start with a lowercase letter and accept up to 64 lowercase letters, digits or hyphens. An iframe URL with `plugins=callouts,code-labels` enables those renderers in that order. Only the requested, installed modules load. A failed import leaves the remaining renderers available. For example, serve this as `/embed/plugins/code-labels.js` and set `BLUA_FRAME_PLUGINS=code-labels`.

```js
export default {
  name: 'code-labels',
  enhance(body) {
    for (const code of body.querySelectorAll('code')) {
      const label = body.ownerDocument.createElement('kbd');
      label.textContent = code.textContent;
      code.replaceWith(label);
    }
  },
};
```

```js
import { createBluaFrameUrl, connectBluaFrame } from '@blua/embed';

const frame = document.querySelector('#discussion');
frame.src = createBluaFrameUrl({
  endpoint: 'https://comments.example.org',
  siteKey: 'privateplot',
  pageKey: '/articles/hello?edition=2',
  parentOrigin: location.origin,
  locale: 'zh',
  themeTokens: { '--blua-color-primary': '#3859a8' },
  plugins: ['callouts'],
});
const disconnect = connectBluaFrame(frame);
// In your framework's unmount callback, call disconnect().
```

For automatic height on a plain HTML page, import `connectBluaFrame` from the gateway's small `/embed/host.js` module and call it on the existing iframe. This resizes each instance as comments, replies and the account panel change. The iframe's guest and account operations retain the parent site's origin checks. Account consent opens in a first-party window.

## Framework integration

Run `pnpm sdk:pack` to build packages/embed/dist/blua-embed-0.0.0.tgz. Install this tarball in an independent application or reference @blua/embed in the workspace. Frameworks are optional peers.

All three adapters accept `theme`, `themeTokens` and `plugins`, as well as host IDs, classes and inline styles. Use `className` in React and `class` in Vue or Svelte. In a server-component framework, pass plugin functions from a client component.

```tsx
import { BluaComments } from '@blua/embed/react';
import { calloutsPlugin } from '@blua/embed/plugins/callouts';

export function Discussion() {
  return <BluaComments endpoint="https://comments.example.org"
    siteKey="privateplot" pageKey="my-first-article" locale="en"
    themeTokens={{ '--blua-radius-card': '8px' }} plugins={[calloutsPlugin]} />;
}
```

```vue
<script setup lang="ts">
import { BluaComments } from '@blua/embed/vue';
</script>
<template>
  <BluaComments endpoint="https://comments.example.org"
    site-key="privateplot" page-key="my-first-article" locale="zh" />
</template>
```

```svelte
<script lang="ts">
  import BluaComments from '@blua/embed/svelte';
</script>
<BluaComments endpoint="https://comments.example.org"
  siteKey="privateplot" pageKey="my-first-article" locale="ja" />
```

For SSR, load a public bootstrap on the server and pass the optional bootstrap prop to an adapter. The framework renders a readable comment list and an escaped application/json payload. Client registration happens in a mount effect. Plain server templates can use the same behavior directly.

```ts
import {createBluaApiClient, renderBluaCommentsSsr} from '@blua/embed';

const props = {endpoint: 'https://comments.example.org', siteKey: 'privateplot', pageKey: slug};
const bootstrap = await createBluaApiClient(props).bootstrap('newest', 'compact');
const html = renderBluaCommentsSsr({...props, bootstrap, locale: 'en'});
```

Never serialize a private session or an author-only pending response into a shared page cache. Host CSP must permit the SDK source and the gateway for connect-src and avatar img-src. When Turnstile is active, allow the official challenge origin for script and frame loading. Keep private account operations out of host service-worker caches.

## PrivatePlot

The Astro ArticleComment component reads PUBLIC_BLUA_ENDPOINT and PUBLIC_BLUA_SITE_KEY as Worker variables or at build time. Set both values for the target installation. Add the blog's exact origin to the selected site. The loader imports embed.js near the viewport, reuses the article slug and title, inherits the document language and cleans up on disconnect. Leaving both variables unset hides comments. An incomplete pair fails configuration validation.

## Operator and user interfaces

The portal negotiates English, Simplified Chinese or Japanese using an explicit lang query, language cookie and Accept-Language. The switcher persists the choice and the server sets the document language. Locale selection applies to status messages, labels, accessible names and dates.

The first-party /account page handles credential login, configured social login, consent, personal data and logout. The management pages require the designated operator. Overview shows storage readiness. In Components, choose the site and page, preview a theme and open **Embed code** to copy Web Component or iframe HTML. Comments supports search and moderation. Settings manages sites, policies, bans, privacy tickets and backups.

## Release acceptance details

The following requirements guide qualification and future releases. Use the implementation review for the behavior available in this revision.

### Accessibility

- Comment list uses `<ol>/<li>/<article>` semantic elements, nested visually without disrupting reading order.
- Reply button carries target author and comment context; focus can return to trigger point after moving to the composer.
- Submit, pending, error, and new replies are notified via moderate `aria-live` announcements, without reading the entire list.
- All icon buttons have accessible names and tooltips; vote state uses pressed/state semantics.
- Modal lightbox focus trap, Escape key to close, and restore focus after closing.
- Infinite scroll must also provide a focusable "load more" control.
- Animations follow `prefers-reduced-motion`, and animations should not be used as the only state indicator.
- Colors, focus, error, and disabled states meet WCAG 2.2 AA.

### Browser and Framework Compatibility

- Evergreen Chrome/Edge/Firefox/Safari for the latest two major versions.
- React, Vue, Svelte support their own mainstream current major and one prior major, with specific matrices validated on each release.
- Custom Elements, Shadow DOM, AbortController, Intl are baseline; necessary polyfills are explicitly chosen by integrators and not included in the default package.
- DSD has static fallback when not supported.
- CSP documentation lists APIs, assets, Turnstile, and optional avatar/social domain names, without requiring `unsafe-eval`.
- Comment HTML is only injected via internal `SafeCommentHtml` sink. Support for browsers using Trusted Types: SDK can receive policies/factories provided by the host; prohibit renderer hooks from returning uncleaned strings to bypass this sink.
- Default does not directly connect to third-party avatar/comment images, favicon, or link preview from guest browsers; use Blua secure object/proxy or local fallback to avoid relationship and referrer leakage.

### SDK/Management End Test Matrix

| Layer | Test |
| --- | --- |
| SDK core | store/command property tests, abort/race, idempotency, token rotation |
| Embed | Web Test Runner/Vitest DOM, slots/parts, keyboard, axe |
| SSR | Node + Worker runtime import, safe serialization, DSD/fallback snapshot |
| Framework | various framework mount/unmount/props/events/SSR hydration contract suite |
| Admin | Svelte component tests, server action auth/RBAC, Playwright workflow |
| Cross-origin | two different localhost origin + API, verify CORS, popup postMessage, ITP-independent token |
| Cache privacy | two origin/actor/site for hot cache sequential requests, verify public body, private overlay, ETag/304 and credential no-store |
| DOM security | XSS/KaTeX/Unicode corpus, Trusted Types/CSP report, safe SSR serializer, no third-party media request |
| Admin security | TOTP enrollment/recovery, fresh session, revocation, BFLA, sensitive view, second approval |
| Visual | light/dark, 320/768/1440 width, long name/long word/deep thread screenshot regression |

Run the same end-to-end behavior suite on vanilla, React SSR, Vue SSR, SvelteKit examples before release.
