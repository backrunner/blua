# Module responsibilities

| Location | Owns | Important boundary |
| --- | --- | --- |
| packages/contracts | Zod wire contracts, problem details and versioned events | Public DTOs omit source Markdown, account email, IP and session material |
| packages/domain | Markdown rendering, thread projection, cursor signing, token generation, window decisions | Pure code shared by Workers, Node and SDK |
| packages/db | Drizzle schemas for control and comment stores | Migrations are additive for existing D1 and SQLite databases |
| packages/security | Request IDs, safe error metadata and security headers | Log identifiers and error classes. Keep provider payloads and credentials out of logs. |
| packages/services | Validated site policy, moderation adapters and retryable notification dispatch | Remote URLs and secrets come from the operator |
| packages/embed | API client, Lit element, translations, static rendering, account panel, framework adapters | Register elements in the browser. The default client and SSR entry are safe on the server. |
| apps/api-worker | Public reads, comment transitions, guest sessions, auth, profile, search, controls, erasure, archive | Apply policy and authorization on the server for every write |
| apps/admin | SvelteKit management screens, account portal and forwarding | Fetch protected routes through the user's session. The portal has no SQL binding. |
| apps/jobs-worker | Outbox polling, lease recovery, cleanup and Worker SMTP | Mail provider selection is independent of event creation |
| apps/assets-worker | Independent asset service boundary and readiness probe | The API checks profile ownership for avatars and current moderation state for comment images |
| apps/private | Native SQL drivers, filesystem and R2/S3 adapters, offline account creation and Node HTTP composition | Only infrastructure adapters depend on the host operating system |
| migrations | Applied D1/SQLite tracks and separate PostgreSQL DDL | Check upgrades from existing installations and fresh provision separately |

## Change paths

A public field change starts in contracts and domain projection. Update API wire output, headless types, embed rendering, SSR and contract tests together. Changes to a moderation state must also update public visibility, page counts, notification eligibility, admin actions and export behavior.

A new provider implements a bounded request, validates the returned shape and defines retry behavior. Add synthetic tests for success, uncertainty, invalid payload and outage. Store deployment secrets outside site policy JSON. Private mode must remain usable without egress.

A new personal-data column requires classification, personal export, erasure, backup semantics and disclosure to the controller. Adding storage to only one deployment profile changes the support contract and needs a migration strategy for the other engines.

## Release acceptance details

The following requirements guide qualification and future releases. Use the implementation review for the behavior available in this revision.

### Provider Registration

Providers are registered during build time, and the site configuration only selects registered names:

```ts
const registry = defineProviders({
  moderation: { rules, akismet, workersAi, openAiCompatible },
  email: { resend, smtp, cloudflareEmail },
  push: { discord, telegram, bark },
});
```

- Each provider has an independent config schema, secret fields, timeout, retry classifier, and health check.
- Secret fields are decrypted by `SecretResolver` and exist only within the scope of the call.
- Custom providers are added via source package/build configuration, not loaded from the database.
- Provider responses are first validated against a schema before entering business decision-making.
- Provider adapters can only call a fixed registry endpoint or a typed request approved by `EgressBroker`; scattered `fetch(config.url)` calls are prohibited.
- Multi-tenant self-service custom endpoints are closed before DNS rebinding/actual connection target validation is passed; DNS pre-resolution alone is not sufficient control.

### Cross-Cutting Capabilities

| Capability | Owner |
| --- | --- |
| request/event/delivery ID | platform/logging module |
| Time and ID | `Clock`, `IdGenerator` ports |
| Configuration | typed config loader + provider schemas |
| Secret | secret resolver/envelope crypto |
| Audit | audit writer, by explicit invocation of use case |
| Authorization/policy obligations | policy enforcement module, not inferred by route/UI |
| Precise Budget | usage reservation ledger; hotspot strict upper limit can use sharded DO by key |
| Egress | typed egress broker + provider registry + response cap |
| Privacy field/deletion | privacy inventory + deletion workflow |
| Security event continuity | security event sink + audit checkpoint verifier |
| Metrics | metrics port, business output low cardinality labels |
| Feature flags | config/flag adapter, not scattered environment variable checks |
| Error | domain error -> RFC 9457 problem response mapping |

### Module Acceptance Rules

- Unit tests for domain do not require Cloudflare runtime to run.
- db adapter uses real local D1 for integration test.
- provider uses official sandbox/test key or recorded contract fixture, does not mock its own adapter.
- API contract test generates requests from OpenAPI and verifies real Worker response.
- Each route/repository/job is added to a cross-origin/role/mass-assignment matrix, and fails if not registered.
- Shared cache test covers Origin, credential presence, viewer/pending, ETag/304, and all version key dimensions.
- provider/URL test covers redirect, DNS rebinding, response bomb, budget, and secret redaction; functions that cannot be proven to remain disabled are not enabled.
- Deletion test recovers from old backup and first replays deletion/suppression, verifying the full path of public/search/asset/export/notification.
- SDK and framework adapters share the same behavior suite.
- Internal deep path import is prohibited; published packages expose API only through `exports`.
