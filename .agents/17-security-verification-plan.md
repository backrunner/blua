# Security Verification Plan and Release Gate

This document specifies target controls for release qualification. The current implementation and verification record is in [Implementation review](18-implementation-status.md).

## 1. Assurance Objectives

- Use OWASP ASVS 5.0 Level 2 as the baseline for Web/API. administrative identity, tenant isolation, token/signing key, restricted safety evidence, backup and recovery adopt verification strength closer to Level 3.
- Use OWASP API Security Top 10 2023 to validate BOLA, BFLA, resource consumption, business flow abuse, SSRF and inventory/config risks.
- Management of passwords, MFA, session, recovery and reauthentication references NIST SP 800-63B-4. OAuth 2.0 authorization process references RFC 9700.
- Each critical/high threat must correspond to automated testing, configuration evidence, manual review or exercise. only documentation/code exists is not considered as verified control.
- Security verification covers runtime, Cloudflare configuration, asynchronous tasks, supply chain and operational recovery, and WAF/Turnstile is not considered as an alternative to application authorization.

## 2. Evidence model

Each release of evidence uses a fixed record:

```
control/test ID
threat IDs and requirement IDs
commit + artifact checksum + deployment version
environment and config fingerprint with secrets redacted
test dataset/corpus version
command or workflow run URL
expected result and observed result
owner/reviewer/time
failure or exception ID and expiry
```

Rules:

- Automatic test failures cannot be replaced with repeated runs to accidentally  pass as a fix. flaky security tests are considered gate failures.
- Screenshots, verbal confirmation, and "WAF is on" cannot individually prove authorization, cache isolation, or data deletion.
- Production-like tests use synthetic accounts/content/recipient and sink provider, and do not replicate production PII.
- Staging tests involving real email/OAuth/Turnstile/Cloudflare binding use independent keys, domains, and allowlisted recipients.
- The evidence itself does not contain secrets, tokens, comment payloads, complete email/IP, or restricted safety content.

## 3. Verification layers

| Layer | Purpose | Execution Frequency |
| --- | --- | --- |
| Type/lint/boundary | Prevent `any` escape, floating Promise, browser/server secret import, reverse dependencies | Per PR |
| Unit/property | policy, scope, token, parser, cursor, state machine and idempotency invariants | Per PR |
| Repository integration | Tenant constraints, batch, migration and object workflows in real local D1/R2/Queue | Per PR |
| API/contract | OpenAPI positive/negative examples, auth/CORS/cache/header/body/DTO allowlist | Per PR |
| Browser/E2E | Multiple origin, popup, SSR/hydration, DOM XSS, admin session/MFA | PR subset. nightly full matrix |
| Provider/egress | timeout, schema, SSRF, idempotency, privacy and budget | nightly/staging |
| Fault/load | Queue replay, provider outage, hotspots/cost, restore, kill switch | nightly smoke. milestone full |
| Static/supply chain | secret/SAST/dependency/license/SBOM/provenance/artifact | Per PR/per release |
| Manual AppSec/pentest | Business logic, protocol composition, configuration and automatic tool blind spots | MVP/RC with high risk changes |
| Operations exercise | Key rotation, incident, admin lockout, backup/deletion restore | Staging per milestone. quarterly production process exercise |

## 4. Required test matrix

### 4.1 Tenancy, authorization and mass assignment

| ID | Test | Expected evidence | Threats |
| --- | --- | --- | --- |
| SEC-TEN-001 | Construct site A/B with the same ID and random ID for page/comment/revision/vote/asset/report/appeal/notification/provider/audit/job. test cross-site access for each GET/mutation/job | 404/403 with indistinguishable sensitive details. A/B data remains unchanged. repository query evidence contains site scope | TM-001 |
| SEC-TEN-002 | Generate BFLA matrix for all admin operations of Owner/Admin/Moderator/Analyst/Commenter/Guest/Service | Server use case deny is unrelated to UI. final owner, owner role, secret/export/delete permissions are correct | TM-001, TM-003, TM-011 |
| SEC-TEN-003 | Inject `siteId`, `actorId`, `status`, `role`, `riskScore`, `shardId`, `objectKey`, `isOwner` etc. fields into create/update/bulk JSON | Strict schema rejects unknown fields or DTO allowlist is ignored and tested to confirm no state change | TM-001 |
| SEC-TEN-004 | Negative testing of joins/site token for FTS, page merge, import ID map, notification recipient, asset relation and audit filter | Results are re-validated after join for `site_id`. no cross-site count/timing oracle | TM-001 |
| SEC-TEN-005 | Service Binding/internal assertion forge header, host, route from public network. SSR service token scope privilege escalation | Only runtime binding/signed server credential is available. public header is invalid | TM-001, TM-012 |
| SEC-TEN-006 | Concurrently modify membership/config/comment, using old entity version and old membership session | 409 or authz deny. no silent last-write-wins/write after revocation | TM-001, TM-003 |

In addition to endpoint-specific table tests, use fast-check or equivalent to generate arbitrary site/resource/actor/operation combinations. Every newly added route, repository method, job type or resource table must be registered in the matrix. unregistered routes block merging.

### 4.2 Public/private cache and CORS

| ID | Test | Expected evidence | Threats |
| --- | --- | --- | --- |
| SEC-CACHE-001 | Public bootstrap without credential, two allowed Origins sequentially request the same page | Body is reusable but each ACAO precisely matches the current Origin. cache object does not store ACAO/Vary request state copies | TM-002 |
| SEC-CACHE-002 | Sequentially request with Authorization, Cookie, guest token, consistency token, If-None-Match | All go through private path, `Cache-Control: private, no-store`. do not read/write shared body cache | TM-002 |
| SEC-CACHE-003 | Author requests with pending/capability/viewer, then anonymous/other actor/other site/origin requests | Public bootstrap never contains viewer/pending. private overlay is not reusable by 304/shared cache | TM-002 |
| SEC-CACHE-004 | Changes to site/page/sort/cursor/API major/renderer/configVersion/contentVersion | Each dimension change cannot hit old body. no key string collision/unnormed query bypass | TM-002 |
| SEC-CACHE-005 | Disable Origin, then request from already hot cache/precheck again. no Origin server read and forged browser mutation | Worker first does current Origin policy. automatic CDN cache does not bypass Worker. mutation still requires token/auth | TM-002 |
| SEC-CACHE-006 | Cache API soft-expiry/manual SWR concurrency, cross-POP requests and purge failure | Not declared native SWR. stale body still satisfies public-only invariant. correctness does not depend on global purge | TM-002 |
| SEC-CACHE-007 | `ETag`/304 across actor/origin/content status changes | ETag only represents public representation. private overlay does not return public ETag | TM-002 |

Must be executed on real staging custom domain/CDN route, not just local Worker. check Cloudflare configuration does not automatically cache API responses before the Worker.

### 4.3 Better Auth, Administrator MFA With session

| ID | Test | Expected evidence | Threats |
| --- | --- | --- | --- |
| SEC-AUTH-001 | Call Better Auth password sign-up endpoint, variant content type and UI route | `disableSignUp` rejects in real handler. no public registration/proxy bypass | TM-003 |
| SEC-AUTH-002 | Non-existence/Existence of email for login/reset/invite, compare status/body/timing/rate | External results cannot be used for reliable enumeration. email is only sent to real targets. same rate policy | TM-003 |
| SEC-AUTH-003 | Privileged user first/already account no TOTP login admin | Must enrollment/second factor after password. incomplete cannot access app/API | TM-003 |
| SEC-AUTH-004 | Session age exceeds sensitive operation freshness (target no more than 5 minutes) | Role/owner/origin/key/provider/MFA reset/export/delete/bulk sensitive action requires re-verification password+TOTP | TM-003 |
| SEC-AUTH-005 | Password reset, role revoke, account disable, session revoke immediately replay old Cookie | Sensitive operation bypass/disable cookie cache and directly verify server session. old session fails immediately | TM-003 |
| SEC-AUTH-006 | Backup code reuse, database read, logs/export, rotation | Each code once. only stored as per-code hash or compliant envelope ciphertext. plaintext enters Better Auth default fields/logs | TM-003, TM-012 |
| SEC-AUTH-007 | TOTP reset/recovery, last owner, all owner lockout, break-glass | Identity re-verification, dual approval, short-term credential, full audit. no direct password hash writing | TM-003, TM-016 |
| SEC-AUTH-008 | CSRF/Origin: cross-site form/fetch, `null` Origin, forwarded host/proto spoof | Better Auth CSRF/Origin not closed. static canonical `baseURL`. not enabled `trustedProxyHeaders`. only trust Cloudflare-provided client IP header | TM-003 |
| SEC-AUTH-009 | Better Auth rate storage across multiple isolate/restart | Use database/custom storage, not dependent on Worker memory. coarse WAF/RL exists alongside application login budget | TM-003, TM-008 |

Administrator 1.0 without enabling will bypass TOTP gate passkey direct login. Passkey as P2 spike, can only be released if Better Auth current version can prove password/passkey still executes unified privileged step-up, recovery and revocation semantics.

### 4.4 OAuth popup, embed token With JWT

| ID | Test | Expected evidence | Threats |
| --- | --- | --- | --- |
| SEC-OAUTH-001 | Missing/incorrect/reused/parallel tab confusion of state/nonce/PKCE | Transaction bound with tab/site/origin/provider. atomic single consumption | TM-004 |
| SEC-OAUTH-002 | redirect URI case, encoding, query, subdomain, open redirect variants | compare with exact pre-registered URI. do not use prefix/wildcard | TM-004 |
| SEC-OAUTH-003 | provider issuer/mix-up, same code sent to error provider callback | transaction record issuer/provider. callback exact issuer/code endpoint validation | TM-004 |
| SEC-OAUTH-004 | postMessage('*') | error event origin/source window/state, opener is replaced | popup target exact origin. SDK simultaneously validates origin, source, state. all errors are rejected | TM-004 |
| SEC-OAUTH-005 | exchange code expired/reused/site/origin/verifier mismatch | atomic consumption; 60-second short expiry. no detailed oracle | TM-004 |
| SEC-TOKEN-001 | JWT alg=none, HS/RS confusion, non-allowlisted alg, extra header | verifier uses configured single/explicit allowlisted algorithm. does not comply with attacker choice. all fail closed | TM-004, TM-012 |
| SEC-TOKEN-002 | missing or incorrect aud/iss/sub/site/origin/scope/iat/nbf/exp, clock skew boundary | all claims strictly validated. scope/site/origin compared with request reloaded | TM-004 |
| SEC-TOKEN-003 | unknown/repeated kid, current/previous key rotation, old key expired | unknown kid does not remotely fetch any key. controlled key set. rotation overlap causes old token to fail | TM-004, TM-012 |
| SEC-TOKEN-004 | access/session refresh replay, concurrent refresh, replay after logout | family rotation atomic. old refresh reuse revokes family and generates security event | TM-004 |
| SEC-TOKEN-005 | token appears in URL, referrer, DOM, SSR, analytics, error/log | secret scan/e2e record has no token. only use Authorization/header or controlled storage | TM-004, TM-012 |

Signature algorithm, key source and rotation window are frozen in ADR. prioritize asymmetric algorithms supported by Worker Web Crypto and compatibility tested. Any validator library upgrade re-runs complete negative corpus.

### 4.5 Stored XSS, CSP, Trusted Types and parser limits

| ID | Test | Expected evidence | Threats |
| --- | --- | --- | --- |
| SEC-XSS-001 | OWASP/custom Markdown corpus: raw HTML, event attribute, URL scheme, entity/double encoding, mXSS, DOM clobbering | server safe HTML has no executable nodes. embed/admin/notification all context safe | TM-005 |
| SEC-XSS-002 | sanitizer/renderer server-client version difference, SSR hydration, historical revision/imported HTML | client does not trust old HTML. renderer version gating/re-render. no hydration DOM mutation XSS | TM-005 |
| SEC-XSS-003 | KaTeX macro, \html*, trust command, deep/length/CPU bomb | trust=false, strict, macro/depth/time cap. fail as plain text and Worker CPU bounded | TM-005, TM-008 |
| SEC-XSS-004 | display name, URL, alt, mention, FTS snippet, audit reason, provider error enter HTML/attribute/JSON/script | each sink uses correct encoder. no raw HTML. SSR JSON safe serialize | TM-005 |
| SEC-XSS-005 | Management CSP/Trusted Types violation corpus | production CSP without `unsafe-eval`, script nonce/hash; `object-src 'none'`, `base-uri 'none'`, strict `frame-ancestors`. supports environment requires Trusted Types | TM-005 |
| SEC-XSS-006 | auth popup with asset origin CSP/header | popup `frame-ancestors 'none'`/no-store. asset `nosniff`, restricted CSP/disposition. SVG/HTML not inline | TM-005, TM-006 |
| SEC-XSS-007 | external image/avatar/link tracking | default does not generate browser third-party media request. proxy/fallback complies with referrer/size/type policy | TM-005, TM-007, TM-015 |

Embed cannot set CSP for the host. publish integration CSP guide and ensure SDK does not require `unsafe-eval` or general `unsafe-inline`. Management end and auth popup are Blua controllable origins, CSP/Trusted Types violations in staging are treated as gateways.

### 4.6 Upload, object and import

| ID | Test | Expected evidence | Threats |
| --- | --- | --- | --- |
| SEC-UP-001 | MIME/extension/magic inconsistency, polyglot, SVG/HTML/XML/PDF/zip, truncated image | allowlist decoder determines type. active/container format rejection and quarantine not public | TM-006 |
| SEC-UP-002 | Content-Length overflow, chunked overflow, pixel bomb, overflow frame, compression ratio and transform timeout | stream byte cap + pixel/frame/CPU cap. reservation settle. memory bounded | TM-006, TM-008 |
| SEC-UP-003 | EXIF/XMP/IPTC/GPS/embedded thumbnail | public derivative metadata cleared. original not public. fixture scan passes | TM-006, TM-015 |
| SEC-UP-004 | upload/asset token cross site/actor, expired, duplicated, object key/path traversal | server-generated key. token single use and scope-bound. no object-existence oracle | TM-001, TM-006 |
| SEC-UP-005 | Range/HEAD/ETag/Content-Type/Disposition/cache for public/private/quarantine object | status/permission correct. private export no-store. immutable key not overwritten | TM-002, TM-006 |
| SEC-IMP-001 | JSONL line/depth/field overflow, zip/archive bomb (if supported), duplicated old ID, malicious HTML/URL | streaming cap, strict schema, dry-run, ID scope. content routed through current renderer/sanitizer | TM-001, TM-005, TM-006, TM-008 |
| SEC-IMP-002 | import/backfill/restore generates notification/outbox | default suppress historical notifications. duplicate job does not amplify | TM-008, TM-009, TM-016 |

Image decoding/reencoding implementation must have fuzz corpus and actual Worker CPU/memory data. If runtime cannot safely and bounded decode, reduce allowed format/size or use isolated and quota-controlled image processing service. cannot just read header and mark original image as safe.

### 4.7 SSRF, egress and provider

| ID | Test | Expected evidence | Threats |
| --- | --- | --- | --- |
| SEC-SSRF-001 | IPv4/IPv6 literal, decimal/octal/mixed, localhost, link-local, private, multicast, unspecified, credential URL | parser/egress policy rejects all non-allowed representations | TM-007 |
| SEC-SSRF-002 | 30x per hop private network/non HTTPS/different host/over hop count/very large/slow response | Re-validate on each hop. timeout/response cap. no internal body returned | TM-007, TM-008 |
| SEC-SSRF-003 | Controlled DNS rebinding: saved/pre-checked on public, connected on private/multiple A/AAAA | Egress broker can bind/validate actual destination. if platform cannot guarantee, this custom URL feature is not released | TM-007 |
| SEC-SSRF-004 | Inventory of Bark/custom moderation/webhook/avatar/media/notification icon/action URL | All fetches go through the same typed egress policy. no scattered bare `fetch(userUrl)` | TM-007 |
| SEC-SSRF-005 | Provider returns malicious JSON/HTML/header, compression bomb, 429/5xx/timeout/unknown | Schema/size/timeout/error classification. secret/raw body not logged/UI | TM-005, TM-007, TM-012 |

Fixed official provider host priority. Multi-tenant custom endpoint, remote media proxy and self-hosted Bark must be feature-gated/off before there is a verifiable solution for DNS rebinding spike, not announced as "DNS resolved and private network blocked".

### 4.8 Abuse, cost, Queue and Notification

| ID | Test | Expected evidence | Threats |
| --- | --- | --- | --- |
| SEC-ABUSE-001 | Concurrent multiple POP/proxy/IPv6/guest/site, bypassing edge Rate Limit | Application usage/fan-out budget still limits expensive phase. not relying on POP-local count as hard cap | TM-008 |
| SEC-ABUSE-002 | Unicode confusable/zero width/bidi/mixed script/percent URL variants in the same comment | Risk views identify differences and public source is not incorrectly rewritten. multilingual misidentification samples pass | TM-010 |
| SEC-ABUSE-003 | Prompt injection, schema poison, over token, model 429/timeout, budget exhausted | Model has no tool. strict output. rules + pending degradation. no infinite retry | TM-008, TM-010 |
| SEC-ABUSE-004 | Comment contains maximum mention/link/asset, administrator multiple channels, repeated status event | Recipient deduplication and hard cap. derived delivery/Queue amplification does not exceed design limits | TM-008, TM-009 |
| SEC-ABUSE-005 | Queue same event 10x, consumer crash at each state, DLQ replay, provider unknown. Cloudflare Email lifecycle repeat/chaos/deferred/bounce/complaint | One aggregate/state transition/delivery. accepted does not impersonate delivered. deferred does not generate new. unknown results do not immediately fallback. bounce/complaint suppression prevents fallback | TM-008, TM-009 |
| SEC-ABUSE-006 | New site not verified/probation, trying real provider, custom egress, scale jump. triggers account-level quota/suppression | Domain verification/trust state/hard quota. site/provider/global kill switch effective. isolate by real shared blast radius and identity email boundary independently | TM-009 |
| SEC-ABUSE-007 | Report brigading, same target repeated, reporter token rotation, malicious reason | Deduplication/weighting/limit, not automatically deleted. security category can prioritize triage | TM-011 |
| SEC-ABUSE-008 | Moderator bulk delete/recover, sensitive view, targeting actor. original reviewer ruling appeal | Fresh MFA/dual person gate, sensitive access audit, independent appeal reviewer. abnormal alert | TM-011, TM-014 |
| SEC-ABUSE-009 | Kill switch in comment, upload, AI, outbound, Queue/site level enable/disable/expire | fail mode conforms to documentation. no comment loss/ history notification storm. change audit/security event | TM-008, TM-009 |

The load report must include Worker CPU, D1 rows, R2 ops/bytes, Queue messages/retries, AI units/cost and notification deliveries for accepted comment, not just RPS/latency.

### 4.9 Privacy, audit, backup and incident

| ID | Test | Expected evidence | Threats |
| --- | --- | --- | --- |
| SEC-PRIV-001 | Automatic scanning of public/API/log/cache/Blua Queue/export, placing canary email/token/IP/comment. checking Cloudflare Email lifecycle Queue, GraphQL and preview | Each category only appears in allowed storage. ordinary public/log/Queue has no secret/PII canary. PII in lifecycle only in dedicated short retention Queue and consumed immediately to minimize. production preview is closed | TM-002, TM-012, TM-015 |
| SEC-PRIV-002 | Login and guest access/export/delete, including others' thread/report/reviewer data | Moderate authentication. export complete but exclude third-party/detect secret. job is auditable | TM-015 |
| SEC-PRIV-003 | After deleting actor/comment, query D1/FTS/R2/cache/inbox/delivery/export/provider deletion | Complete across the entire system or explicit exception. tombstone has no identity/body. idempotent | TM-015, TM-016 |
| SEC-PRIV-004 | Restore from backup to new resource after deletion | Maintenance mode first applies deletion/suppression, then opens. no deleted data/notifications resurrect | TM-016 |
| SEC-PRIV-005 | Interruption and repetition of retention/legal hold/DSR job | Cursor resume, scope accurate, no notification. overdue/error alarm | TM-015, TM-016 |
| SEC-AUD-001 | Modify/delete/insert audit row, skip sequence, replace checkpoint | Hash chain/daily signed digest verifier alarm. R2 lock prevents overwrite/delete during retention period | TM-014 |
| SEC-AUD-002 | Business Worker, Moderator, Admin attempt to manage audit lock/key/retention | IAM/role separation. high scope export fresh MFA/dual approval | TM-014 |
| SEC-REC-001 | Current/previous backup key decrypt, full owner TOTP loss, break-glass | Recover within target RTO. dual, short-term, full audit. not directly write auth hash | TM-003, TM-016 |
| SEC-IR-001 | Tabletop/fault injection: cross-tenant cache, signing key, stored XSS, malicious tenant sending message, doxxing | Severity/kill switch/evidence/communication/recovery runbook executed within target time | TM-002, TM-005, TM-009, TM-011, TM-012 |

Bucket Lock evidence can only be expressed as control that prevents object overwrite/delete during retention period, and combined with signature, independent permissions and external digest. testing/documentation shall not refer to it as absolutely unalterable.

### 4.10 Supply chain and release artifacts

| ID | Test | Expected evidence | Threats |
| --- | --- | --- | --- |
| SEC-SC-001 | Clean environment install/build with network observation | Exact package manager/version, `--frozen-lockfile`. no unauthorized install script/network fetch | TM-013 |
| SEC-SC-002 | Dependency/lockfile change | OSV/advisory/license/maintainer/package-name review. auth/runtime/parser major manual approval | TM-013 |
| SEC-SC-003 | secret scan source/history/build/source map/npm tarball/Worker artifact | no secret/.env/fixture token. source map publish strategy is explicit | TM-012, TM-013 |
| SEC-SC-004 | SBOM and provenance verification | Worker/admin/every npm package has CycloneDX/SPDX SBOM, checksum, verifiable build provenance | TM-013 |
| SEC-SC-005 | npm publish/CI compromise simulation | OIDC trusted publishing or short-term credential, MFA/minimum owner, protected environment, no long-term npm token | TM-013 |
| SEC-SC-006 | CDN/script distribution | immutable version URL, SRI, CORS, checksum. latest alias not recommended for production | TM-013 |
| SEC-SC-007 | CI action/container/tooling | GitHub Actions pin commit SHA, image digest, minimum permissions, fork PR no production secrets | TM-012, TM-013 |
| SEC-SC-008 | Artifact promotion/rollback | staging validated same checksum promotion to production. signed/version traceable. malicious SDK has deprecate/notify runbook | TM-013 |

## 5. Cloudflare deployment verification

Each environment is checked with actual `wrangler` schema/types and Cloudflare dashboard/API evidence:

- API/jobs/assets/admin uses independent bindings, routes, secrets, Queue producer/consumer and minimal Service Binding. staging/production resources are completely different.
- API route always goes to Worker, then the Worker makes Origin/cache decision. there are no cache rules that bypass the Worker or public `r2.dev`.
- D1 control/data binding is consistent with generated `Env`. business code cannot select any binding based on request string.
- R2 assets/private/audit-backup buckets are separated. private/export/quarantine are not publicly cached. audit digest bucket lock and permissions are validated by environment.
- Queue max retries, DLQ, consumer concurrency/batch, message size and poison handling have fault injection evidence.
- Rate Limit binding is only for coarse burst control. application hard budget/one-time token is still guaranteed by persistent state.
- Turnstile test/prod widget, secret, hostname/action are isolated. Siteverify is executed from the Worker side.
- Cloudflare Email production `allowed_sender_addresses`, staging/remote `allowed_destination_addresses`, generated binding type, independent account/suppression boundary, single recipient and all error mapping have deployment evidence. production preview is closed, lifecycle Queue repeat/unordered/redaction/DLQ are passed.
- Workers Logs/observability sampling is after redaction. high sampling does not allow secret/PII to enter the platform.
- Compatibility with date, flags, CPU/memory/body limits, D1/R2/Queue current official limits are re-verified at release time, not copied outdated numbers.
- Cloudflare account requires phishing-resistant MFA, minimal member roles, API token scope, change/login alerts and offboarding. break-glass is managed by an independent process.

## 6. Security headers and browser policy baseline

### Admin/auth first-party pages

- `Content-Security-Policy`: Default deny, scripts only self + request nonce/hash; `object-src 'none'`, `base-uri 'none'`, `form-action 'self'`, precise `frame-src` (required for Turnstile/OAuth), `frame-ancestors 'none'`.
- Support browsers enabling `require-trusted-types-for 'script'` and a single minimal `trusted-types blua` policy. first report only convergence, then enforce.
- `Referrer-Policy: no-referrer` (for auth/admin sensitive pages), `X-Content-Type-Options: nosniff`, reasonable Permissions Policy.
- All auth/management/private responses `Cache-Control: private, no-store`. responses containing session shall not enter public cache.
- HSTS is only enabled by operations ADR after confirming the entire registrable domain/subdomain, certificate, rollback and long-term impact, not as a default blind opening in application code.

### Embed/assets

- Embed does not rely on `unsafe-eval`, document provides minimal `connect-src`, Turnstile frame/script and asset/image sources.
- External links use `noopener noreferrer` and UGC policy. default not sending referrer to third parties.
- Only verified/encoded safe raster can be inlined. other objects attachment + `nosniff` + sandboxed/deny CSP.

Header baseline is validated by integration test snapshot and active negative browser testing, not just comparing string existence.

## 7. Fuzzing and Corpus Management

- Corpus is versioned but does not contain real user/illegal content. high-sensitivity samples use synthetic structure/hash/provider official test sets.
- Fuzz targets: URL/origin parser, cursor/JWT header/claims, Markdown/KaTeX, notification encoders, image metadata parser, JSONL importer, provider response schema, Unicode normalization.
- For each production security defect, add minimal regression samples. samples record threat/control ID to avoid later "clean up useless fixture" deletion.
- Parser fuzz sets CPU/memory/input limits and runs sanitizer. crash, hang, budget overage, and non-determinism are all considered failures.
- Renderer/sanitizer upgrades run all previous corpus, DOM snapshot, and historical fixture shadow rerender.

## 8. Manual review and pentest scope

Before MVP, an internal security review is performed by non-author personnel. Before RC, a pentest is conducted by independent personnel/external teams. The scope includes at least:

- All public/admin/auth/upload/report/appeal/import/export/provider-test endpoints and OpenAPI inventory.
- More than two tenants, all roles, guest/embed/service/internal credentials.
- Real CDN/cache/custom domains, OAuth providers, Turnstile, D1/R2/Queues and at least one real sandbox notification provider.
- SDK on attacker-controlled host pages, SSR, React/Vue/Svelte adapter and admin DOM.
- Queue/job/scheduled/DLQ, backup/restore/deletion ledger and kill switches.
- npm package/Worker artifact, CI privilege and provider secret lifecycle.

Test rules explicitly prohibit sending notifications to real users, touching production restricted content, unbounded DoS or unauthorized third-party scanning. Critical/high issues must immediately report through the security channel, stop testing affected paths and enter the incident process.

## 9. Release gates

### Pull requests

Pass type, lint, boundary, unit, repository, API and affected browser checks. Review changes to locks, migrations, permissions, event schemas, personal-data inventories and provider configuration. Resolve blocking secret, dependency and static analysis findings. Record tenant, cache, authorization, privacy, budget and logging tests for new operations.

### Foundation

Exercise password registration rejection, persistent auth limits, fixed public origins, CSRF and fresh-session requirements. Verify public/private cache behavior through staging. Record explicit decisions on popup handoff, token rotation, quarantine and egress controls. Assign owners to dependency provenance, environment isolation and secrets.

### Pilot

Run the priority tenant, cache, auth, rendering, upload, abuse and privacy cases. Demonstrate privileged MFA and recovery, complaint handling, outbound quotas and independent kill switches. Restore into fresh resources, replay erasure restrictions, and verify that historical messages are not delivered again. Track material residual risks with an owner, expiry and affected audience.

### Release candidate and general availability

Exercise the supported browsers, frameworks, SQL backends and deployment profiles with production-shaped data. Review all sixteen threat families against measured evidence. Verify artifact provenance, account recovery, data-subject requests, audit integrity, incident communication and rollback. Observe the release candidate for at least two full weeks, review unexplained events and confirm on-call ownership before public release.

## 10. Finding severity and exception

| Finding | Release policy |
| --- | --- |
| Critical | Block all affected deployments/releases immediately. activate kill switch/incident if necessary. no exceptions are acceptable |
| High | Block MVP/RC/GA. only continue unrelated development if technically disabled to avoid affected features |
| Medium | Can be writtenily accepted by Security + owner, must have compensating controls, impact scope, owner, and maximum one milestone expiry |
| Low | Enter regular backlog, still requires owner/version. repeated low-level issues can be adjusted upward due to systematic patterns |

Exception must include finding/threat/control, business rationale, affected data/tenant, compensating controls, verification method, expiry, and automatic disable/rollback. Expiry defaults to fail closed. cannot be permanently avoided by repeatedly changing the date.

## 11. Traceability and Continuous Review

Maintaining machine-readable mapping:

```text
TM threat -> FR/NFR -> architecture invariant -> code owner/path
          -> automated test IDs -> deployment evidence -> runbook
```

- Review the threat model every quarter and for major changes to auth/cache/provider/data models.
- Major upgrades to Better Auth, Cloudflare runtime/storage, renderer/sanitizer, OAuth/JWT, or LLM trigger targeted regression and ADR.
- Monthly check official documentation, quotas/types/security announcements from Cloudflare/Better Auth/provider. update documentation and tests when platform semantic changes are discovered.
- Each incident, pentest high finding, and cross-tenant near miss must include regression, update the runbook, and complete closure verification.
- The security dashboard displays test/evidence freshness, MFA coverage, backup restore age, open exception, retention backlog, and critical provider/config drift, rather than just the number of scanned vulnerabilities.

## 12. Official baselines

Recheck the current version during implementation and release:

- OWASP ASVS 5.0.0: <https://owasp.org/www-project-application-security-verification-standard/>
- OWASP API Security Top 10 2023: <https://owasp.org/API-Security/>
- OAuth 2.0 Security Best Current Practice, RFC 9700: <https://www.rfc-editor.org/rfc/rfc9700>
- NIST SP 800-63B-4: <https://pages.nist.gov/800-63-4/sp800-63b.html>
- Cloudflare Worker Rate Limiting binding: <https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/>
- Cloudflare Turnstile Siteverify: <https://developers.cloudflare.com/turnstile/get-started/server-side-validation/>
- Cloudflare Cache API: <https://developers.cloudflare.com/workers/runtime-apis/cache/>
- Cloudflare R2 Bucket Locks: <https://developers.cloudflare.com/r2/buckets/bucket-locks/>
- Better Auth security: <https://www.better-auth.com/docs/reference/security>
- Better Auth session management: <https://www.better-auth.com/docs/concepts/session-management>
- Better Auth rate limiting: <https://www.better-auth.com/docs/concepts/rate-limit>
- Better Auth two-factor: <https://www.better-auth.com/docs/plugins/2fa>
