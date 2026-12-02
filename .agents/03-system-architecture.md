# System architecture

The installation owns its public origin and one or more embedding origins. A site key identifies a tenant. A page key identifies a discussion within that tenant. The browser never receives Cloudflare bindings, database credentials, provider API keys or the operator session from the account bridge.

```mermaid
flowchart LR
  Host[Host article] --> Embed[Blua SDK]
  Embed --> Gateway[Public HTTP gateway]
  Operator[Operator or account holder] --> Portal[SvelteKit portal]
  Portal --> Gateway
  Gateway --> Auth[Better Auth]
  Gateway --> Comments[Hono and Drizzle]
  Auth --> Control[(Control SQL)]
  Comments --> Control
  Comments --> Data[(Comment data and outbox)]
  Comments --> Content[(Private objects)]
  Comments --> Filter[Selected moderation provider]
  Data --> Jobs[Scheduled dispatcher]
  Jobs --> Providers[Mail and push transports]
```

## Runtime mapping

| Responsibility | Cloudflare | Private container |
| --- | --- | --- |
| API and authorization | API Worker | Same Hono application behind a Node HTTP server |
| Public portal | SvelteKit Cloudflare adapter; Service Binding forwards API and auth routes | SvelteKit Node handler on the same port as the API |
| SQL | Drizzle over CONTROL and DATA_00 D1 bindings | SQLite WAL with immediate batch transactions or PostgreSQL with bound parameters and serializable SQL batches with bounded retries |
| Content | Private R2 bucket | Files under the mounted data directory with atomic rename, or a private R2 bucket through the S3 API |
| Embed distribution | API Worker static asset, optionally forwarded by the portal | Browser module served at /embed.js |
| Background work | Jobs Worker cron processes durable outbox rows; Queue probe validates the separate queue boundary | In-process polling with persisted leases and retry times |
| Authentication | First-party portal with a fixed public origin | Same endpoints and cookies with a fixed origin behind TLS |

New private databases apply versioned SQL at startup. PostgreSQL uses its own ordered DDL, 64-bit millisecond timestamps, bound positional parameters and a transaction-scoped migration lock. An application data migration must exercise all supported engines. An operator can use an external PostgreSQL server with a database URL.

## Consistency

The control store owns sites, origins and authentication. The data store owns actors, pages, comments, votes, rate-limit windows, privacy requests and the outbox. New comments, guest identity, counters, event and idempotency record share one data transaction. Delivery re-reads the recipient and comment state immediately before sending. Remote provider acceptance can precede a process crash, so receiver-side idempotency matters.

An embed fetches a bounded page of roots and a bounded reply preview per root. Public bootstrap uses a weak ETag. Private state is queried separately with a scoped token. A failed model call can hold a comment for review. A failed notification cannot roll back a published comment.

## Operations and scale

Use a public gateway origin for the embed, account window and static module. On Cloudflare the privileged API can stay behind the portal Service Binding, subject to the operator's routing policy. The supplied implementation serves a single data shard. Additional shards require explicit routing, archive enumeration, erasure fan-out and verified recovery before enabling assignments.

Search and full archives have different cost profiles from thread reads. Measure query latency on densely replied pages and operator searches at the expected tenant size. Use an isolated maintenance target for restores. Keep regional residency, encrypted volumes, R2 location policy and processor agreements in deployment configuration.

The content bucket stores private Markdown objects, public-profile PNGs served through a validating route, encrypted archives and the erasure ledger. Site search and thread reads consume SQL projections without fetching every body from object storage. An author edit replaces the immutable body reference in the same transaction as the rendered text and revision.

## Release acceptance details

The following requirements guide qualification and future releases. Use the implementation review for the behavior available in this revision.

### Consistency Model

#### D1

- Writes are sent to primary.
- After enabling read replication, regular read requests use `withSession('first-unconstrained')` to obtain low-latency ordered reads.
- Write-after-read, audit operations, and requests requiring the latest configuration use the last D1 bookmark or `first-primary`.
- The API wraps the bookmark as `Blua-Consistency-Token`; the SDK returns it within a limited time and does not treat it as an authentication credential.
- Counters and entity states are updated within the same D1 batch; application-layer race windows are not relied upon.

#### D1 and R2

There are no atomic transactions between D1 and R2:

- Uploads first enter `tmp/{uploadId}`, and D1 creates an asset reservation.
- Comment transactions only reference finalized assets.
- Objects that fail finalize/association are cleaned up by scheduled jobs.
- Deletion first marks the object as invisible in D1 and writes a cleanup outbox, then idempotently deletes the R2 object.
- Deletion tasks are considered successful if the object does not exist.

R2 binding reads and writes have strong consistency, but objects cached through public custom domains are still subject to HTTP cache behavior. Therefore, public objects use content-addressed/versioned keys and do not override original keys.

#### Queue and External Provider

- The Queue may deliver messages multiple times.
- External provider calls carry available idempotency keys; if the provider does not support it, local delivery status is used for deduplication.
- After network timeouts, results may be unknown. Before retries, check the provider's capabilities to query the status, or accept replay of the same idempotency key.

### Scaling Path

#### Initial Capacity Model

MVP Validation Goal: 100 sites, 1 million comments, 100 RPS public read, 10 RPS aggregated write, plus 10x short burst. This number is used for load testing and does not represent the fixed upper limit for D1.

#### Scaling Order

1. Fix index, rows-read, payload and cache hit.
2. Enable D1 read replication and pass session bookmark.
3. Move heavy processing to jobs Worker, adjust Queue batch/concurrency.
4. Distribute data by site to more D1 shard.
5. Introduce site-specific shard for individual extremely hot sites; introduce Durable Object only when serial coordination or real-time connection is required.
6. Long-term analysis data is exported to R2 via events, rather than performing infinite scan on the comment main database.

### Architectural Invariants

- Business modules cannot directly read the shard binding name from the request.
- Any data warehouse call must explicitly pass in `SiteScope`.
- Public `siteKey`, CORS, and Turnstile are not admin authentication.
- Public DTO and shared cache must be credentialless published projections; private overlay never degrades to public response.
- URLs provided by users, Markdown, template variables, and provider responses are all untrusted.
- URLs that users can influence can only be handled through typed egress policy; DNS resolution at save time is not DNS rebinding protection.
- Request-level state is not stored in global variables of the Worker module.
- Each Promise must be awaited, returned, explicitly void, or passed to `ctx.waitUntil()`.
- Large/unknown responses must be processed in a streaming manner.
- External side effects must be idempotent replayable and observable.
- Expensive external calls, object reservations, and notification fan-out must acquire persistent usage reservations before execution; Rate Limit binding/metrics do not bear the correctness of hard budget.
- Imports, recovery, backfill, re-rendering, and audit rule reruns default to disallowing historical notifications.
- Any kill switch must have scope of deployment/provider/site, reason, owner, expiry, audit, and recovery testing.
