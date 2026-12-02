# Blua Security Threat Model

This document specifies target controls for release qualification. The current implementation and verification record is in [Implementation review](18-implementation-status.md).

## Executive summary

Blua is a multi-tenant comment and notification platform for the public internet, with the highest risk concentrated in cross-tenant authorization and caching partitioning, administrator identity takeover, cross-site OAuth/token bridge, stored XSS, SSRF from outbound providers, and denial-of-wallet caused by reviews, uploads, AI review, and notification fan-out. Malicious tenants may also use the hosted service as spam or phishing infrastructure. The threat register describes the intended release controls. Verify each against the code, deployment and operator evidence for the target installation. The MVP release must be preceded by evidence from [17-security-verification-plan.md](./17-security-verification-plan.md) as a gate.

## Scope and assumptions

**Scope**

- Runtime: planned `blua-api`, `blua-jobs`, `blua-assets`, SvelteKit admin, SDK/SSR helpers, D1, R2, Queues, Cache API and external provider.
- Identity: Better Auth session, commenter OAuth popup, guest capability, service credential, TOTP MFA and recovery process.
- Content: comment Markdown/HTML, KaTeX, links, avatars, image upload, import/export, search, notification templates and AI/third-party review input.
- Operations: multi-tenant hosting, self-hosting, logging, auditing, backup and recovery, CI, npm publishing and supply chain.
- The HTTP handlers, storage adapters, migrations, browser SDK and delivery worker are review surfaces for both deployment profiles.

**Explicit Assumptions**

- Consider both official public multi-tenant hosting and self-hosting. tenant administrators themselves may be malicious in the hosting mode.
- Comments are by default public, but viewer identity, author visibility of pending, management data, notification targets, provider trace, export and security events are private data.
- Internet users can read and create guest sessions anonymously, submit comments, upload candidate images and trigger limited external processing.
- Cloudflare account, Worker runtime and platform isolation are considered trusted computing base, but errors in binding, route, cache or IAM configuration are still within scope.
- Initial scale adopts the 100 sites/10 million comments stress test model in the existing plan. risk ranking is still calculated as expandable public services rather than small personal instances.
- There is no evidence currently indicating that the system is targeting minors, medical, financial or other special categories of data. if true, privacy, human review and incident response requirements need to be increased.

**Out of Scope**

- Cloudflare's own infrastructure vulnerabilities, browser engine 0-day, internal compromise of OAuth/email providers.
- Tenant uploading any server-side code, native client, payment and billing, because these capabilities are not within the 1.0 scope.
- Automatic legal judgment on the legality of content. the system only provides classification, preservation, restriction and escalation mechanisms.

**Open Questions That May Change Risk Ranking**

- Is the operation of official hosting services confirmed. if only self-hosting is provided, the risks of malicious tenants, platform-level messaging credibility and cross-customer event notifications will decrease.
- Are minors or high-sensitive communities such as medical, financial, political accepted. if so, the priority of TM-011 and TM-015 is upgraded to critical, and special legal/Trust & Safety reviews are needed.
- The data residency region of the first production resources, the controller/processor roles and the available Cloudflare account security capabilities have not been frozen.

## System model

### Primary components

| Component | Security Responsibilities | Evidence anchor |
| --- | --- | --- |
| Embed SDK and framework adaptation | Public read, guest/embed token, local draft, cross-site popup, controlled HTML injection | [07-sdk-and-admin.md](./07-sdk-and-admin.md) |
| `blua-api` Worker | Origin/CORS, authentication, authorization, schema, risk gate, D1 write and outbox | [03-system-architecture.md](./03-system-architecture.md), [06-api-and-events.md](./06-api-and-events.md) |
| SvelteKit Admin | Same-origin session, RBAC workflow, audit, configuration, import/export and audit query | [07-sdk-and-admin.md](./07-sdk-and-admin.md) |
| `blua-assets` Worker | Upload reservation, quarantine, validation, R2 object read and secure response headers | [04-module-design.md](./04-module-design.md), [10-cloudflare-operations.md](./10-cloudflare-operations.md) |
| Control D1 | Better Auth, member relationship, site routing, provider configuration and control plane audit | [05-domain-and-data.md](./05-domain-and-data.md) |
| Data D1 shards | Page, comment, audit, notification, outbox, usage and site audit | [05-domain-and-data.md](./05-domain-and-data.md) |
| R2 | Attachments, quarantine, import/export, backup and audit summary | [05-domain-and-data.md](./05-domain-and-data.md) |
| Queues and `blua-jobs` | At least once event, asynchronous audit, notification, cleanup, retention and repair tasks | [09-notifications.md](./09-notifications.md), [10-cloudflare-operations.md](./10-cloudflare-operations.md) |
| Egress/providers | Turnstile, OAuth, AI/audit, email, Discord, Telegram, Bark | [08-auth-security-moderation.md](./08-auth-security-moderation.md), [09-notifications.md](./09-notifications.md) |
| CI/npm release | Dependencies, migration, Worker/SDK build, provenance and deployment artifacts | [12-project-plan.md](./12-project-plan.md) |

### Data flows and trust boundaries

- **Internet/Host page -> SDK -> API**: Cross HTTPS pass page key, Origin, public query, comment, guest/bearer token and Turnstile token. Plan guarantees exact Origin match, runtime schema, body cap, tenant parsing and hierarchical rate limiting. CORS is not authorization.
- **Public read -> Worker internal public body cache**: Only allows no Cookie, no Authorization, no guest token, no consistency token published projection. Worker must first validate Origin, then query cache. cache objects do not save ACAO etc. request-related headers, and response headers are regenerated upon response.
- **SDK -> first-party auth popup -> OAuth provider -> API**: Pass state, nonce, PKCE, OAuth code and one-time exchange code. Plan guarantees exact redirect URI/issuer, precise `postMessage` bidirectional origin, code atomic consumption and short-term site/origin-scoped token.
- **Admin browser -> SvelteKit -> Service Binding -> API**: Pass HttpOnly session, management commands and PII. Plan guarantees same-origin Cookie, Better Auth CSRF/Origin check, enforced TOTP, fresh session, and RBAC/BFLA validation for each use case.
- **API -> Control D1/Data D1**: Pass identity, tenant routing, comment and policy state. Plan guarantees scope-first repository, composite site condition, parameter binding, D1 batch and minimal privilege binding. Control/Data do not assume cross-database atomic transaction.

- **Browser -> Assets Worker -> R2 quarantine/public objects**: Pass untrusted bytes, media metadata and asset token. Plan to guarantee streaming byte/pixel cap, magic-byte decoding, active format rejection, EXIF clearance, quarantine/finalize state machine and independent asset origin.
- **D1 outbox -> Queue -> Jobs Worker**: Pass event/delivery ID with location information. Queue at least once. plan to guarantee schema version, idempotency key, lease, limited retries, DLQ and reload from authorized current state.
- **Jobs/API -> External provider**: Pass minimized comment summary, notification body, recipient or challenge data. Plan to guarantee fixed provider registry, dedicated egress policy, timeout, response cap/schema, budget reservation, secret redaction and data transfer policy.
- **Operations/CI -> Cloudflare/npm**: Pass secrets, bindings, migration and signed artifacts. Plan to guarantee environment isolation, short-lived release credentials, frozen lockfile, SBOM, provenance, double review for high-risk changes and rollable release.

#### Diagram

```mermaid
flowchart LR
  Internet["Visitors and host sites"] --> SDK["Embed SDK"]
  AdminUser["Administrators"] --> Admin["Svelte Admin"]
  SDK --> API["API Worker"]
  SDK --> Auth["Auth popup"]
  Auth --> API
  Admin --> API
  API --> Cache["Public body cache"]
  API --> Control["Control D1"]
  API --> Data["Data D1 shards"]
  SDK --> Assets["Assets Worker"]
  Assets --> R2["R2 buckets"]
  Data --> Queue["Queues"]
  Queue --> Jobs["Jobs Worker"]
  Jobs --> Providers["External providers"]
  API --> Providers
  CI["CI and operators"] --> API
  CI --> Admin
```

## Assets and security objectives

| Asset | Why it matters | Security objective (C/I/A) |
| --- | --- | --- |
| Tenant boundary, membership, RBAC | Overlapping will expose or damage other customer's data | C/I |
| Password hash, session, OAuth token, guest capability | Leakage could lead to account or comment control takeover | C/I |
| Signing/envelope/bootstrap/provider keys | Can forge identity, decrypt notification targets or take over deployment | C/I/A |
| Comments, pending, revision, report and attachments | Contains public content, non-public content and potential sensitive information | C/I/A |
| Email, IP derived value, notification target, actor association | Can identify individuals and cause harassment or external account exposure | C/I |
| Audit policy, decision, report/appeal | Determine content visibility and user disposition, misconfiguration could harm users | I/A |
| Outbox, Queue, delivery/idempotency state | Loss or duplication could result in missed notifications, spamming users or damaging state | I/A |
| D1/R2/Worker/AI/Email budget | Unbounded consumption could make tenant or entire platform unavailable and generate costs | A |
| Audit/security events and daily summary | Event investigation, abuse detection and compliance proof depend on its integrity | I/A |
| Backup, deletion ledger, recovery key | Determine disaster recovery and deletion of data will not be revived after recovery | C/I/A |
| NPM package, Worker artifact, lockfile, CI identity | Supply chain compromise could affect all access points | C/I |
| Platform domain and email reputation | Malicious tenant could use Blua to send spam/phishing and cause other tenants to be banned | I/A |

## Attacker model

### Capabilities

- Unauthenticated remote attackers can directly request public APIs from any network, forge non-browser `Origin`, enumerate public IDs, and concurrently create guest identities within the site.
- Malicious commenters can submit any Unicode, Markdown, URL, and candidate image, replay tokens/requests repeatedly, and control their own host page JavaScript.
- Authenticated commenters can hold valid site-scoped tokens. malicious tenant administrators can legally configure sites, templates, provider targets, import data, and perform batch reviews.
- Attackers can use NAT, IPv6 rotation, proxy networks, and multiple sites to disperse traffic. they can intentionally trigger AI, email, R2, search, and Queue costs.
- External providers may timeout, return malicious/large responses, be misconfigured, or leak data sent to them. dependency packages or npm published identities may be compromised.
- Reviewers can see pending content and perform destructive actions within their authorized scope, so internal abuse and credential theft are within scope.

### Non-capabilities

- It is not assumed that attackers have control over Cloudflare account, Worker secret, CI administrator, or another tenant's owner credentials. obtaining these capabilities itself is a target to prevent and detect.
- It is not assumed that attackers can break through Cloudflare isolate, D1/R2 platform isolation, or TLS. applications still need to prevent errors in binding, cache key, IAM, and business authorization.
- Ordinary tenants cannot upload server code, modify build-time provider registry, or specify any R2 key arbitrarily.
- Comment content is not granted LLM tool, network, or database permissions. if agent-based moderation is added in the future, it must be re-modeled.

## Entry points and attack surfaces

| Surface | How reached | Trust boundary | Notes | Evidence |
| --- | --- | --- | --- | --- |
| Public bootstrap/comments/stats | Internet GET | Internet -> API/cache | Cache poisoning, BOLA, identity projection leakage | `.agents/06-api-and-events.md` §2-3 |
| Comment/vote/view mutation | Internet POST/PATCH/DELETE | Internet -> API/domain | schema, mass assignment, replay, fan-out | `.agents/06-api-and-events.md` §2.2, §4 |
| Guest/session/viewer endpoints | SDK token | Host origin -> API/auth | token theft, scope confusion, private cache | `.agents/06-api-and-events.md` §2.4-2.5 |
| Better Auth/admin login | First-party browser | Internet -> auth/admin | brute force, enumeration, CSRF, session fixation | `.agents/08-auth-security-moderation.md` §2 |
| OAuth popup/code exchange | Host page + provider redirect | multiple origin -> auth/API | mix-up, replay, `postMessage` leakage | `.agents/08-auth-security-moderation.md` §3 |
| Markdown/KaTeX/rendering | Comment create/import | Untrusted text -> parser/DOM | XSS, parser complexity, link tracking | `.agents/04-module-design.md` §3.5 |
| Upload/finalize/object read | Browser bytes | Internet -> asset/R2 | polyglot, pixel bomb, active content | `.agents/05-domain-and-data.md` §4.9, §7 |
| Provider config/test/send | Admin/Jobs | Tenant -> egress/third party | SSRF, secret theft, message injection | `.agents/09-notifications.md` §7-10 |
| Moderation providers/LLM | Comment event | Data plane -> third party | prompt bypass, privacy, cost | `.agents/08-auth-security-moderation.md` §10 |
| Import/export/search | Admin/job/object | Tenant files -> parser/D1/R2 | archive bomb, formula/HTML, resource exhaustion | `.agents/05-domain-and-data.md` §7-9 |
| Queue/scheduled/DLQ replay | Cloudflare trigger/admin | Async boundary -> jobs | duplicate side effects, poison message | `.agents/10-cloudflare-operations.md` §6-7 |
| Logs/audit/diagnostics | All components/admin | Runtime -> operators | PII/secret leakage, log injection, tampering | `.agents/10-cloudflare-operations.md` §8 |
| CI/npm/SDK CDN artifact | Developer/release | Source -> users | dependency confusion, publish takeover | `.agents/12-project-plan.md` §4-6 |

## Top abuse paths

1. **Cross-tenant BOLA with cache confusion**: Attacker obtains legitimate comment/page ID format from their own site -> replaces ID or filter field under another `siteKey` -> some repository forgets `site_id` condition, or cache key lacks site/config/content version -> reads pending, modifies comment or pollutes another site's response.
2. **Shared bootstrap identity leakage**: Victim carries guest/bearer/consistency token request for bootstrap -> Worker puts body containing `viewer`, capability or author pending into shared cache -> subsequent anonymous user hits -> obtains identity projection or unreleased content.
3. **Admin takeover**: Attacker brute forces or phishing to get password -> bypasses/does not enforce TOTP, exploits long freshness or delayed revocation of cookie cache -> adds owner, replaces provider secret, expands Origin -> maintains persistent control over tenant and exfiltrates data.
4. **Cross-site OAuth token theft**: Malicious host starts legitimate popup -> exploits lenient redirect, issuer mix-up, error `postMessage` target/source or repeated exchange code -> obtains token bound to other origin/site -> impersonates commenter or associates with wrong account.
5. **Stored XSS chain**: Submits obfuscated Markdown/KaTeX/URL or imports old HTML -> sanitizer/renderer version differences retain dangerous nodes -> content enters embed, management details or notification preview -> steals host page data, SDK bearer or admin session available operations.
6. **Upload and media attack**: Declares small image but uploads polyglot/large pixel/object with GPS EXIF -> finalize only trusts MIME or does not re-encode -> object is provided as inline/error Content-Type -> triggers memory/CPU consumption, active content execution or privacy leakage.
7. **SSRF and DNS rebinding**: Tenant configures Bark/custom webhook or comment embeds external media -> resolves hostname only once at save -> DNS/redirect redirects to metadata, private network or management interface -> Jobs Worker with platform network identity makes request and returns difference signal.
8. **Denial-of-wallet fan-out**: Attacker creates many  guest, mention/recipient, attachments and similar but different text -> bypasses POP-local coarse rate limiting and cache -> each triggers LLM, R2, Queue and multi-channel notification retries -> consumes deployment budget and damages email reputation.
9. **Malicious tenant as sending infrastructure**: Attacker creates/controls site and validates low-value domain -> imports solicitation  content, batch triggers replies/mentions or configures webhook -> uses platform shared sender/provider to send phishing -> entire platform domain, IP and provider account gets banned.
10. **Trust & Safety/audit abuse**: Attacker publishes doxxing, threats or illegal links and organizes malicious reports. or stolen auditor account batch deletes/recover, views sensitive pending -> user suffers real harm, while attacker tries to tamper with audit or use recovery to resurrect deleted data.

## Threat model table

| Threat ID | Threat source | Prerequisites | Threat action | Impact | Impacted assets | Existing controls (evidence) | Gaps | Recommended mitigations | Detection ideas | Likelihood | Impact severity | Priority |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TM-001 | External users, malicious tenants | Accept user ID or filter in any query/command | Exploit BOLA/BFLA, mass assignment or miss `site_id` join/FTS query to cross-tenant read/write | Full tenant content, members or configuration leakage/damage | Tenant boundary, PII, configuration | **Plan**: `SiteScope` first parameter, composite conditions, Policy Enforcement, strict DTO; `.agents/04-module-design.md` §3.11/§5/§6 | No repository/schema/route/job implementation and cross-tenant generative testing evidence | Construct scope from authentication context. DTO explicit pick. resource query always `(site_id,id)`. cross-tenant generative testing covers each endpoint/job | `scope_mismatch`, cross-site ID detection rate, admin policy deny. prohibit logging original ID in plaintext | High: large number of public opaque IDs and multi-module depend on consistent scope | High: can form systematic cross-tenant leakage | critical |
| TM-002 | External users, shared cache | Public response mixed with viewer/pending, or cache/CORS order error | Hit error site, source, renderer or identity cache object | Identity, pending, error ACAO leakage. content pollution | viewer, unpublished content, tenant boundary | **Plan**: already designed to split public bootstrap/private overlay and define Origin-before-cache; `.agents/03-system-architecture.md` §5/§8, `.agents/06-api-and-events.md` §3 | No implementation, real Cache Rule/CDN configuration, cross POP/Origin invariant tests. future regression may re-introduce identity fields | credential/consistency read always `private,no-store`. body-only cache. key contains site/page/sort/cursor/API/renderer/config/content version. generate CORS header per request | cache partition canary, `Age`/cache-status vs auth-presence reconciliation, cross origin synthetic probes | High: cache and identity combination prone to regression | High: cross visitor/tenant leakage | critical |
| TM-003 | Brute force attacker, stolen admin device | Obtain password or active session | Bypass MFA/freshness, elevate role, rotate key, export or delete site | Full tenant takeover and persistence | Management identity, secret, all site data | **Plan**: no-signup, full privileged TOTP, 5-minute freshness, immediate revoke, backup code protection and dual person break-glass; `.agents/08-auth-security-moderation.md` §2 | Better Auth current version combination, 2FA storage extension, cookie-cache bypass and recovery process no implementation/demonstration evidence | All privileged users enforced TOTP. recovery codes hash or envelope encrypted. sensitive operations directly check session/revocation. static canonical auth URL. disable `trustedProxyHeaders`. dual person owner/secret/delete control | Login failure family, MFA reset, freshness denial, role/key/export anomalies. session family reuse alert | Medium: password attacks are common, MFA can significantly reduce probability | High: can control entire tenant or deployment | critical |
| TM-004 | Malicious host, OAuth attacker | Able to initiate login or control redirect/opener page | state/code replay, mix-up, open redirect, JWT alg/aud/iss/kid confusion | Impersonation of commenter, incorrect account association, token leakage | OAuth identity, embed token | **Plan**: RFC 9700 exact redirect/issuer, PKCE/state/nonce, one-time code, exact postMessage and strict JWT; `.agents/08-auth-security-moderation.md` §3 | Signature algorithm/library, key store, rotation/replay transaction and real provider browser matrix not yet implemented verification | issuer bound transaction. JWT alg allowlist, aud/iss/exp/nbf/kid. unknown kid fail closed. jti/family replay. postMessage validation of origin+source+state | exchange replay, issuer mismatch, unknown kid, refresh family reuse, abnormal origin | Medium: requires protocol implementation defect but attack surface cross-site complex | High: identity impersonation and persistent token theft | high |
| TM-005 | Reviewers, Importers | Untrusted content enters renderer/sanitizer/notifications | Stored XSS via Markdown, KaTeX, URL, SVG/HTML or sanitizer version differences | Host and admin account operations, SDK token or page data stolen | Content integrity, session, host site | **Plan**: AST allowlist, complexity cap, KaTeX strict, SafeCommentHtml/Trusted Types, strict admin CSP and versioned re-rendering; `.agents/07-sdk-and-admin.md` §5/§8/§9.4, `.agents/11-technical-research.md` §5 | No renderer/sanitizer/TT/CSP implementation, historical fixture and Worker CPU/XSS corpus evidence | Disallow raw HTML. URL protocol/domain policy. AST node/depth/time cap. KaTeX strict/trust=false. admin nonce CSP. sanitizer update full corpus + versioned re-rendering | CSP/TT violation report, sanitizer reject reason, abnormal renderer CPU. XSS canary | High: comment system continuously receives active input | High: can cross comment to host/admin | critical |
| TM-006 | Uploaders, Importers | Can submit candidate images/objects | Polyglot, SVG/active format, pixel bomb, decoder DoS, EXIF/GPS leakage or path traversal | Worker cost/crash, XSS, user location leakage | R2, availability, privacy | **Plan**: reservation/quarantine, full decoder, byte/pixel/frame/CPU cap, active format rejection, metadata clearance and secure derived image; `.agents/15-abuse-and-trust-safety.md` §10 | Worker compatible decoder/transform, format limits, isolated service fallback and attack corpus not yet passed SP-15 | Default only accept verified raster strategy subset. reject SVG/HTML/PDF. streaming compressed cap. remove EXIF. generate secure derived image. download disposition/nosniff/CSP sandbox | decode reject classification, compression ratio, pixel/CPU, same hash cross actor burst, quarantine age | High: public upload easily automated | Medium to high: depends on whether incorrectly inline provided | high |
| TM-007 | Malicious tenant, Reviewers | System accesses custom URL or remote media | URL parser differences, redirect or DNS rebinding access to private/assigned addresses | Internal service probing, credential/data leakage, cost amplification | Platform network, provider secret, availability | **Plan**: fixed provider priority, typed EgressBroker, per hop/response cap, cannot control actual target then disable custom endpoint; `.agents/08-auth-security-moderation.md` §13.2 | Cloudflare fetch actual target constraints/DNS pinning not yet proven by SP-14, Bark/custom/remote media therefore conditional feature | Remote media disable direct connection or via controlled proxy. validate per hop, disable IP literal/userinfo/non-standard port. when cannot pin resolution, fix allowlist or not publish | egress destination hash, redirect/deny reason, abnormal response size/latency, canary private ranges | Medium: needs controlled URL, but tenant configuration is part of attack surface | High: can cross network trust boundary | high |
| TM-008 | Automated attackers, Malicious tenant | Can generate comments, search, upload, import and notification events | Bypass POP-local rate limiting, trigger AI/mail/Queue/R2/FTS fan-out and retries | Billing, quotas, SLO, other tenant availability loss | Compute/storage/external budget | **Plan**: persistent usage reservation, recipient/channel/Queue hard cap, site/provider/deployment kill switch; `.agents/15-abuse-and-trust-safety.md` §6, `.agents/09-notifications.md` §15 | ledger/DO concurrency implementation, specific thresholds, cross POP load and fail-mode no SP-16 evidence | Coarse rate limiting + application ledger. reserve atomically before call, settle after completion. site/actor/IP/action multi-dimensional cap. global/provider/site kill switch | cost per accepted comment/site, reservation reject, queue amplification, AI/cache miss, recipient fan-out p99 | High: anonymous and economic incentives clear | High: can cause cross-tenant downtime and charges | high |
| TM-009 | Malicious Tenant | Can create/control sites and send configuration | Use shared email/push identity to send spam, phishing or harassment | Domain/provider block, user harm, platform reputation loss | Sending reputation, provider account, user | **Plan**: domain verification, site trust/probation, volume/recipient cap, suppression with outbound kill switch; `.agents/09-notifications.md` §15, `.agents/15-abuse-and-trust-safety.md` §12 | Official hosting mode not confirmed, access/abuse contact/provider account isolation and complaint operations have no actual process evidence | New tenant probation/low cap. sender/recipient verification. content/URL safety. complaint suppression. site suspension, provider credential quarantine | complaint/bounce, recipient entropy, domain age/risk, volume step-change, same content across sites | High: Hosting platform is naturally susceptible to abuse | High: Shared reputation and real user harm | high |
| TM-010 | Spam Sender, Adversarial Sample Author | Can control multi-language Unicode and model input | Zero-width/confusable/segmentation confusion, prompt injection, model evasion or feedback poisoning | Spam, fraud or malicious content publishing. accidental kill of normal users | Content security, audit integrity | **Plan**: Multi-view Unicode/URL normalization, language routing, structured no-tool LLM, versioned feedback and shadow/canary; `.agents/15-abuse-and-trust-safety.md` §4/§8 | Actual multi-language annotation set, thresholds, provider privacy configuration and drift/appeal data are not yet available | Retain original but generate NFKC/strip zero-width/confusable skeleton. model no-tool. feedback requires authorization and version. boundary samples pending/appeal | normalize delta, unknown language, model/rule divergence, override/appeal overturn rate, label drift | High: Evasion continues | Medium: Human review and pending can reduce exposure | high |
| TM-011 | Content Attacker, Organized Reporter, Internal Auditor | Can post content/report or hold audit permissions | Harassment, threats, doxxing, malicious links, illegal content, report bombing, selective review or batch destruction | Real person harm, legal risk, community trust loss | User safety, comments, report/appeal, audit | **Plan**: report/appeal/enforcement, restricted evidence, SLA, independent review, sensitive view and double person high-risk actions; `.agents/15-abuse-and-trust-safety.md` §11/§13 | High sensitivity community scope, legal/T&S owner, specific SLA and actual audit operations have not been confirmed/demonstrated | Classify policy. public immediate obscuring but preserve minimal evidence. report rate/duplicate cap. appeal independent review. high-risk batch/export double person. emergency escalate runbook | report burst/brigading, moderator action anomaly, sensitive-view audit, appeal overturn, time-to-safety | High: Comment platform core abuse surface | High: May cause real harm | high |
| TM-012 | External Attacker, Malicious Administrator, Log Reader | Incorrect configuration, XSS, log or export contains secret | Steal signing/envelope/OAuth/provider key and forge token or send message | Cross-tenant identity forgery, data decryption, external account takeover | All keys and identities | **Plan**: Worker secrets, AES-GCM envelope, redaction; `.agents/08-auth-security-moderation.md` §7 | Missing key custody, rotation/compromise matrix, minimal binding and export scan evidence | Key by Worker/environment/purpose. AAD binding. key version/rotation. write-only secret UI. redaction at source. secret scan. leak immediately revoke/family invalidation. prohibit secret from Queue/cache | decrypt/secret access audit, abnormal key version, provider auth failure, secret-pattern telemetry | Medium: Requires another defect or internal permission | High: Impact surface can reach entire deployment | critical |
| TM-013 | Dependency Maintainer, CI Attacker, NPM Account Attacker | Can pollute dependency, build or publish identity | Publish malicious SDK/Worker artifact or dependency confusion | All access to host homepage execute code, server secret/data leakage | Build artifacts, host site, platform data | **Plan**: frozen lock, install-script review, SBOM, action pin, OIDC trusted publishing/provenance, artifact promotion and SRI; `.agents/17-security-verification-plan.md` §4.10 | Repository/CI/npm organization has not been created, no actual IAM, workflow, attestation or artifact verification | OSV/license review. GitHub Actions commit SHA. same checksum artifact promotion. CDN immutable URL + SRI | NPM owner/change, lockfile diff, provenance verify, unexpected network/build script, artifact checksum | Medium: Ecological attack is real but requires supply chain location | High: SDK enters a large number of first-party pages | critical |
| TM-014 | Stolen Admin/Worker, Malicious Internal | Can perform management actions or write regular audit tables | Delete/rewrite audit, security events, and provider trace to hide behavior | Cannot detect, attribute, or prove the scope of the event | audit, security events, compliance evidence | **Plan**: append-only port, hash chain per shard, separated signature checkpoint, independent R2 Bucket Lock/sink with verifier; `.agents/16-privacy-compliance-and-incident-response.md` §10 | No writer sequence implementation, audit key/IAM, Bucket Lock configuration, external sink and tamper exercise evidence | Audit read and management write separation. high risk audit failure fail closed. clear statement only tamper-evident | sequence gap, digest mismatch, audit writer error, log volume drop, clock skew | Medium: requires higher privilege | High: amplifies impact of all events | high |
| TM-015 | Product Configuration, Third Party Provider, Admin | Over-collection, retention beyond period, or cross-border transmission | Send email/IP/body/content/report to AI, export or log. DSR incomplete deletion | Privacy infringement, regulatory and contractual risks | PII, pending, notification target, export | **Plan**: processing inventory, field purpose/retention, DSR/deletion steps, subprocessor/region profile and provider deletion; `.agents/16-privacy-compliance-and-incident-response.md` §4-§9 | Hosted legal role/region/high sensitivity scope not confirmed, no real DPA/provider configuration/DSR execution and deletion evidence | AI/egress by privacy profile. external media proxy. legal hold. deployment-level limit. subprocessor change process | retention backlog, DSR SLA, provider egress volume, region mismatch, export download anomaly | Medium: multi-system drift is common | High: may involve multi-tenant personal data | high |
| TM-016 | Disaster, Operator, Attacker | Backup key loss, owner full lock, restore old snapshot | Cannot recover, or after recovery the data is deleted/locked again. break-glass is misused | Long-term downtime, privacy deletion failure, re-harm users | Backup, deletion/suppression, admin access | **Plan**: separate backup key, dual-person break-glass, independent deletion/suppression recovery overlay, maintenance restore with notification reconcile; `.agents/16-privacy-compliance-and-incident-response.md` §7.3/§13.6/§15 | No actual backup/key escrow, full owner lock, snapshot recovery before deletion and RPO/RTO exercise evidence | Regular decrypt/restore. replay ledger first then open traffic. old delivery first reconcile. quarterly lock dead exercise | backup age/decrypt test, restore suppression count, break-glass use, owner/MFA coverage | Medium: low frequency but complex operation | High: global unavailability or deletion failure | high |

## Criticality calibration

The priority in this model is calibrated as "public, multi-tenant hosted, pre-release controls". Design controls may affect recommendations, but inherent risk is not reduced before implementation testing.

| Priority | Definition in Blua | Example |
| --- | --- | --- |
| critical | Can remotely cause systemic cross-tenant leakage, admin/signing root takeover, or supply chain code into a large number of host systems. usually must block MVP/RC | Public cache leakage viewer/pending. leakage of `site_id` in management mutation. malicious npm SDK or signing key leakage |
| high | Can cause complete destruction of a single tenant, real user harm, major denial-of-wallet/reputation loss, or require another prior defect to achieve global impact. must have owner and close before release | Stored XSS. SSRF. malicious tenant sending messages. doxxing/auditor abuse. data deletion after recovery resurrection |
| medium | Limited impact, quickly recoverable, requires strong permissions or existing controls significantly limit spread. can enter pilot under time-limited risk acceptance | Single site short-term search exhaustion. limited log pollution without PII. throttled repeated voting manipulation |
| low | Low sensitivity information, low frequency noise or with clear automatic recovery and cannot cross tenant/identity boundaries. record and handle as regular backlog | Public count approximation deviation. single-time provider diagnostic failure without side effects. error message enumeration with limited duration |

When conditions involving minors/high sensitivity communities, real threats, or large-scale official hosting are met, TM-009, TM-011, TM-015 are at least upgraded one level. Only after proven mandatory MFA, full endpoint scope tests, cache invariant tests, and signature artifact promotion are passed, can the corresponding likelihood be downgraded in subsequent models.

## Focus paths for security review

| Path | Why it matters | Related Threat IDs |
| --- | --- | --- |
| `.agents/03-system-architecture.md` | Public/private read, caching, egress and budget boundary architecture invariants | TM-001, TM-002, TM-007, TM-008 |
| `.agents/05-domain-and-data.md` | Tenant composite key, privacy fields, usage/report/deletion/audit data correctness | TM-001, TM-011, TM-014, TM-015, TM-016 |
| `.agents/06-api-and-events.md` | API authentication, DTO allowlist, cache header, idempotency and event replay | TM-001, TM-002, TM-004, TM-008 |
| `.agents/07-sdk-and-admin.md` | token storage, DOM injection, SSR serialization, admin CSP | TM-002, TM-003, TM-005, TM-013 |
| `.agents/08-auth-security-moderation.md` | Better Auth, MFA, OAuth, Turnstile, secret and moderation decisions | TM-003, TM-004, TM-010, TM-012 |
| `.agents/09-notifications.md` | recipient calculation, provider egress, SSRF, template injection and sending reputation | TM-007, TM-008, TM-009 |
| `.agents/10-cloudflare-operations.md` | binding/IAM, Rate Limit/Cache platform semantics, backup, kill switch | TM-002, TM-008, TM-014, TM-016 |
| `.agents/17-security-verification-plan.md` | Convert all plan controls into reproducible release evidence | TM-001 through TM-016 |
| `apps/api-worker/src/` (design scope) | Request middleware order, scope construction, auth/cache routing will be the highest risk implementation | TM-001, TM-002, TM-003, TM-004 |
| `apps/assets-worker/src/` (design scope) | Byte parsing, quarantine, response headers and object authorization | TM-006, TM-007 |
| `apps/jobs-worker/src/` (design scope) | Queue replay, provider egress, budget and notification fan-out | TM-007, TM-008, TM-009 |
| `packages/domain/src/policy/` (design scope) | BFLA, moderation, abuse and privacy policy unified enforcement point | TM-001, TM-010, TM-011, TM-015 |
| `packages/providers/src/` (design scope) | External input/output, secret, SSRF and error classification | TM-007, TM-008, TM-012 |
| `packages/embed/src/` (design scope) | Safe HTML, Trusted Types, token lifecycle and host page boundary | TM-002, TM-004, TM-005 |
| `migrations/` (design scope) | Tenant composite constraint, audit continuity and final line of defense for deletion/usage ledger | TM-001, TM-014, TM-016 |

## Quality check

- [x] Covered public/management/auth/upload/import/provider/Queue/CI and other identified entry points.
- [x] Internet, cross origin, admin, D1/R2, async queue, external egress and supply chain boundaries are mapped to at least one threat.
- [x] Distinguished runtime, CI/release and examples/tests. the plan directory is not described as existing code.
- [x] Recorded unconfirmed hosted, high-sensitive community and data residency assumptions of users, and provided conditional priority.
- [x] All "existing controls" are explicitly defined as planned controls in the documentation. after implementation, they must be re-evaluated with test, configuration and deployment evidence.
