# Abuse Prevention and Trust & Safety Design

This document specifies target controls for release qualification. The current implementation and verification record is in [Implementation review](18-implementation-status.md).

## Implemented enforcement

The per-site policy chooses local rules, manual review, an HTTP service, a chat-completions model or Jev. The service checks both original posts and edits. Probability cutoffs, actor and network limits, cooldown duration and block terms are editable in the admin. The global account ban covers posting and voting across sites. The per-site actor ban covers that identity only. Each network restriction expires and can be released by the owner. See the [policy and calibration guide](08-auth-security-moderation.md).

## 1. Objectives and Boundaries

This design not only addresses "machine spam comments" but also handles resource consumption, malicious tenants, harassment, threats, doxxing, malicious links, organized reporting, and abuse of moderators. The system objective is to increase the cost of abuse, shorten the exposure time of harm, ensure explainable and appealable resolution, while avoiding treating IP, model score, or single report as factual identity.

Security and content governance boundaries are as follows:

- Turnstile proof indicates that a single interaction passed a challenge, but does not prove content safety, identity authenticity, or user goodwill.
- Rate Limit binding is a coarse-grained signal at the edge, and does not provide global precise counting, billing, or hard budget guarantees.
- LLM/Third-party results are evidence, but do not directly become permanent bans, legal characterization, or high-confidence identity determination.
- Administrators can configure site policies, but the hosting platform retains deployment-level upper limits and kill switches to prevent phishing, spamming, illegal use, and platform resource exhaustion.
- Automatic rejection is only used for inputs with high certainty and low appeal value. those involving context, personal harm, or boundary samples are prioritized for pending/human review.
- This document defines engineering controls, which do not replace local legal advice, law enforcement judgment, or professional crisis response.

## 2. Abuse taxonomy

| Category | Example | Primary Signals | Default Handling Direction |
| --- | --- | --- | --- |
| Automated Spam | Repeated text, SEO links, bulk accounts/guest | velocity, similarity, link reputation, challenge | throttle/challenge/pending/spam |
| Scams and Malicious Links | Phishing, wallet solicitation , malware download | URL canonicalization, domain reputation, content classification | public block/pending, link deactivation, site warning |
| Harassment and Hate | Targeted abuse , tracking, group attacks | report, language model, context, human review | temporary obscuring, restrict actor, human re-evaluation |
| Threats and Self-Harm Risk | Trusted personal threats, suicide/self-harm expressions | high priority report, context, human escalation | immediate restriction and public dissemination, preservation, specialized runbook |
| Doxxing/Privacy Exposure | Phone, address, ID, precise location | PII pattern, report, image EXIF/OCR (if enabled) | quick obscuring, minimal evidence preservation, notify privacy owner |
| Illegal/Highly Restricted Content | CSAM, terrorism materials etc. | user report, hash/provider, professional re-evaluation | fail closed, isolation, prohibit regular reviewers from downloading, legal process |
| Abuse Avoidance | Homoglyphs, zero-width characters, word splitting, image text, language switching | normalization differences, confusable, script/language | risk weighted, pending, rule/model re-evaluation |
| Abuse Reporting | Organized malicious reporting, repeated reporting, retaliation | reporter history, time clustering, target concentration | deduplication/weight reduction, no automatic punishment of content authors |
| Resource and Cost Abuse | AI, upload, search, import, email fan-out | usage reservation, amplification factor, queue age | reject expensive stages, downgrade, pause site |
| Malicious Tenants | Using the platform for phishing/spam notifications, circumventing sender reputation | domain verification, complaints, cross-site content similarity | probation/restrict/suspend/kill switch |
| Internal/Reviewer Abuse | Bulk deletion, sensitive content inspection, selective recovery | action anomaly, sensitive access, appeal overturn | revoke session, double review, investigation |

## 3. Policy ownership and Priority

Apply policies from high to low:

1. **Deployment-level non-overridable security upper limits**: Resource hard cap, prohibited protocol/media type, private network egress, platform suspension, illegal content isolation, log minimization.
2. **Legal/data region policy**: Allowed provider, data transfer, retention and special content flow.
3. **Site policy**: Open/balanced/strict mode, word list, link rules, review threshold, notification preference.
4. **Page policy**: Lock, author mode, allow replies, etc., limited coverage.
5. **Request risk result**: Actor/site reputation, velocity, challenge and current content signals.

Lower-level policies cannot relax higher-level hard limits. Each decision saves deployment/site policy version, input version, standard reason codes and applicable budget results. Policy changes use canary site or shadow evaluation, not directly full replacement.

Recommended pure domain interface:

```ts
interface AbuseEvaluation {
  disposition: 'allow' | 'challenge' | 'throttle' | 'pending' | 'reject' | 'quarantine';
  signals: Array<{ code: string. weight: number. source: string }>;
  obligations: Array<'reserve-budget' | 'disable-links' | 'human-review' | 'notify-safety'>;
  policyVersion: number;
  expiresAt?: string;
}
```

Request handler does not directly modify comment status based on a single score. it executes the disposition and obligations returned by the policy.

## 4. Input Normalization and Anti-Detection

### 4.1 Multi-View Principle

Retain representations for different purposes, and prohibit mixing:

- `source_markdown`: User original semantic content, after line break/encoding validity processing, used for editing and evidence collection.
- `render_ast/safe_html`: Display AST/cleaned HTML, not reversed for review.
- `plain_text`: Text generated from AST, used for search, notification and basic review.
- `risk_text`: Normalized view only for risk control, not displayed to users, and cannot override the original text.
- `url_facts`: For each URL, scheme, host ASCII form, display host, redirect policy and reputation result.

### 4.2 `risk_text` pipeline

1. Reject invalid UTF-8, isolated surrogate (processed by decoder/schema before entering JS) and inputs exceeding code point/byte limits.
2. Record original text hash, then generate NFKC risk control copy. do not perform irreversible NFKC replacement on display content.
3. Fold abnormal whitespace, mark and remove zero-width space, word joiner, bidi override, and other control characters not needed for risk control.
4. Generate Unicode confusable skeleton, detect mixed-script identifiers such as Latin/Cyrillic/Greek and domain homograph.
5. Parse URLs standardly, convert IDNA ASCII host, normalize default port, and normalize percent-encoding. prohibit protocols such as `javascript:`, `data:`, `file:`.
6. Mark repeated characters, word splitting, base64/hex-like payload, inconsistency between display-target of text/link, etc., as evasion signals.
7. Route using language identification to supported rules/models. low confidence or unsupported language cannot be defaulted as safe.

Normalization differences themselves are just signals. Legitimate multi-language names, accessibility controls and code snippets require exception testing to avoid confusable detection becoming discriminatory blocking rules.

### 4.3 Content Complexity Budget

- Set hard upper limits for Markdown byte, code point, AST node, maximum depth, table cell, link, mention, code block and nested citation.
- KaTeX defaults to `trust=false`, strict mode, with limits on macro count/expand depth/input length/rendering time. abnormal escaping becomes plain text, not infinite retries.
- Link preview defaults to not fetching. if supported later, must use dedicated egress/image proxy, caching, response cap and site budget.
- Remote avatars/images default to not being loaded directly by the browser. Prioritize using uploaded objects or versions processed through Blua proxy, re-encoded and without tracking parameters. if proxy is not possible, display text avatars or navigate after click.

## 5. Identity, Reputation and Rate Controls

### 5.1 Signal Hierarchy

Combine the following scopes, where no single dimension is the final judgment:

- deployment, site, page, operation.
- Better Auth actor, guest token family, service credential.
- IP prefix HMAC of limited retention period. IPv4/IPv6 respectively normalized, used with independent pepper according to purpose.
- Coarse-grained user-agent/client version, only as weak signal.
- site/actor age, historical published/pending/spam/appeal results.
- content hash/approximate hash, link host, asset hash, recipient graph.

Do not establish cross-site reversible user profiles. Host platform's cross-site abuse fingerprint required for preventing global attacks must be purpose-limited, short-retained, access-restricted, and separately explained in the privacy statement.

### 5.2 Hierarchical Controls

```text
Cloudflare WAF and bot signals
  -> POP-local Rate Limit binding for burst shedding
  -> application velocity by site actor IP-prefix and operation
  -> Turnstile escalation
  -> durable usage reservation and fan-out cap
  -> content/provider policy
```

- The count for Rate Limit binding is POP-local, lenient, and eventually consistent, suitable for mitigating bursts, not for precise quotas, billing metrics, or "only once" scenarios.
- Login, comment create, upload reservation/finalize, vote, report, OAuth exchange, provider test, import/export use separate buckets, avoiding one action from monopolizing all normal reads.
- NAT users cannot be permanently banned for sharing an IP. after exceeding the IP soft limit, prioritize challenge, then combine with actor/site dimensions.
- IPv6 is not based on individual addresses for long-term reputation. use reviewed prefix granularity and short-term HMAC to prevent easy rotation while controlling false positives.
- When returning 429, provide a stable error code and reasonable `Retry-After`, but do not leak complete thresholds, reputation scores, or ban rules.

### 5.3 Actor Status

```text
normal -> challenged -> throttled -> restricted -> banned
   ^          |             |             |
   +----------+-------------+-------------+--> reviewed restore
```

- `challenged/throttled` typically have expiry; `restricted` can indicate only pending, prohibition of links, or prohibition of notifications.
- `banned` must have reason, scope, actor, policy version, and appeal capability. high certainty bots can use a simplified process.
- Accounts, guest tokens, IP prefixes, and content fingerprints are handled separately, prohibiting the automatic diffusion of banning a shared IP to all actors being permanently banned.

## 6. Exact Usage, Budget and denial-of-wallet

### 6.1 Reservation ledger

Expensive operations are executed before calling external systems or consuming large amounts of storage:

```text
estimate upper-bound units
  -> atomically reserve deployment provider site actor operation window
  -> perform bounded operation
  -> settle actual units and release remainder
  -> timeout recovery expires orphan reservation
```

`usage_reservations` must have stable idempotency key, scope, window, estimated/actual units, status and expiry. D1 is suitable for low to medium concurrency ledger. if hotspots cause single-row contention or require strict global instantaneous upper bounds, introduce sharded Durable Object by budget key. Never use Cache API, Rate Limit binding or ordinary metrics as the final hard-budget source of truth.

### 6.2 Required Budget

| Resource | Unit | Minimum Scope | Behavior on Exhaustion |
| --- | --- | --- | --- |
| Comment/vote/report | accepted attempt, write | deployment/site/actor/IP prefix | challenge, throttle or pending. no retry storm |
| AI/Third-party review | request, input/output unit, estimated cost | deployment/provider/site/day | skip expensive provider, rule + pending. alert |
| Email/push | unique recipient/channel delivery | deployment/provider/site/hour/day | stop new external delivery, retain inbox/diagnostic. no drop comment |
| Queue | planned messages, retry amplification | deployment/site/event type | merge/pause planner, circuit open, retain outbox |
| R2 | reserved/uploaded/retained bytes, Class A/B op | deployment/site/actor | reject reservation before upload. no accept after and drop |
| Search/export/import | scanned rows, bytes, job CPU slice | deployment/site/job | paginate/pause job, save cursor. limit concurrency |
| URL/media proxy | fetch, bytes, transform CPU | deployment/site/host | placeholder/link degradation. no direct browser connection |

### 6.3 Fan-out hard caps

The following are **starting hard cap categories** that must be present during implementation, with specific numbers frozen in M0/M2 via load testing and pilot:

- Number of structured mentions, valid links and attachments per comment.
- Number of unique recipients per event, number of external channels per recipient, and total delivery count per recipient.
- Number of notification-triggering events that each actor/site can create within a sliding window.
- Number of administrator notification targets, site member broadcast counts, and provider test frequency.
- Maximum number of child messages per source event in Queue and total retry count.
- Number of comments, attachments, notifications (import defaults to disallowing historical notifications) and parallel worker counts per import job.

The existing API's 10 links, 8 assets/comment and 100 admin batch can serve as upper bounds, but fan-out caps must be independent; "100 item batch review" cannot accidentally generate 100 x all members x all channels messages.

### 6.4 Kill switches

Deployment-level, provider-level and site-level support:

- Prohibit new comments, allow only pending, enforce Turnstile.
- Prohibit new uploads/transform, read-only existing secure objects.
- Stop AI/Third-party review and switch rules + pending.
- Stop email/push external delivery but retain inbox/outbox.
- Pause Queue consumer for certain event type, stop DLQ automatic replay.
- Pause public content for single site, manage writes or all access.

Kill switch must be strongly typed configuration with expiry/owner/reason, changes written to control audit and security event. Do not rely on temporary code change or deleting Queue to mitigate.


## 7. Turnstile Risk Door Control

- Server-side Siteverify is a mandatory condition. verification of `success`, expected hostname, expected action, and `cdata` when necessary.
- Token length is up to 2048 characters, valid for about 300 seconds, and single-use. failure, expiration, or duplicate tokens require a new challenge.
- Provider network retries use the same `idempotency_key` and have an upper time limit. business `Idempotency-Key` and Turnstile token consumption are separately recorded.
- Challenge action corresponds one-to-one with operation. a `comment-create` token cannot be used for report, login, or upload.
- Test/prod keys, hostnames, and environments are isolated. Turnstile results should not be cached as cross-site long-term credibility.
- Clear paths are required when accessibility fails, provider outage, or privacy extensions block scripts: the site can transition to pending/human review, and shall not silently publish or permanently lock out legitimate users.

## 8. Automatic and Third-Party Auditing

### 8.1 Pipeline

```text
schema and complexity
  -> normalized risk views
  -> identity velocity and site trust
  -> deterministic rules and URL facts
  -> optional challenge
  -> budget reservation
  -> third-party or LLM evidence
  -> versioned policy decision
  -> asynchronous review feedback
```

Each stage outputs standard reason code and auditable summary. High-risk providers do not enter the comment commit uncontrollable long path. synchronous calls have hard timeout, timeout turns pending and is handled by asynchronous job with limited retries.

### 8.2 Provider contract

- Input uses minimal fields, does not send email, IP, token, precise notification target, hidden management notes or irrelevant thread.
- Each provider is configured with purpose, region, data retention/training selection, subprocessor, timeout, maximum request/response and allowed model version.
- Comments are passed in through explicit JSON data fields, system policy is fixed. the model has no tools, URL fetch, database, memory or execution capabilities.
- Output must pass strict schema. unknown label, NaN, out-of-bound score, extra sensitive fields and oversized response are considered provider errors.
- Model output does not directly hard delete, block or send data to law enforcement agencies.
- Cache key includes site, normalized input hash, provider/model, policy/privacy version. does not cross-site share results that could reverse-engineer content.
- Custom HTTP moderation endpoint is only allowed for deployment time or approved configuration targets. multi-tenant self-service arbitrary URL is not open before SSRF spike.

### 8.3 Evaluation

- Establish a versioned annotation set stratified by language, content category, short/long text, confusing samples and quotation context.
- Report precision, recall, false-positive rate, false-negative sample, pending rate, latency and unit cost, cannot only report single accuracy.
- Threshold or model upgrade first shadow, compare human conclusions and appeals overturn. after passing the gate, small proportion canary.
- Human feedback can only be submitted by authorized reviewers. save reviewer and decision version, abnormal reviewer feedback is isolated from the evaluation set.
- Do not automatically use production comments to train third-party models. any training or long-term storage requires separate legal basis, notice and opt-out/contract.

## 9. URLs, Media, and Malicious Links

- Comment links default to `rel="nofollow ugc noopener noreferrer"`. new window must be isolated from opener.
- When displaying Unicode host, ensure the actual href uses normalized URL. for suspicious IDN, display ASCII host or issue a warning, do not create a trusted brand preview for attackers.
- Prohibit automatic retrieval of any Open Graph, favicon, Bark icon, or avatar URL. Allow only through a dedicated egress/image proxy, validate each redirect, limit scheme/port/host/size/type/time, and re-encode images.
- DNS pre-resolution cannot prevent DNS rebinding. When Cloudflare Worker actual connections cannot be reliably pinned to pre-resolved IP, use a fixed host allowlist, Cloudflare Gateway/controlled external egress broker, or disable the custom endpoint.
- External link clicks do not include viewer/comment/token. referrer policy must be at least `strict-origin-when-cross-origin`, and sensitive management pages use `no-referrer`.
- Malicious links that are determined can be checked and retained with text to avoid immediate deletion of the entire comment.

## 10. Upload Anti-abuse

### 10.1 Quarantine flow

```text
reserved -> uploaded_quarantine -> inspected -> transformed -> safe_to_attach
                                  -> rejected -> lifecycle_delete
```

- reservation occupies bytes/object quota before upload, binds site, actor, allows media, maximum bytes, expiry, and one-time token.
- stream simultaneously executes Content-Length (when present) and actual byte cap. magic bytes and full decoder result must both match allowed type.
- Default reject SVG, HTML, XML, PDF, scripts, compressed packages, and other active/container formats. do not allow based on `image/*` declaration.
- For raster, check width, height, total pixels, frame count, decompression ratio, and transform CPU. GIF/animated WebP can be disabled or set to lower limits.
- Clear EXIF/XMP/IPTC, especially GPS, device, and thumbnail. public object priority is re-encoded derivative images, not inline original file.
- Objects before `safe_to_attach` cannot be read via public URL. rejected content returns generic error, not as file detection oracle.
- Independent asset origin returns accurate Content-Type, `X-Content-Type-Options: nosniff`, restricted CSP, content-addressed key, and secure disposition.

### 10.2 Malware/illegal-content provider

If accessing hash/malware/illegal content third-party scanning: only transmit necessary hash/bytes, record provider contract and region. hit enters quarantine instead of regular spam queue. Access to quarantine objects requires special permissions and audit, management UI does not automatically render or download.

## 11. Reporting, Appeals, and Content Handling

### 11.1 Report Model

The reporting endpoint is open to anonymous and logged-in users, but subject to deduplication and rate control based on site, actor/IP prefix, target, and reason. Input includes:

- target type/id, standard reason category, optional limited-length explanation.
- reporter actor or short-term privacy-preserving fingerprint.
- target content version and report timestamp.
- safety-critical flag only triggers priority triage, does not automatically confirm facts.

Reporting does not disclose the reporter's identity to the target. Reviewers only see a summary for disposition. platform safety roles can access more sensitive information according to policy.

### 11.2 State Machine and SLA

```text
open -> triaged -> actioned | dismissed
                   -> appealed -> upheld | reversed | modified
```

Deployers must configure target response times by category: ordinary spam, harassment/doxxing, trusted threat/highly restricted content escalate separately. The system provides queue age, unassigned, overdue and escalation alerts. specific legal time limits are injected by deployment region policy, not hardcoded as a global number.

### 11.3 Disposition Hierarchy

- Deactivate links/attachments, fold or add sensitive notice.
- Temporary public hide, while retaining minimal isolated evidence.
- Comment pending/rejected/deleted, actor restriction/banning, page/site locked.
- Suppress notifications for the notified target, preventing the same content from being disseminated again.
- Site restricted/suspended/terminated.

Each disposition requires reason, scope, expiry, operator, content version, and whether it is appealable. Restoration operations cannot automatically resend historical notifications. restoration of deleted or doxxing content requires additional confirmation.

### 11.4 Appeal

- Comment authors and affected sites can appeal using a short-term, target-restricted token or logged-in identity. guests do not need to provide additional identification.
- Original reviewers cannot unilaterally decide on high-risk appeals against their own actions.
- Appeal reviewers can see necessary context and original reason, but do not default see reporter PII.
- Results are uphold/reverse/modify. reversal updates comment status, actor reputation, moderation feedback, and audit, but does not delete the original decision.
- Monitoring overturn rate according to policy/reviewer/language is used to detect false positives and reviewer bias.

## 12. Malicious Tenant Governance

### 12.1 Site trust lifecycle

```text
unverified -> probation -> active -> restricted -> suspended -> terminated
                      ^          |             |
                      +----------+-------------+--> reviewed restore
```

- **unverified**: Only allowed for local testing/sink provider, no real outbound. prove control over access domain via DNS/HTML challenge.
- **probation**: Low limits on comments, uploads, recipients, AI, and email per day. no custom egress. gradual volume ramp.
- **active**: Raise limits based on historical complaints, bounces, payments/organization verification (if applicable) and security records.
- **restricted**: Read-only/All pending/Stop outbound/Stop uploads can be enabled separately to minimize secondary impact.
- **suspended**: Public and management behavior is restricted according to event policies. controlled export/escalation paths are retained.
- **terminated**: Cleaned up via policy/legal process. minimal suppression and audit records are retained.

Site administrators cannot disable deployment-level malicious link controls, recipient cap, provider reputation, private network egress, and complaint suppression controls.

### 12.2 Outbound reputation

- Hosting services require verification of sender/domain. site identity is clearly visible in email and push. no impersonation of platform or other sites.
- New sites cannot use shared high-reputation senders for unlimited sending. provider/account/domain can be isolated by risk.
- Hard bounce, complaint, blocked bot, invalid webhook immediately enter suppression and are not retried due to Queue replay.
- Cloudflare Email and similar account-level suppression is a shared blast radius: upon hit, write `provider_account + purpose + recipient HMAC` suppression. same logic prohibits cross-provider fallback. identity/recovery email is independent purpose and uses independent account/provider, cannot be isolated solely by different sending domain.
- Cross-site same content, same link host, large number of one-time recipients, and traffic step-up are site risk signals.
- Provide abuse contact, tenant reporting entry, evidence preservation, and site escalation process.

## 13. Auditor and Internal Abuse

- Moderator cannot manage members, provider secret, Origin, export or audit retention. Analyst cannot perform content mutation.
- Viewing doxxing/highly restricted attachments requires explicit "sensitive content access" capability, reason and audit. lists default to being hidden and do not automatically preview.
- Bulk delete/recover, site suspension, owner/MFA reset, full export and audit retention changes require fresh MFA. high-impact actions require approval from a second authorized person.
- Bulk actions first display exact site/filter/count, use async job, and record results item by item. cancellation does not pretend to roll back completed external actions.
- Detect single auditor's action rate, nighttime/new device, concentration on actor, and abnormal high reject/restore and appeal overturn rates.
- During investigation, session can be revoked, permissions can be frozen without deleting the account/evidence. investigators and investigated parties have separated permissions.
- Audit uses append-only writer, sequence/hash chain and independent daily summary. this can only provide tamper evidence, not claim absolute immutability.

## 14. Notification and Mention Abuse Prevention

- mention must reference the current site visible actor ID, and cannot use any email, Discord role, Telegram chat, or Bark device as recipient.
- For each event, deduplicate recipients first, then apply self-reply, mute, unsubscribe, status, and suppression, and finally execute fan-out cap and budget reservation.
- Pending/spam/rejected content is not sent to ordinary recipients. notification planning is only allowed when the status first enters published.
- Templates are separately escaped for Email HTML/text, Discord, Telegram, and Bark. Discord `allowed_mentions` default to empty, prohibiting `@everyone/@here/role`.
- Notification excerpt is limited in length, malicious links can be deactivated. provider test is only sent to verified targets with strict frequency limits.
- Import, backfill, restore, rerender, and audit rule rerun default to `suppressNotifications=true`.
- When a single provider is degraded, circuit open, and fallback cannot be used to resend results of unknown delivery.

## 15. Detection, Response, and Feedback Loop

### 15.1 Security Events

Standard events at least include:

- `abuse.rate-throttled`, `challenge.failed`, `budget.reservation-denied`.
- `comment.high-risk`, `report.safety-critical`, `appeal.reversed`.
- `site.probation-changed`, `site.outbound-suspended`, `provider.circuit-open`.
- `moderator.bulk-action`, `moderator.sensitive-content-viewed`, `policy.changed`.
- `egress.denied`, `asset.quarantined`, `notification.fanout-capped`.

Events only save necessary ID, standard reason, policy version, count, and time. do not include body, full IP, recipient, token, or secret in logs. Investigations requiring content are done via authorized database queries, not copied to observability platform.

### 15.2 Metrics

- accepted/pending/spam/reject/challenge/throttle rate, aggregated by deployment and low-cardinality policy version.
- duplicate/near-duplicate, link risk, normalization delta, unsupported language.
- report-to-comment, unique reporter, brigading score, time-to-triage/time-to-safety.
- appeal rate, overturn rate, reviewer disagreement, policy/model drift.
- Amplification factor and p95/p99 fan-out for accepted comment on AI/Email/R2/Queue.
- site probation/suspension, complaint/bounce, provider reputation and kill switch usage.

High-cardinality dimensions such as site/actor enter controlled access to Analytics Engine/sampling security events, not as ordinary metrics labels.

### 15.3 Safe Response Loop

1. Automatic control only performs reversible challenge/throttle/pending/quarantine.
2. High-priority queue is handled by authorized reviewers, recording reason and minimal summary evidence.
3. Response is synchronized to public visibility, notification suppression, actor/site trust, and usage control.
4. Appeal results reverse update policy evaluation dataset, but not automatically trained or modified thresholds.
5. Weekly check for false positives, missed detections, language bias, cost, and reviewer anomalies. policy changes follow version/canary/rollback.

## 16. Acceptance Requirements

- When the same garbage activity spans multiple IP/POP/site/guest token, the application budget can still limit the total cost of AI, notifications, and R2.
- Unicode confusable, zero-width, bidi, mixed language, and URL encoding corpus will not bypass deterministic URL/length rules, and will not incorrectly modify the original public text.
- 10-fold repeated Queue, state flipping, import and restore do not generate historical notification storms.
- Report brigading does not automatically delete content. doxxing/trusted threats can be masked and preserved with minimal evidence within the target SLA.
- Reviewers cannot view reports, appeals, or sensitive attachments that do not belong to their site/scope. high-risk batch actions and exports require fresh MFA/dual control.
- New hosted tenants cannot call real outbound providers or any custom egress before domain verification/probation is completed.
- When AI/provider budget is exhausted, timeout, and schema failure occur, they are all converted to explicit pending/downgrade, not silently allowed or infinite retries.
- Each automatic/manual disposition can be linked through decision, policy version, security event, and audit, and is not included in log replication of sensitive text.

Specific test cases, release gate, and evidence format are seen in [17-security-verification-plan.md](./17-security-verification-plan.md). Privacy retention and incident response are seen in [16-privacy-compliance-and-incident-response.md](./16-privacy-compliance-and-incident-response.md).
