# Project plan

| Workstream | Deliverables | Dependency and acceptance |
| --- | --- | --- |
| Platform and database | Shared API, deterministic page identity, bounded thread reads, SQL migrations, private runtime, schema compatibility | Start with empty and legacy stores. Exercise the same protocol on D1, SQLite and PostgreSQL. |
| Identity and policy | Provisioned passwords, social login, site capabilities, origin checks, blocks, editable policy and moderation | Test the actual routes, including session expiry, a blocked user, provider timeout and stale moderation versions. |
| SDK and host integration | ESM module, headless client, SSR fallback, three framework adapters, three locales, PrivatePlot | Build an independent consumer, hydrate and navigate between threads. Verify a real browser with an actual origin allowlist. |
| Operator tools | Site provisioning, comment search, moderation, abuse controls and incident recovery | Drive operations with the owner session. A public or ordinary account cannot use management endpoints. |
| Delivery | Optional mail/push transports, durable event processing, bounded retry and per-channel receipts | Use synthetic recipients, then operator-approved provider acceptance and delivery tests. |
| Privacy and data operations | Self-service settings, personal export, tickets, erasure, encrypted backup/import and suppression | Restore old data into a different supported SQL backend. Check content and identity before resuming delivery. |
| Qualification | Performance, accessibility, threat verification, localization review, operational exercises and release artifacts | Attach evidence per deployment and client. Record material gaps in the implementation review. |

## Implementation order and migration

1. Stabilize tenant/page contracts and preserve old D1 migrations.
2. Introduce data adapters and add storage through reversible schema expansion.
3. Gate management endpoints before exposing search, configuration, export or moderation actions.
4. Connect profiles, identity and provider judgments to the same creation/edit transitions.
5. Add archive and restore validation with representative personal data and objects.
6. Integrate each client and test downstream navigation, localization and theme overrides.
7. Qualify the hosted and private profiles independently with release-like data.

Apply schema migrations to staging first, back up the previous version and validate a copy of the real data shape. A signed release or public deployment requires its own release action. Review scope changes against the [parity matrix](02-artalk-parity.md) and the [milestone criteria](13-roadmap-and-milestones.md).

## Release acceptance details

The following requirements guide qualification and future releases. Use the implementation review for the behavior available in this revision.

### Risk Register

| Risk | Probability/Impact | Trigger Signal | Mitigation |
| --- | --- | --- | --- |
| D1 Single shard write hotspot/capacity | Medium/High | Hot site percentage, write delay, capacity growth | Control/data layering, ShardRouter, new site allocation, migration runbook |
| Better Auth Worker/D1 Compatibility Changes | Medium/High | Schema diff, CPU/session regression | SP-01/02, lock version, contract suite, isolated auth adapter |
| Cross-site login limited by browser | Medium/High | Safari/Firefox popup/session failure | Not relying on third-party cookies, PKCE code bridge, real browser matrix |
| SDK SSR/hydration instability | Medium/High | Mismatch, duplicate requests, custom element upgrade issues | SP-07, static fallback, shared render model |
| SMTP incompatible in Worker | Medium/Medium | TCP/TLS/auth/provider differences | SP-08, beta flag, Resend/CF Email fallback |
| Cloudflare Email Availability/Semantic Changes | Medium/Medium | Account/binding/quota, event schema, preview/suppression behavior changes | SP-09, restricted binding, accepted/outcome separation, account isolation, preview drift, multi-provider and not relying on unique dependency |
| External AI Latency/Cost/False Kill | High/High | Budget, p95, appeal, precision changes | Async/pending, budget, circuit breaker, annotation evaluation, human review |
| Queue/provider unknown results causing duplication | Medium/High | Duplicate complaints, unknown delivery, out-of-order lifecycle event | DB dedupe/lease, available provider idempotency, accepted/outcome reconciliation, unknown not automatically fallback, fault tests; no guarantee of end-to-end exactly-once |
| Stored XSS/Host Page Impact | Medium/High | Sanitizer/CSP regression | AST allowlist, security corpus, independent asset domain |
| Public cache leakage viewer/pending | Medium/High | Actor/origin order hit, ACAO/ETag confusion | Bootstrap/overlay split, Origin prior, body-only cache, SEC-CACHE matrix |
| Admin password/MFA recovery takeover | Medium/High | Login/MFA reset/role/export anomalies | Forced TOTP, 5-minute fresh, immediate revoke, dual-person break-glass |
| SSRF/DNS rebinding | Medium/High | Egress deny/redirect, abnormal destination | Fixed provider, typed broker; cannot constrain actual target then prohibit custom URL |
| Malicious tenant spam/phishing | High/High (Hosted) | Complaint/bounce, volume spike, cross-site similarity | Domain verification, probation, hard cap, suspension/outbound kill switch |
| Denial-of-wallet/fan-out | High/High | Cost/accepted comment, Queue/delivery amplification | Persistent reservation, recipient cap, provider/site/global budget and circuit |
| Doxxing/Report/Reviewer Abuse | Medium/High | Time-to-safety, brigading, appeal overturn | Report/appeal, sensitive isolation, dual-person high-risk actions, anomaly detection |
| Data deletion recovery and resurrection | Medium/High | Restore suppression mismatch | Independent deletion ledger, maintenance restore, verification before opening |
| SDK/npm Supply Chain Compromise | Medium/High | Provenance/npm owner/artifact checksum anomalies | Frozen lock, SBOM, OIDC release, SRI, same artifact promotion |
| Multi-framework maintenance burden | High/Medium | Adapter behavior drift | Thin adapters, shared suite, explicit support matrix |
| Artalk Import Data Discrepancy | Medium/Medium | Thread/status/time loss | Real fixture, dry-run, ID map, checksum, batch recovery |

| Out-of-scope Delay 1.0 | High/High | milestone continuous sliding, P0 defect accumulation | vertical slices, MVP freeze, scope cut rule, 2-week buffer |

Risk is updated weekly by owner, status, and next action; it is not a static document.

### Security and Privacy Processes

- M0 establishes and confirms [14-security-threat-model.md](./14-security-threat-model.md), secret inventory, processing inventory, and threat -> test traceability.
- Each epic involving user input/identity/provider undergoes a lightweight threat review.
- Reviews for cross-tenant/cache, XSS, auth/MFA/OAuth, upload/egress, abuse budget, Queue replay, DSR restore are conducted before MVP.
- A complete security review/pentest by an external or independent party is performed before RC, with scope and access details see [17-security-verification-plan.md](./17-security-verification-plan.md).
- Establish vulnerability disclosure, dependency response, and secret rotation runbook.
- Data retention, export, deletion, and third-party AI data transmission are signed off by product/privacy owner.
- Quarterly rotation exercises: cross-tenant cache, signing key/malicious SDK, malicious tenant outbound, doxxing/threat, admin lockout/backup key.
- Critical/high findings block release and cannot have exceptions documented; medium exceptions must have compensating controls, owner, and a maximum of one milestone expiry.
