# Privacy, Compliance and Security Incident Response

This document specifies target controls for release qualification. The current implementation and verification record is in [Implementation review](18-implementation-status.md).

Personal exports include the comment image and its description. An erasure removes image objects and descriptions along with the author’s original Markdown. A restored archive must replay the independently retained suppression ledger before public reads resume.

## Operating the implemented rights workflow

Visitors can update their local site profile, replace a managed avatar, download personal data and request erasure through the embed. The first-party account page also accepts a request across every linked site. The administrator reviews the request under Settings. Completion revokes credentials in scope, deletes avatar bytes and removes identifying snapshots. Personal exports include the subject’s reply read receipts. Site erasure removes those receipts along with the actor. Account erasure also removes the private default avatar. Requests are idempotent. A private erasure ledger must travel to the restore target independently of an older archive.

The controller supplies a privacy notice and point of contact, determines the legal basis for each purpose, selects regional storage and subprocessors, and handles restrictions, objections, exceptions and deadlines. Monitor pending tickets against the applicable one-month response window. Explain an extension and its reason within the original window where permitted. A technical erase operation alone cannot provide those organizational controls. [GDPR Articles 12, 15–22, 28, 32 and 44–49](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng)

## 1. Design Objectives

- Collect only data necessary for comments, identity, review, notification, and security operations, and define the purpose, retention, and access roles for each field.
- Make access, correction, export, deletion, restriction of processing, objection, and complaint requests verifiable and recoverable as jobs, through an operator interface with an audit trail.
- Ensure the availability of public comments does not require the public disclosure of email, original IP, notification targets, social token, or provider trace.
- Clearly define the data flows, regions, and contractual responsibilities of Cloudflare, email, OAuth, Turnstile, AI/review, and push providers.
- Quickly mitigate security incidents, preserve evidence, determine the scope of impact, and fulfill applicable customer and regulatory notification obligations.
- After backup recovery, previously deleted, banned, unsubscribed, or high-risk content/targets should not be re-exposed.

## 2. Privacy Roles and Responsibilities

Blua supports both hosted and self-hosted models, and legal roles cannot be fixed as a single conclusion:

| Scenario | Possible Roles | Engineering Responsibilities |
| --- | --- | --- |
| Officially hosted, site decides the purpose/policy of comments | The site is typically the controller/business, and Blua operator is typically the processor/service provider. platform security use may form independent responsibilities | DPA, subprocessor list, DSR transfer, tenant isolation, platform-level abuse policy |
| Officially hosted, Blua independently decides global abuse prevention purposes | May bear independent or joint responsibility for this limited processing | Separate purpose statement, minimal cross-site signals, retention and opt-out/rights process |
| Self-hosted | Deployer typically decides the role, Blua project is a software supplier | Provide configuration, documentation, deletion tools and security updates. does not claim to replace deployer compliance |
| Third-party AI/email/push | Provider may be a subprocessor or independent controller, depending on contract/purpose | Provider registry records region, retention, training, DPA and field mapping |

Before production, the `deployment privacy profile` must be frozen: operational entity, contact channel, target region, applicable regulations, Cloudflare account/resource region, each provider, default retention, whether AI is allowed and whether special category/child data is processed.

## 3. Data Classification

| Level | Examples | Access/Processing Rules |
| --- | --- | --- |
| Public | published comments, safe HTML, display name, public avatar, page statistics | Can be publicly cached. still requires content security, deletion, and version control |
| Internal | site ID, policy version, low-sensitive aggregation, standard error codes | Only for service/member roles. not placed in public DTO |
| Confidential | email, pending/rejected content, report/appeal, IP derived values, notification recipient, export | Minimum roles, `private,no-store`, log redaction, retention limits |
| Secret | session, guest capability, OAuth/provider token, webhook/device key, signing/envelope/backup key | No echo. Worker secret or envelope. isolated by purpose/environment and rotated |
| Restricted safety evidence | doxxing, credible threat, illegal content candidate, sensitive attachment | Isolated storage, default no preview, specialized permissions, reason + audit on each access |

Public content is not "privacy-free". Comments may contain user-provided or maliciously posted personal information, so the ability to report, obscure, delete, and restrict search/notifications is still required.

## 4. Processing inventory

The following is the minimal list of processing activities for 1.0. The legal basis column is a candidate to be confirmed by the deployer, not a global conclusion.

| Data/Field | Purpose | Source | Storage/Recipient | Default Retention Direction | Legal Basis Candidate/Right Explanation |
| --- | --- | --- | --- | --- | --- |
| Published comment, revision | Provide comments, edits, threads and reviews | Commenter/import | Data D1, public cache | Site existence. delete after source cleared within 30 days | Service performance/legitimate interest. accessible, correct, delete, export |
| Pending/rejected/spam | Review, appeal, anti-duplicate spam | Commenter/review system | Data D1. selected moderation provider | Default within 90 days, can be shorter | Legitimate interest/safety. not public, support delete/limit |
| Display name/website/avatar | Public author display | Commenter/OAuth | Data D1, R2 | Account/comment lifecycle | Service performance. URL/media need secure proxy |
| Email | Guest notification, account identity, recovery | User | Better Auth/encrypted actor field. email provider | Account/notification purpose. minimize suppression after deletion or unsubscribe | Service performance/consent/legitimate interest, confirmed by purpose |
| Password hash/session/account | Manage login, social identity | Administrator/provider | Control D1/Better Auth | Session expiration. account closure per policy | Strong secure access. not enter site export |
| OAuth access/refresh token | Login or explicit subsequent provider capability | OAuth provider | Better Auth/encrypted storage | Not long-term storage if subsequent capability is not needed | Exact scope. account unlink/revoke |
| Guest capability/token hash | Guest edit, delete, vote | API/SDK | Data D1. token in host origin | Default 30 days and rotate/revoke | Not used for cross-site tracking |
| Raw IP | Short-term diagnosis, attack response | Cloudflare request | Default not persistent. encrypted secure events if necessary | 0 to 24 hours | Only for security necessity. strict access and automatic deletion |
| IP prefix/device HMAC | Short-term velocity, anti-duplicate | API | Data D1/abuse ledger | Default within 30 days, purpose-specific pepper | Not cross-purpose/cross-site reconstruction. support pepper rotation |
| Turnstile token/result | Challenge verification | Browser/Cloudflare | API memory, minimum consumption record | Token not persistent. result only keep reason/time | Not as long-term identity profile |
| Moderation input/output | Spam/safety classification | Comment/third party/LLM | Data D1 minimum trace, provider | Follow comment/feedback policy | Provider needs record region, training/retention selection |
| Report/appeal | User safety, content governance, fair re-examination | Reporter/author/reviewer | Data D1, restricted evidence R2 | Case closed after category/dispute period, default not permanent | Reporter identity not public to target. can limit access |
| Notification target/delivery | Send reply, mention, operational alert | User/administrator | Encrypted D1, email/push provider | Target to revoke. delivery default 90 days | Preference, unsubscribe, suppression. not for marketing |
| Provider config/secret | Site integration | Administrator | Control/Data D1 envelope, Worker secrets | Cipher cleanup after integration deletion, retain non-sensitive audit | Only write no read UI. decryption limited each time |
| Upload/EXIF | Display attachments | User | R2 quarantine/public derivative | Temporary 24h. attached with comment | Original image default not public. EXIF/GPS clear |
| Import/export package | Portable, recovery | Administrator | Private R2 | Default 7-day download window | Short-term signed access. download audit |
| Audit/security event | Accountability, detection, event response | System/administrator | D1, independent summary R2/log sink | Audit default 365 days. configured by risk and regulations | Do not copy body/secret. access restricted |
| Usage reservation/aggregate | Cost and anti-abuse | System | D1/DO/Analytics | Atomic reservation short-term. aggregate by operational period | Not as user profile or automatic legal conclusion |
| Backup | Disaster Recovery | D1/R2 | Independent private R2 | Rotation cycle + maximum recovery window | Encryption, access audit. deletion through suppression ledger continuation |
| Deletion/suppression marker | Prevention of recovery resurrection, unsubscribe, ban | DSR/Governance | Independent ledger + backup | At least cover the longest backup cycle. necessary suppression can be longer | Save HMAC/ID and minimum reason, do not save deleted content |

## 5. Privacy-by-default Product Behavior

### 5.1 Embed with Public Read

- Public bootstrap contains only public site/page/published thread. viewer, capability, author pending and notification status are obtained from `private,no-store` overlay.
- Public DTO does not return email, IP/HMAC, OAuth/provider ID, internal actor relation, moderation trace or management role.
- Avatar defaults to using a securely derived image uploaded by the user or a local fallback. Gravatar/remote avatars must not be directly requested by visitor browsers. if enabled, they are proxied and cached on the server to prevent leaking page URLs, IP addresses, and reading relationships to third parties.
- Remote images within comments default to not automatically loading. they can be loaded upon image proxy/re-encode or by user click. Tracking pixel, automatic link preview and hidden beacon are prohibited.
- SDK token defaults to being stored in tab/session scope, not entering URL, analytics, error reporting, SSR HTML or host enumerable DOM attributes.
- SSR serializer escapes `<`, U+2028/U+2029 and script closing sequence. private overlay is not serialized to shared CDN pages.

### 5.2 Admin with Observability

- List prioritizes display name/status, does not show full email, recipient, IP or secret. fields are accessed with field-level permissions, purpose and audit when needed.
- Search snippet is pure text escaped. default does not index email, notification target, reporter identity or restricted evidence.
- Logs are redacted at the event creation point, cannot rely on log platform post-processing. Authorization, Cookie, token, body, full email/IP, webhook URL and provider raw body are prohibited from being recorded.
- Error tracking collects request/correlation ID, route group, error class and low cardinality status. user input is only recorded in length/hash/standard reason.
- Product analytics default to no cross-site user identifier. High cardinality investigation data of site/actor uses access-controlled security store and has short retention.

### 5.3 AI with Provider

- Site administrators can see which fields are sent after enabling a provider, the region, retention/training selection and failover degradation.
- By default, only necessary fragments of `risk_text`, language, link facts and coarse-grained context are sent. email, IP, notification target, hidden notes or full thread are not sent.
- Provider configuration must be able to disable by region/privacy profile. it cannot silently fallback to another region because the primary provider is non-compliant.
- Third-party response only retains standard label/score/usage/model/version/error. original response is only saved when necessary and with restricted retention in diagnostic mode.
- Using production comments for model training, long-term benchmarking or outsourcing manual annotation is a new data processing purpose, requiring separate review, contract, notice and dataset deletion mechanisms.

### 5.4 Email Provider Observability

- Cloudflare Email lifecycle event subscription writes recipient, subject, sender and SMTP detail into a dedicated Queue. Consumer only updates standard outcome/suppression based on event/message ID, and immediately discards PII/raw detail. dedicated DLQ adopts the same restrictions and shortest retention, cannot flow into general event bus.
- Daily queries only the `emailSendingAdaptiveGroups` aggregation and does not use the `envelopeTo` dimension. Approximately 31 days of `emailSendingAdaptive` individual dataset contains recipient, subject, message/error detail, which can only be accessed through restricted, audited, and minimal time window break-glass process, and is not copied to Blua analytics/log.
- Cloudflare currently enables Email preview for new sending domain by default, saving HTML/text/headers/attachments/raw message for about 7 days. After production onboarding, it is immediately disabled and drift detection is continuously performed. temporary diagnostic enablement requires privacy/security owner, incident ID, expiry and closure verification.
- Provider-side suppression, analytics and preview are external steps of DSR/retention inventory. Cloudflare account suppression may retain full address due to bounce/complaint and affect all uses of the same account. Blua only saves HMAC marker and records provider exception/term, cannot commit to deleting provider's minimal records for anti-abuse retention.


## 6. Data Subject Request (DSR)

### 6.1 Request Entry and Assignment

- Each site privacy page displays controller/deployer contact information and Blua host applicable processor contact channels.
- The platform first locates deployment/site and role. requests belonging to the site controller are securely forwarded and logged with SLA, preventing requestors from repeatedly guessing between multiple parties.
- Request status: `received -> identity_pending -> scoped -> executing -> review -> completed | denied`, denial requires standard reason and appeal/complaint channels.
- Legal deadlines are configured by deployment privacy profile and tracked by deadline alert. code does not assume global uniform deadlines.

### 6.2 Authentication

- Logged-in users use fresh session. high-risk export/delete requires TOTP.
- Guests prioritize original capability. when lost, a one-time verification link can be sent to the original comment email, but knowing the email does not allow takeover of all comments with the same email.
- Additional identification documents required for a request must be a last resort, with clear justification and very short retention. ordinary comment deletion does not default to collecting government-issued documents.
- Verification information and request materials themselves are treated as Confidential and are not placed in regular audit/log.

### 6.3 Access/Portability

Export includes the requester's profile, comments/revisions (partially allowed by policy), preferences, notification targets' secure description, report/appeal status and disposition records. Must exclude:

- Others' emails, reporter identity, internal security signals, provider secret, complete auditor private notes.
- Precise rules/credit weights that could be used to bypass detection.
- Shared thread data not belonging to the request site/actor. public context is provided as links/public projections.

Export JSON/JSONL has schema version, manifest, checksum, generation time and expiry. download URL is single-use/short-term, `private,no-store`, and accessed for audit.

### 6.4 Correction/Restriction/Objection

- Can correct display name, website, notification preference. comment correction generates a revision, without altering the original audit.
- During dispute resolution, content can be put on hold/restricted processing, pausing AI reprocessing and external notifications, while retaining the minimum data needed to resolve the dispute.
- Objection/opt-out to non-essential analytics/model improvements should not block core comments and security protection. the platform must distinguish between necessary security processing and optional product analytics.

### 6.5 Deletion Protocol

Deletion is a cross-system workflow, not a single-table `DELETE`:

1. Validate actor, site, scope and legal hold. generate stable deletion request ID.
2. Immediately revoke session/guest token/ notification target, convert public content to tombstone or hide.
3. Write `deletion_ledger`, outbox and entity deletion status within the same business batch. ledger does not copy the body.
4. Clear or anonymize D1 profile, source/revisions, non-essential PII in report/appeal. threads with replies retain minimal identity-free tombstone.
5. Delete R2 original/derived images, avatar, unexpired export/import and moderation raw artifact. idempotent objects do not exist.
6. Delete/Rebuild FTS, cache, analytics projection, notification inbox/delivery recipient snapshot.
7. Initiate deletion with third-party providers that support deletion API. record contract retention and expected expiration if not supported.
8. Complete verification query, record count/status/error for each system, without recording deleted content.
9. Incomplete items enter a retry/exception queue with owner. cannot falsely claim to the user that all have been completed.

Records needed to continue blocking emails or attackers are saved only as purpose-scoped HMAC, scope, reason class and expiry. Shall not retain complete emails, IP addresses or deleted comments permanently on the grounds of "anti-abuse".

## 7. Retention and Legal Hold

### 7.1 Retention Hierarchy

1. Legal/contract minimum requirement (confirmed by legal owner).
2. Deployment-level maximum retention limit.
3. Site may choose a shorter retention period within the limit.
4. Default retention period for data category.
5. Case-specific legal hold, which only covers a clearly defined scope and period.

No site settings may exceed the deployment-level privacy maximum. "Retain forever" is not a default option. it requires explicit justification, owner, and regular review.

### 7.2 Enforcement

- Daily retention job is executed in batches by shard, category, and cursor, recording eligible/deleted/failed counts and oldest overdue age.
- Cleanup order is first public/cache/index, then body/PII, and finally non-PII tombstone/aggregate. for secure content, quarantine is performed first, followed by cleanup according to a specific policy.
- Legal hold includes case ID, scope, authority, created/expires/reviewer. automatic reminder when expiring, not silently extended indefinitely.
- Any job replay is idempotent. failure does not result in re-notification or restoration of public visibility.
- Retention backlog and deletion exception are alerts, not only displayed on the dashboard.

### 7.3 Backup and Deletion

Backup is not allowed to be modified in-place for individual DSR:

- Backup has a fixed maximum lifespan, encryption, restricted access, and is not used for daily queries.
- `deletion_ledger`, unsubscribe/suppression, banned malicious hash are independent small recovery coverage sets, separate from database backup and at least equally reliable.
- After recovery to a new resource, maintain network isolation/maintenance mode, first recover ledger, then replay deletion, visibility, and suppression, then rebuild cache/index.
- Verification compares request IDs/counts, and samples to confirm that deleted actor/comment/object cannot be accessed via public, owner, search, asset, or export paths.
- Only after privacy/security sign-off can production binding be switched. any unapplied items block open traffic.

## 8. Subprocessor, Data Residency, and Cross-Border Transfers

### 8.1 Registry

Each external service must be recorded:

- provider/legal entity, purpose, fields sent, data subject type.
- processing/storage region, possible onward subprocessors.
- retention, training/default opt-out, security/DPA links.
- transfer mechanism (if applicable), contract owner, review/expiry date.
- API endpoint allowlist, credential owner, delete/export capability, breach contact.

Cloudflare Workers, D1, R2, Queues, Turnstile, Email Service (including account suppression, event subscription, GraphQL individual/aggregate data and Email preview), as well as Resend/SMTP host, OAuth, Discord, Telegram, Bark, AI/audit provider must be included in the registry. Simply "running on Cloudflare" is not sufficient to automatically ensure application-layer data residency. resource location, traffic path, logs, and each third party must be verified in practice.

### 8.2 Change Control

- Adding a new provider or region is a privacy/security review item. it cannot be bypassed by any URL configuration.
- Major changes to subprocessors must notify applicable customers in advance under the contract/policy, and provide necessary objection/migration paths.
- Region failover must not silently move data to an unapproved region. when unavailable, fail closed to pending/local rules, not cross-region fallback.
- Self-hosted documentation must specify that the deployer is responsible for selecting the region of resources and third parties. the default configuration still uses minimal transmission.

## 9. Compliance Trigger Matrix

| Framework/Scenario | When to Pay Attention | Matters That Must Be Addressed in Engineering/Operations |
| --- | --- | --- |
| GDPR/UK GDPR | Providing services or monitoring behavior to relevant regions' individuals | controller/processor roles, record of processing activities, DPA, rights, DPIA trigger, cross-border mechanisms, breach assessment |
| Singapore PDPA | Singapore organizations collecting/using/disclosing personal data | notification/agreement or exception, purpose limitation, protection, retention, access/correction, cross-border protection, DPO/event assessment |
| CCPA/CPRA | Reaching applicable thresholds and processing California consumer data | notice, access/delete/correct, service-provider contracts, sale/share determination, restriction of sensitive information |
| China PIPL/Data Localization Rules | Targeting Chinese individuals or meeting relevant cross-border/important data conditions | separate agreement/legal basis, sensitive information, domestic representative/localization and cross-border mechanism specific legal review |
| Minors | Services targeting children or knowingly collecting children's data | age/parental strategy, default high privacy, prohibition of profiling/non-essential AI, rapid secure upgrade, specialized DPIA/legal review |
| Healthcare/Finance/Employee etc. High Sensitivity Communities | Reviewing possible systematic inclusion of special categories/regulated data | prohibition of default public/AI transmission, strict access/retention, specialized contracts/encryption/audit, possibly unsuitable for general hosting version |

The specific applicability and notification deadlines are determined by the `compliance profile` maintained by the legal officer. Code provides fields, deadline, hold and evidence, and does not independently claim "GDPR compliant" or similar unconditional conclusions.

## 10. Tamper-evident audit

### 10.1 Entry design

High-risk audit entry must include: sequence, deployment/site, actor/session class, action, resource type/ID, field-level summary before/after, reason, request/correlation ID, policy/config version, timestamp and previous hash. Secret or full sensitive content must not be saved.

```text
entryHash = SHA-256(previousHash || canonicalJson(entryWithoutHashes))
```

- Each control/data shard maintains an independent monotonically increasing sequence/hash chain, writer appends via a unique domain port.
- Daily/fixed number of entries generate checkpoint: first/last sequence, head hash, count, gap summary, environment and schema version.
- Checkpoint is signed with an audit key separate from business signing/envelope key, written to an independent private R2 prefix, and sent to different permissioned log/object sink.
- R2 enables Bucket Lock retention rules for checkpoint/backups summary, preventing overwrite/delete during specified period. business Worker and bucket policy management are separated in permissions.
- Scheduled verifier re-calculates the chain from the last trusted checkpoint, checks gap/repeat/clock anomaly, and alerts.

This is **tamper-evident**, not absolutely unalterable: an attacker who controls the application, audit signing key, R2 management permissions, and external sink can forge future records. Bucket Lock does not replace independent permissions, signatures, and monitoring. Documentation/UI must not use "immutable audit" as an unconditional promise.

### 10.2 Access

- Ordinary Moderator can only view non-sensitive audit related to their own operations/site. cannot delete or modify retention.
- Platform security requires purpose and audit to read cross-site security events, default not displaying comment body.
- Exporting audit requires fresh MFA, explicit time/site/action filter, short download and dual approval (for high scope).

## 11. Incident classification

| Severity | Blua Definition | Examples | Initial Response Objective |
| --- | --- | --- | --- |
| SEV-0 Critical | Systemic cross-tenant/key/ supply chain compromise in progress, or high probability of real severe harm | signing root leak, malicious SDK release, public cache leak of many  pending, CSAM/trusted approaching threat handling out of control | Immediate paging. authorized personnel may first activate kill switch, continuous command |
| SEV-1 High | Full tenant takeover, stored XSS, major malicious email, confirmed PII leak or irreversible data risk | owner session takeover, SSRF obtaining internal data, delete ledger not applied production restore | Quick paging and incident commander, freeze related paths |
| SEV-2 Medium | Limited impact, no confirmed sensitive leak but requires cross-team handling | Single provider token leak and already isolated, report queue severe timeout, single site DoW | Response during work hours/on duty, fix and post-mortem within time limit |
| SEV-3 Low | Abnormal or near miss with no security boundary breach | Blocked detection, test environment secret misconfiguration and unreachable production | Normal queue, retain trend and prevention items |

The actual level is taken as the highest among confidentiality, integrity, availability, user security, legal/credibility impact, and adjusted up or down according to evidence. Unknown impact does not automatically set to low level.

## 12. Incident response lifecycle

### 12.1 Roles

- Incident Commander: decision-making, timeline, resources, and handover.
- Technical Lead: investigation, containment, remediation, and verification.
- Security/Privacy Lead: evidence, impact data, threat, and breach assessment.
- Trust & Safety Lead: content harm, reporting/claims, and user safety handling.
- Communications/Legal: communication with customers, providers, regulatory/enforcement authorities. may be combined by small teams but must be clearly identified.
- Scribe: only record necessary event facts, decisions, and evidence ID. do not copy secret/sensitive content into regular chat.

### 12.2 Phases

1. **Detect/Triage**: create incident ID, severity, impact assumption, owner. protect original logs/objects and audit checkpoint.
2. **Contain**: revoke session/token/key, activate precise kill switch, isolate site/provider/route, stop purge/retention etc. tasks that may destroy evidence.
3. **Investigate**: establish UTC timeline, query request/event/delivery/audit IDs, determine first/last activity, data category, tenant/user, and third-party.
4. **Eradicate**: fix root cause, rotate complete credential family, remove malicious artifact, perform migration/data repair and regression testing.
5. **Recover**: progressively restore after staging verification. monitor recurrence. handle non-immediate rollback surfaces such as cache/SDK/Queue separately.
6. **Assess/Notify**: determine whether and when to notify regulator, customer, user, provider based on region and contract by legal/privacy lead. record decision and factual basis.
7. **Review**: blameless post-mortem, update TM/test/runbook, owner/date. verify that action truly closes the incident.

## 13. Required runbooks

### 13.1 Cross-tenant read/write or cache leak

- Immediately disable related route/cache, switch public reads to primary/no-store or maintenance response. do not just purge one POP.
- Save cache key/header samples, deployment version and access logs. locate site/origin/viewer/pending whether entering cache.
- Query affected object/site/request scope, revoke exposed capability/token. if necessary, force renderer/config/content version bump.
- Fix scope/cache invariant, run full endpoint tenant matrix before progressive recovery.

### 13.2 Secret/session compromise

- Determine secret type and blast radius. first revoke/rotate, do not paste values in regular logs/issue.
- Signing key compromise requires rejecting old `kid`/token family. envelope key compromise requires re-encrypt and rotate provider credential. OAuth/provider key are also revoked upstream.
- Better Auth session compromise revokes server state and bypasses cookie cache. check owner/MFA/recovery changes and exports.
- Search for usage traces, not search secret plaintext. update secret scan pattern and minimum binding.

### 13.3 Stored XSS or malicious SDK artifact

- Disable affected renderer/feature/CDN version, set strict CSP/kill switch. retain hash, do not open payload in browser.
- If it is SDK supply chain, revoke npm release token, deprecate/block version, publish verified fix and host mitigation explanation. cannot assume all sites upgrade immediately.
- Before batch re-render, check with new sanitizer shadow to prevent job from triggering notification or public dangerous content.

### 13.4 Malicious tenant/outbound campaign

- Site outbound kill switch, provider suppression and domain/recipient isolation. retain inbox, do not delete comment evidence.
- Notify provider, email reputation team and affected customers according to facts. prohibit attacker from continuing provider test/fallback.
- Evaluate shared sender/domain/credential whether need rotation or temporary isolation of other tenants.
- If using Cloudflare Email, assess blast radius according to account-level suppression/quota. production preview remains closed, only individual event can be queried after event investigation approval, cannot open email preview for evidence collection without bound.

### 13.5 Doxxing, credible threat or highly restricted content

- Immediately block public/notify propagation, isolate attachment, minimize visible reviewer. do not copy content in Slack/issue.
- Upgrade Trust & Safety/legal according to professional policy. whether contact emergency services/enforcement is decided by authorized personnel according to location and credibility.
- Preserve necessary hash, time, actor/site and access chain. handle according to legal process, do not retain all content indefinitely.

### 13.6 Backup key loss/data corruption/admin lockout

- Distinguish "key unavailable" from "data corruption". stop overwriting last available backup and automatic rotation.
- Use two-person break-glass to obtain short-term recovery permission, precisely record all commands/resource targets. do not directly write Better Auth password hash.
- Recover to new resource, first execute schema/row/object/audit verification and deletion/suppression replay, then switch binding.
- Drills must cover "all owner TOTP/device lost" and "backup encryption key current/previous both verified".

## 14. Breach Assessment and Communication

Each recorded potential personal-data breach:

- Occurrence/discovery time, duration, cause, and whether it is still occurring.
- Data type, sensitivity, encryption/availability, and range of recorded data subject numbers.
- Affected sites/regions, children/high-risk groups, identity theft/ harassment/ financial/ personal risks.
- Containment, recovery, subsequent protection, and still unknown matters.
- Notification thresholds, timelines, responsible parties, and decision-makers under various regulations/contracts.

External communication only states known facts, impact, user actions they can take, and next update time. it does not make false guarantees of "no data leakage," nor does it disclose exploitation details, other tenants, or attack content. All templates are pre-prepared but approved by the incident/legal owner.

## 15. Resilience and Special Failures

### 15.1 All Admins Locked Out

- At least two owners, each with TOTP. break-glass credentials are split and stored offline, with quarterly verification.
- Recovery must be done through Cloudflare Access/operations identity, dual approval, short expiry, and source restriction.
- Use Better Auth-supported server/admin API to reset. prohibit direct writing to hash/account/session tables.
- After success, revoke break-glass, force owners to reset MFA, and check all security-critical audit logs.

### 15.2 Lost Backup Key

- Backup key is separated from business envelope/signing key. current and previous encrypted versions are regularly decrypted tested.
- Escrow access requires dual persons and does not place the full key in a ticket/log. record key version and verify checksum.
- Backup that cannot be decrypted cannot be counted toward RPO. the backup freshness dashboard must use the most recent successful restore/decrypt evidence, not just the object timestamp.

### 15.3 Suppression Fails After Recovery

- The recovery pipeline defaults to maintenance mode. if deletion ledger/notification suppression/banned site/actor any one cannot be loaded, fail closed does not open public/notification traffic.
- After replay, generate `restored`, `suppressed`, `missing`, `conflict` counts. all conflicts are manually handled.
- External provider delivery does not directly resend from the backup's `queued/sending` state. first reconcile or mark for manual approval.

## 16. Governance and Verification Evidence

- Review data inventory, retention, subprocessor, region, DSR exception and incident contact quarterly.
- Conduct tabletop exercises semi-annually: cross-tenant cache leak, signing key/SDK supply chain, malicious tenant email, doxxing/threat, and admin lockout each covered in turn.
- Restore to new resources quarterly and verify deletion/suppression replay, backup decrypt, audit digest, and non-replay notification.
- Update [14-security-threat-model.md](./14-security-threat-model.md), [15-abuse-and-trust-safety.md](./15-abuse-and-trust-safety.md), and [17-security-verification-plan.md](./17-security-verification-plan.md) for each event/near miss.
- Store evidence including build/deploy version, test report, approver, exceptions, and expiry. do not store test secrets or production PII fixtures.
