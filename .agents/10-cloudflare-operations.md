# Deployment and recovery

## Cloudflare development

Use Node 24 and the pinned pnpm version. Run pnpm install --frozen-lockfile, pnpm db:seed:local, pnpm dev:api and pnpm dev:admin:worker. Keep the API and admin terminals running together. The public local portal is http://127.0.0.1:5173. The direct API port is 8787. The local seed creates the pk_demo site. Widget writes use Cloudflare's development challenge pair.

1. Generate a password account SQL file with pnpm account:provision. Supply ACCOUNT_EMAIL, ACCOUNT_PASSWORD (at least 12 characters) and ACCOUNT_SQL pointing to a new private file outside the repository. The command prints an account ID.
2. Apply that SQL to the local control store with `pnpm -C apps/api-worker exec wrangler d1 execute blua-control-dev --local --file /absolute/path/to/account.sql`.
3. Set ADMIN_USER_ID to the printed ID and BETTER_AUTH_SECRET to a random secret in apps/api-worker/.dev.vars. Restart the API. Use /account on the public portal to sign in and create your site.
4. Use the Jobs Worker with the same control and data stores to deliver outbox rows. Configure Wrangler local persistence consistently when running standalone Workers. For deployments, the actual D1 IDs must be identical in both workers.
5. Enable the chosen moderation provider at the API and the selected notification transports at Jobs. The portal only requires its service and static asset bindings.

## Cloudflare production

Provision a control D1 database, a data D1 database, a private content R2 bucket shared by API and Jobs and the configured queue/DLQ. Deployments must bind real resource IDs. Development Wrangler configurations use local names and test challenge credentials. Create environment-specific configs, apply all control and data migrations, provision the owner, and bind the portal to the correct API service. Use a single HTTPS public gateway for /account, /api/auth, /v1 and /embed.js. Configure PUBLIC_ORIGIN, CURSOR_SECRET, BETTER_AUTH_SECRET, TURNSTILE_SECRET, TURNSTILE_SITE_KEY and optional BACKUP_KEY explicitly.

The API uses the `IMAGES` binding to resize and encode comment attachments on upload. Each distinct transformation counts toward the account’s Images allowance. Readers fetch the saved WebP from private object storage after the public visibility check. Self-hosted installations perform the same conversion locally with sharp. [Cloudflare Images binding](https://developers.cloudflare.com/images/optimization/binding/)

### Updating the backrunner.blog deployment

The four `apps/*/wrangler.production.jsonc` files bind the production resources. Run the following commands from the repository root. The admin gateway serves `https://blua.backrunner.blog`. The API, Jobs and Assets Workers use private Workers endpoints.

```sh
pnpm exec wrangler d1 migrations apply CONTROL --config apps/api-worker/wrangler.production.jsonc --remote
pnpm exec wrangler d1 migrations apply DATA_00 --config apps/api-worker/wrangler.production.jsonc --remote
pnpm --filter @blua/admin build
pnpm exec wrangler deploy --config apps/api-worker/wrangler.production.jsonc
pnpm exec wrangler deploy --config apps/assets-worker/wrangler.production.jsonc
pnpm exec wrangler deploy --config apps/jobs-worker/wrangler.production.jsonc
pnpm exec wrangler deploy --config apps/admin/wrangler.production.jsonc
```

Wrangler preserves the API's existing Worker secrets on these updates. For a new installation, add the owner ID, independent session and cursor secrets, and backup key with `--secrets-file` on the first API deployment. Use a real hostname-scoped Turnstile key pair when enabling challenges. In PrivatePlot, set `PUBLIC_BLUA_ENDPOINT=https://blua.backrunner.blog` and `PUBLIC_BLUA_SITE_KEY=privateplot` as Worker variables. The site's allowed origin is `https://backrunner.blog`.

For direct mail, onboard the sender domain to Cloudflare Email Service, authorize the sender addresses on the Jobs Worker binding and set MAIL_PROVIDER and MAIL_FROM. Test recipient acceptance with an operator-owned address. A local simulated send does not verify domain onboarding or deliverability. [Cloudflare Email Sending](https://developers.cloudflare.com/email-service/api/send-emails/workers-api/)

## Private Docker installation

Follow the [root quick start](../README.md). Compose binds the service to loopback and persists the database and objects in a volume owned by the non-root application user. Publish through a TLS reverse proxy and set `PUBLIC_ORIGIN` to that external origin. Set `TRUSTED_PROXY_IPS` to the comma-separated socket IPs of the proxy instances and configure them to overwrite `X-Real-IP` with the connection address. Leave the list empty for direct service. An absent or malformed address falls back to the socket peer. Configure SMTP and the local rules filter for an installation without Cloudflare dependencies. Supply independent secrets for cursor/network signing, sessions and archives. PostgreSQL uses a private Compose network and its own persistent volume.

Schema changes run before serving requests. Upgrades should first run on a restored copy. If startup reports an incompatible schema, retain the volume and application image for diagnosis. Upgrade code and migrations together. Use normal database tooling for online logical or physical backups where appropriate.

### Object storage and upgrading existing sites

The Workers API and Jobs Worker share the private `CONTENT` R2 binding. A private Node deployment defaults to its application volume. To use R2 from Docker, supply an S3-compatible `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`. Use an HTTPS endpoint and a bucket-scoped credential with read, write, list and delete permissions. A loopback HTTP endpoint is accepted for development. When moving an existing installation, pause writes and delivery, copy the complete object store including its erasure ledger, verify object counts and bytes, then switch the configuration. [Cloudflare R2 and the AWS SDK](https://developers.cloudflare.com/r2/examples/aws/aws-sdk-js-v3/)

Apply data migration `0006_reply_access.sql` to each data D1 store before switching Workers. Private SQLite applies that migration on startup. PostgreSQL applies `0003_reply_access.sql`. The migration adds reply receipts and links registered embed credentials to their first-party session. Readers with a registered embed token issued by the earlier version reconnect once. Legacy archives restore with empty read receipts and require fresh sessions.

D1 and private SQLite use data migrations through `0007_comment_images.sql`; PostgreSQL applies its corresponding `0004_comment_images.sql`. Apply the data migration before publishing writers or starting scheduled cleanup. PostgreSQL retries serialization failures in SQL-only transactions. The HTTP instance check verifies eight readers voting, switching and withdrawing concurrently.

The storage probe names `control-d1` and `data-00-d1` identify the two logical bindings across runtimes. The private adapter connects them to the configured SQL database. The Docker build installs workspace dependencies in a layer shared across source changes. The Cloudflare and Node adapters produce different admin bundles. The workspace build compiles the selected admin adapter directly. For a private server, `pnpm private:build` produces the Node handler.

## Blua archives

1. Stop incoming writes and quiesce all dispatchers. Set MAINTENANCE_MODE=1 on both the API and jobs runtimes. Drain in-flight requests. Keep the operator login and backup endpoints reachable.
2. Set BACKUP_KEY to a base64 encoding of 32 random bytes. Preserve the key separately from archive storage.
3. In Settings choose Create backup, then Download. The encrypted binary contains a versioned logical archive of all product tables, referenced original Markdown bodies, account and site avatar objects, and the suppression ledger as of the snapshot. Keep an independently protected current copy of the erased/ ledger.
4. Provision an isolated target, apply the schema and create the recovery operator with the same ADMIN_USER_ID. Configure the source backup key. Retain the original Better Auth encryption secret separately to recover encrypted OAuth access and refresh tokens. Copy the **current** erased/ ledger from the source bucket or object directory.
5. Upload the archive through Import backup. The API rejects a bad key, modified payload or occupied target. Data and control have separate committed restore markers so the same archive can resume after interruption. The importer replays erasure requests and invalidates recovered sessions and cached capability responses.
6. Sign in again. Compare site/page counts, authorship, object bytes and moderation state. Confirm erased subjects cannot be read and queued messages will only target eligible recipients. Enable traffic and delivery after verification.

The interactive archive is intended for small installations. Its upload ceiling is 32 MiB and Worker memory, D1 query and batch limits also apply. For large installations use native snapshots under the same write freeze. Back up both D1 stores with Wrangler D1 export and copy the private R2 prefixes. For PostgreSQL use pg_dump/pg_restore plus the object volume. For SQLite use the SQLite backup API or .backup plus the object volume. Retain a current suppression ledger separately and enforce it before opening a restored installation. A volume snapshot of a running SQLite WAL database must include the WAL or use a consistent database backup operation.

An operator owns the backup schedule, age monitoring, expiry policy, off-site copies and periodic restore drill. Record archive size, deployment version, key ID, schema revision, last included write, restore duration and observed data counts.

## Release acceptance details

The following requirements guide qualification and future releases. Use the implementation review for the behavior available in this revision.

### Cost Control

Main cost drivers:

- D1 rows read/write and storage.
- Worker requests/CPU, especially Markdown, FTS, SMTP and import.
- R2 Class A/B operations and storage.
- Queue operations (message size and retries amplify).
- Workers AI/external LLM tokens.
- Email/third-party provider quotas.

Control measures:

- keyset/covering index, bootstrap merge, short cache.
- event only pass ID, small payload; reduce meaningless fan-out.
- AI per site daily budget, input cap, repeated hash cache, sampling and circuit breaker.
- Upload/storage/export quotas and lifecycle.
- Notification targets/frequency thresholds, avoid configuration errors causing storms.
- Atomic usage reservation before call, settle by deployment/provider/site/actor/operation; Rate Limit binding and metric not as hard budget source of truth.
- Site trust/probation and recipient/channel/Queue fan-out hard cap; budget exhausted retain comment/inbox while stopping expensive side effects.
- Monthly site-aggregated usage, but do not include high base site ID in regular metrics label.

### Runbook List

A runnable runbook must be available before formal release:

- API 5xx/latency burn.
- D1 primary/replication failure and shard capacity alert.
- outbox/Queue backlog, DLQ replay.
- Turnstile all failure or hostname mismatch.
- moderation provider/AI budget failure.
- Resend/SMTP/Cloudflare Email, Discord, Telegram, Bark failure.
- R2 upload/download/orphan anomalies.
- OAuth provider/Better Auth session failure.
- secret leakage and rotation.
- signing key/token family, MFA recovery/all owner lockout and break-glass.
- public/private cache cross Origin/actor/site leakage and automatic CDN bypass Worker.
- stored XSS, malicious SDK/npm artifact and renderer batch re-render.
- SSRF/DNS rebinding, egress broker and custom endpoint emergency disable.
- malicious tenant spam/phishing outbound, provider/domain reputation and outbound kill switch.
- doxxing, trusted threat, highly restricted content, report brigading and auditor abuse.
- DSR/retention anomalies, audit digest mismatch and personal-data breach assessment.
- Data accidental deletion, Time Travel, new database recovery and binding switch.
- SDK breaking regression and server compatibility mitigation.
