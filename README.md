<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./apps/admin/static/brand/blua-on-dark.svg" />
    <img src="./apps/admin/static/brand/blua.svg" alt="Blua" width="204" height="64" />
  </picture>
</h1>

Blua hosts independent comment threads for multiple websites. Visitors can post, reply, vote, read replies addressed to them, manage a site profile and request deletion inside the widget. Operators can search and moderate comments, configure spam decisions, block abusive accounts or networks, and export and restore the installation. The widget, account portal and Svelte administration support English, Chinese and Japanese.

## Documentation

The [Blua handbook](https://blua.pwp.sh/en/) covers hosting, embedding, moderation and recovery in Simplified Chinese, English and Japanese. The site includes a local widget playground and searchable guides.

Run the site from the repository root with Node 24 and pnpm 12.3.4.

```sh
pnpm install --frozen-lockfile
pnpm docs:dev
```

Open `http://localhost:4174`. Use `pnpm docs:build` and `pnpm docs:preview` to preview the prerendered site in `apps/docs/build`. Run `pnpm docs:deploy` to build and publish the handbook to `https://blua.pwp.sh` with Cloudflare Workers Static Assets. For a build hosted elsewhere, set `BLUA_DOCS_URL` to that origin for canonical links, language alternates and the sitemap.

Run the documentation navigation tests with `pnpm docs:test`. On a fresh machine, install the browsers first with `pnpm --filter @blua/docs exec playwright install chromium webkit`.

## Run privately with Docker

You need Docker with Compose. From this repository, create an environment file and restrict access to it.

```sh
cp .env.example .env
chmod 600 .env
```

Set `PUBLIC_ORIGIN` to the browser-facing origin. Behind a TLS reverse proxy, configure the proxy to overwrite `X-Real-IP` and list its exact socket IP in `TRUSTED_PROXY_IPS` so rate limits apply to individual clients. For the loopback quick start use `http://localhost:8080`. Generate two independent values with `openssl rand -hex 32` for `CURSOR_SECRET` and `BETTER_AUTH_SECRET`. Set `ADMIN_USER_ID` to a stable UUID and `BACKUP_KEY` to the output of `openssl rand -base64 32`. Keep a separate copy of the backup key.

**SQLite** stores SQL and private objects in the application volume.

```sh
docker compose up --build -d
```

**PostgreSQL** uses a separate database volume. Set `POSTGRES_PASSWORD` to a URL-safe random value and use both Compose files for commands against this installation.

```sh
export COMPOSE_FILE=compose.yaml:compose.postgres.yaml
docker compose up --build -d
```

Both SQL backends can use a private Cloudflare R2 bucket. Set `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` to select it. The local volume is the default object store. Avatars accept static PNGs up to 256 KiB and 512 × 512 pixels. A comment can include one JPEG, PNG or WebP with a description. Uploads can be up to 16 MiB, 50 megapixels and 12,000 pixels per side. The server saves a static WebP with metadata removed, at most 1,600 pixels on the long side and 768 KiB. A moderator can preview the quarantined image and approve publication. The site owner sets its image quota under **Sites**. Upload, replacement and erasure use the same API on both backends. [Object storage and upgrades](.agents/10-cloudflare-operations.md)

Provision the owner once. Set and export `ACCOUNT_EMAIL` and `ACCOUNT_PASSWORD` in your shell using a secure prompt or password manager. The password must have at least 12 characters. Users can choose their nickname and default avatar in the account portal. Omit `--owner` when provisioning an ordinary password account.

```sh
docker compose exec -T -e ACCOUNT_EMAIL -e ACCOUNT_PASSWORD blua \
  node --import tsx apps/private/src/provision.ts --owner
unset ACCOUNT_PASSWORD
```

Open `http://localhost:8080/account`, sign in and choose **Open admin**. In **Sites**, create a site key and enter each allowed embedding origin. Turnstile, GitHub, external moderation and notification providers are optional. Local rules, SQLite or PostgreSQL, filesystem object storage and background delivery polling run on the private host.

## Embed on a site

In the admin portal, open **Components**, enter your site and page keys, and preview the theme, button color and card radius. Open **Embed code** to copy those settings into your site. For a direct integration, use the browser-facing Blua origin for both the module and the element. Keep the page key stable when article titles or canonical URLs change.

```html
<script type="module" fetchpriority="low" src="https://comments.example.org/embed/lazy.js"></script>
<blua-comments
  endpoint="https://comments.example.org"
  site-key="privateplot"
  page-key="my-article"
  locale="en"
>
  <blua-lazy></blua-lazy>
</blua-comments>
```

The marker starts the widget and its first public request together within 600 px of the viewport. The first page includes up to eight threads and one reply per thread. Blua loads further pages on demand. The direct `/embed.js` module remains available for programmatic mounting.

For a CMS or a page that only accepts an iframe, paste the following HTML. Register the parent website's origin in **Sites → Allowed origins**. Both embedding methods use the same site and page keys, so readers see the same discussion.

```html
<iframe
  title="Article comments"
  src="https://comments.example.org/embed?siteKey=privateplot&amp;pageKey=my-article&amp;plugins=callouts"
  referrerpolicy="origin"
  loading="lazy"
  height="640"
  style="width: 100%; border: 0"
></iframe>
```

Use `theme="light"` or `theme="dark"` on the element, or `&theme=dark` in the iframe URL. The default follows the system. CSS custom properties set colors, fonts, radii and shadows. Shadow parts give access to individual controls.

```css
blua-comments {
  --blua-color-primary: #3859a8;
  --blua-radius-card: 8px;
}
blua-comments::part(submit) {
  border-radius: 999px;
}
```

The SDK includes React, Vue and Svelte components, a vanilla JS mount function, SSR helpers and a headless client. Each widget accepts its own renderer plugins. The optional `callouts` plugin formats Markdown notes, tips and warnings. Hosted iframes can also load trusted plugins installed by the operator. Build the installable tarball with `pnpm sdk:pack`. PrivatePlot uses `PUBLIC_BLUA_ENDPOINT`, `PUBLIC_BLUA_SITE_KEY` and the original article slug. [Framework examples, custom plugins, iframe sizing and theming](.agents/07-sdk-and-admin.md)

## Cloudflare development

Install Node 24 and pnpm 12.3.4. The local Wrangler configuration binds a control D1 database, a comment data D1 database, an R2 content bucket and the Jobs Worker. The SvelteKit portal proxies browser requests to the API through a Service Binding.

```sh
pnpm install --frozen-lockfile
pnpm db:seed:local
pnpm dev:api
```

In separate terminals run `pnpm dev:admin:worker` and `pnpm --filter @blua/jobs-worker dev`. The local portal is `http://127.0.0.1:5173` and the direct API is `http://127.0.0.1:8787`. Provision the owner and configure real D1 IDs, domains, bindings and secrets for a remote installation using the operations guide. [Deployment and recovery](.agents/10-cloudflare-operations.md)

## Verification and project documents

```sh
pnpm check
pnpm sdk:pack
```

Run `pnpm test:instance` against a disposable running instance with `BLUA_TEST_ORIGIN`, `BLUA_TEST_EMAIL` and `BLUA_TEST_PASSWORD` set. It creates a unique site and exercises identity, comment review, bans, profiles, content export and erasure over HTTP.

The handbook covers the requirements, architecture, provider research, roadmap and operational evidence. [Implementation handbook](.agents/README.md) · [Current verification and release work](.agents/18-implementation-status.md)
