# Technical research and decisions

| Decision | Rationale and consequence |
| --- | --- |
| Share the application across runtimes | The Hono routes and Drizzle model own business behavior. D1 batch, SQLite transactions and PostgreSQL transactions provide the required atomic write unit. Private PostgreSQL has an explicit migration track and a bounded SQL-dialect adapter. |
| Use a first-party portal for authentication | Browsers can partition or block third-party cookies. The user authorizes a site-specific capability through a top-level window. Better Auth owns password verification, sessions and OAuth. Public password signup is independently disabled on the server. [Better Auth email and password](https://better-auth.com/docs/authentication/email-password), [GitHub provider](https://better-auth.com/docs/authentication/github) |
| Use two storage classes | Relational links, rendered comment text and search projections belong in SQL. Original Markdown, sanitized PNG avatars, encrypted archives and the erasure ledger use private objects. A private installation maps the same keys onto a volume or a private R2 bucket through the S3 API. [D1](https://developers.cloudflare.com/d1/), [R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/) |
| Keep classifier selection explicit per site | A self-contained rules path works offline. HTTP and chat-completions providers accept only operator-configured destinations. TypeSafe returns a typed probability directly, so the decision path validates a number and applies locally controlled cutoffs. [System One API](https://docs.typesafe.ai/api/system-one), [Noul primitive](https://docs.typesafe.ai/primitives/noul), [chat filter cookbook](https://docs.typesafe.ai/cookbooks/twitch_chat_filter) |
| Validate challenges at the server | The site key configures the widget and the secret verifies the response. Tokens are short-lived, single-use and cannot be trusted after verification fails. [Turnstile Siteverify](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/) |
| Send structured email directly from Workers | Cloudflare Email Service supports a structured send call on a send_email binding for transactional delivery. The sender must belong to an onboarded domain. The current binding also supports named recipients and message IDs. [Workers API](https://developers.cloudflare.com/email-service/api/send-emails/workers-api/), [binding restrictions](https://developers.cloudflare.com/email-service/configuration/send-bindings/) |
| Use a durable outbox | A committed reply survives a process restart. Polling with a lease works without any external queue in a private deployment. Delivery receipts and provider idempotency bound duplicates. |
| Ship a custom element and headless API | One accessible interactive implementation serves several frameworks. A host can opt into its own markup and CSS. Server helpers emit escaped markup and inert JSON before client registration. |
| Use portable search first | Parameterized, escaped search works across all stores and languages. A leading wildcard can require a scan. Benchmark against representative sites before introducing FTS5 and PostgreSQL-specific indexes. |
| Treat erasure as a recovery requirement | Restoring SQL and objects can reintroduce personal data. Archive integrity, a current suppression ledger and a verified isolated restore form one operational workflow. [GDPR](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng) |

## Research questions for release

Measure bootstrap and mutation tail latency on hot pages, D1 service limits during archive operations, PostgreSQL contention under concurrent votes, model accuracy on held-out multilingual data, SMTP delivery in the intended network, and popup behavior in Safari, Firefox and Chromium. Retain raw measurements and environment details. A provider example establishes the interface and prerequisites; production observations establish reliability.

## Release acceptance details

The following requirements guide qualification and future releases. Use the implementation review for the behavior available in this revision.

### M0 Technology Spike

| ID | Problem | Success Criteria | Failure Rollback |
| --- | --- | --- | --- |
| SP-01 | Better Auth + D1 + Hono + password no-signup | login/reset/session/revoke can run; sign-up is rejected; schema migration is controllable | independent auth Worker or shrink Better Auth plugin usage |
| SP-02 | First owner bootstrap | Use Better Auth to support hash/API creation and can be executed only once | Operations CLI + temporary protected endpoint, still not directly write hash |
| SP-03 | Cross-origin social popup | Two host origins complete PKCE/code exchange in Safari/Chrome/Firefox, no third-party cookie | Each time explicit popup + short access, no persistent session provided |
| SP-04 | D1 Sessions + Drizzle | bookmark write after read, replica path, typed adapter passes | Key session query uses native typed D1 API |
| SP-05 | Drizzle batch + outbox | comment/revision/counter/outbox/idempotency atomic, fault injection can be recovered | Repository uses D1 prepared batch |
| SP-06 | R2 streaming upload | 10 MiB streaming upload, memory bounded, magic byte/cancel/orphan can be handled | Chunking/lower upper limit or S3 presigned URL |
| SP-07 | Lit DSD SSR/hydration | 4 examples no duplicate fetch/hydration warning, bundle meets standard | static fallback + client replace or vanilla renderer |
| SP-08 | SMTP Worker | 465/587 TLS/AUTH/send/timeout passes in two test providers | Mark SMTP provider as beta, recommend Resend/CF Email |
| SP-09 | Cloudflare Email binding | account/domain/generated type, sender/destination restriction, full error mapping, single recipient, accepted/outcome event, duplicate/unordered, account suppression, preview closed and PII redaction passes | capability disabled, retain other providers |
| SP-10 | LLM structured moderation | Workers AI + one OpenAI-compatible provider schema/timeout/cost measurable | First release custom HTTP/rules, LLM delayed |
| SP-11 | Artalk import | Retain thread/time/author/status real sample dry-run/import | First support standard JSONL, Artalk importer enters 1.0 later |
| SP-12 | Better Auth TOTP/session hardening | Enforce MFA, 5-minute fresh, cookie cache revocation, backup code protection, full owner lock recovery passes | Shrink admin functions and use independent step-up/session verification layer; cannot downgrade to no MFA |
| SP-13 | Public/private Cache API contract | Two Origin/actor/site hot cache no viewer/pending/ACAO confusion; credential no-store; soft/hard expiry tested | Network no-store + Worker hard TTL body cache; disable SWR/outer cache |
| SP-14 | SSRF/DNS rebinding egress | IP/IPv6/redirect/multiple A/AAAA/rebinding test can constrain actual target and response | Only fixed provider host; disable custom URL/remote media |
| SP-15 | Worker image quarantine | Raster decoder/pixel/frame/EXIF/transform in CPU memory budget passes, active format rejection | Lower upper limit/format or isolate image service; do not expose original image |
| SP-16 | Usage/fan-out budget | Multiple POP bypass edge limit still cannot exceed AI/outbound/R2 hard cap; reservation can be recovered | Site budget D1 + provider/deployment by key DO; shrink fan-out |

| SP-17 | Deletion/restore/audit integrity | After recovery from backup prior to deletion, suppress and do not retransmit; audit tampering is detected by digest verifier | Limit data/backup window before pilot, fix the process, then release |

Each spike output: minimum code, testing, measurement data, conclusion, dependency versions and ADR updates; not just demo screenshots.

### Risk Dependencies Observations

- Better Auth with D1/Drizzle schema/API changes.
- Rapid iteration of Cloudflare Email Service and account availability.
- D1 read replication/Session compatibility with ORM adapter.
- Stability of Lit SSR related packages and React custom element hydration.
- Whether SMTP library truly uses `cloudflare:sockets` rather than Node net/tls fake compatibility.
- Differences in LLM provider structured output, data retention, and region.
- Version changes of Better Auth TOTP, backup code, cookie cache, and passkey plugin combinations.
- Cache Rule/Cache API with Worker route order and cross-POP behavior.
- SSRF boundary for custom endpoint when Worker fetch cannot pin pre-resolved DNS.
- Safety of image decoder/transform within Worker CPU/memory limits.
- Hosted tenant outbound reputation, abuse complaints, and varying regional privacy/subprocessor requirements.
- SDK multi-framework peer dependency/version matrix.
