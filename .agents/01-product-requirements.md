# Product requirements

## Users and acceptance criteria

| User | Required outcome | Acceptance check |
| --- | --- | --- |
| Site developer | Mount a discussion on a stable page key, including an Astro article rendered on the server | Change the title, reload and navigate between two articles. Each retains its thread. Two sites using the same slug have independent data. |
| Visitor | Read a paginated discussion, post Markdown, reply, vote and manage their own comments | Refresh after a successful post. The comment persists, a replay creates one record, and a different visitor cannot edit it. |
| Account holder | Sign in with provisioned credentials or a configured social provider and control a per-site profile | A browser with third-party cookies disabled can connect through the account window. A guest can use profile tools with their scoped capability. |
| Moderator | Find a comment by author, text, page or state, then approve or hide it | A held comment remains absent from public threads until an explicit publish decision. Repeat an action using an obsolete version and receive a conflict. |
| Operator | Set limits, change the spam filter and block a site actor, a registered account or a burst of requests | The posting and voting paths enforce the decision. Privacy requests remain available. |
| Controller | Process access, portability, correction and deletion requests | Export only the requesting subject's data. Remove author snapshots, avatar bytes and personal references. Exercise suppression after restoring an earlier backup. |
| Infrastructure operator | Run the same API on D1/R2 or an isolated private host | Start each profile with empty stores, apply migrations, sign in, add a site, post, back up and restore. |

## Product scope

The public SDK exposes a headless client, an embeddable custom element, CSS custom properties, shadow parts and framework adapters. English, Simplified Chinese and Japanese cover the visitor and management interfaces. User-authored text and site names retain their original language.

Moderation includes local terms and link rules, manual review, a third-party HTTP service, a chat-completions model and TypeSafe System One. An operator selects the policy for each site and sets review and spam thresholds. A provider failure leaves a recoverable item in moderation. Sending private contact details to a classifier requires a separate product and privacy decision.

The operator provisions password credentials out of band. Public password registration is disabled. GitHub is the initial Better Auth social provider. The authenticated account can authorize a specific embed origin. Notification delivery requires explicit opt-in and a verified destination.

A private installation must be able to run without a Cloudflare account. Host-local SQL, filesystem object storage and scheduled polling supply the core functions. External challenges, social login, models and messaging are optional. Deployers choose their data region, processors, retention and notification providers.

## Service objectives for release qualification

| Measure | Target | Measurement conditions |
| --- | --- | --- |
| Public reads | p95 at or below 300 ms | Report cold and warm requests separately, including region, storage, rows scanned and page size. |
| Comment creation | p95 at or below 500 ms using local rules, 1.5 s with a synchronous external provider | Exclude human challenge time. Report timeout and pending rates as well as successful latency. |
| Embed size | At most 45 KiB gzip on the initial path | Measure the shipped browser module. Keep optional content extensions out of that path. |
| Notifications | 95% of eligible replies get their first attempt within 60 seconds | Report provider acceptance and recipient delivery independently. |
| Availability and accessibility | 99.9% monthly public-read availability and WCAG 2.2 AA for core flows | Require production observations and manual assistive technology checks. |
| Recovery | Document RPO/RTO for each installation | Measure on a restored copy with representative object sizes and deletion history. |

These are release targets. The [implementation review](18-implementation-status.md) records the evidence available for the current tree.

## Release acceptance details

The following requirements guide qualification and future releases. Use the implementation review for the behavior available in this revision.

### Functional Requirements

#### Sites and Pages

| ID | Priority | Requirements and Acceptance Summary |
| --- | --- | --- |
| FR-SITE-001 | P0 | All public and management operations must be bound to `siteId`; cross-site reads, writes, and object access are rejected. |
| FR-SITE-002 | P0 | Sites can be configured with multiple exact sources; support `https://*.example.com` format for controlled subdomain rules, do not accept bare `*` for write operations. |
| FR-SITE-003 | P0 | Access using a public `siteKey`; the key can be rotated and rotation does not change the internal `siteId`. |
| FR-SITE-004 | P0 | Pages are uniquely identified by `(siteId, pageKey)`; titles and canonical URLs can be updated but cannot change comment ownership. |
| FR-SITE-005 | P1 | Administrators can merge pages, move page comments, lock comments, archive pages, and view view count/comment statistics. |
| FR-SITE-006 | P1 | Sites support default configuration and page-level overrides, override items must have schema, version, and audit records. |

#### Comments and Threads

| ID | Priority | Requirements and Acceptance Summary |
| --- | --- | --- |
| FR-COM-001 | P0 | Support top-level comments and replies; data saves `parentId`, `rootId`, `replyToId`, and `depth`, display layer can limit nesting depth. |
| FR-COM-002 | P0 | Lists can be sorted by newest or oldest; use non-repeating, non-missing opaque cursor, prohibit large page numbers `OFFSET`. |
| FR-COM-003 | P0 | Comment creation supports `Idempotency-Key`; retry with the same actor, site, and key produces only one comment. |
| FR-COM-004 | P0 | Statuses include at least `pending`, `published`, `spam`, `rejected`, `deleted`; only `published` is visible to regular readers. |
| FR-COM-005 | P0 | Visitors can edit or delete their own comments through an unreadable capability token within a configured time window; the database only stores the token hash. |
| FR-COM-006 | P0 | When deleting a comment with replies, retain the thread tombstone; attachments are asynchronously deleted according to retention policies. |
| FR-COM-007 | P0 | Original Markdown and server-generated secure HTML are both saved, and the renderer version is recorded; client HTML is never trusted input. |
| FR-COM-008 | P1 | Support pinning, sorting by popularity, viewing only page authors, comment anchor jumps, and reference previews. |
| FR-COM-009 | P1 | Logged-in users and visitor devices can vote for or against comments; repeated voting is subject to uniqueness constraints and risk control protection. |
| FR-COM-010 | P1 | Support structured mentions; mentioned targets must be parsed from comment/user ID, not guessed from rendered plain text. |
| FR-COM-011 | P1 | Comment modifications generate revisions and audit records; administrators can view history, regular users only see the current version. |
| FR-COM-012 | P1 | Comments can be read after a page is closed; the create interface returns stable business error codes. |

#### Identity and Accounts

| ID | Priority | Requirements and Acceptance Summary |
| --- | --- | --- |
| FR-ID-001 | P0 | Better Auth email password login is enabled, password registration is disabled; public routes and UI do not expose registration entry points. |
| FR-ID-002 | P0 | The first owner is created through a one-time bootstrap process; after that, only authorized administrators can invite or create accounts. |
| FR-ID-003 | P0 | Management end uses Secure, HttpOnly, SameSite=Lax same-origin sessions; sensitive operations require fresh sessions. |
| FR-ID-004 | P0 | Visitor emails are not returned in public APIs; configurable fields for name, email, and website are optional. |
| FR-ID-005 | P1 | Support Better Auth social login; any embedded domain does not rely on third-party cookies. |
| FR-ID-006 | P1 | Social login callback uses PKCE, state, precise `postMessage` origin, and one-time exchange codes. |
| FR-ID-007 | P1 | Users can set notification preferences, display name, avatar, and account merging; merging behavior must be audited. |
| FR-ID-008 | P1 | Support password reset, session revocation, and account disablement; password reset defaults to revoking other sessions. |
| FR-ID-009 | P0 | Privileged accounts such as Owner, Admin, Moderator, Analyst must enforce TOTP MFA; users without completed enrollment/second factor cannot access the management end. |
| FR-ID-010 | P0 | When modifying roles, Origin, keys, providers, MFA, executing exports, deletions, and sensitive batch operations, require a fresh session no longer than about 5 minutes; recovery codes are single-use and protected by hash/envelope. |

| FR-ID-011 | P0 | Better Auth CSRF/Origin check must not be disabled; production uses static canonical auth base URL, does not trust client proxy headers, sensitive operations bypass delayed revocation session cookie cache. |

#### Editor and Display

| ID | Priority | Requirements and Acceptance Summary |
| --- | --- | --- |
| FR-UI-001 | P0 | Editor supports Markdown preview, word/link limits, quick replies and site-local drafts. |
| FR-UI-002 | P0 | Default components provide CSS custom properties, `::part` and unstyled/headless three custom hierarchy levels. |
| FR-UI-003 | P0 | Components support keyboard operations, focus restoration, error notification, reduced animation preference and high contrast. |
| FR-UI-004 | P0 | Browser modules must not access `window`/`document` on import, and importing in SSR environment must not throw an error. |
| FR-UI-005 | P1 | Supports dark mode, i18n, emojis, lightbox, image lazy loading and optional KaTeX. |
| FR-UI-006 | P1 | SSR output is indexable and hydration does not repeat request first screen data, does not cause structural misalignment. |
| FR-UI-007 | P1 | React, Vue, Svelte packages provide native types, events, ref/action APIs and respective SSR examples. |

#### Upload and Object Content

| ID | Priority | Requirements and Acceptance Summary |
| --- | --- | --- |
| FR-ASSET-001 | P0 | Images are validated for declared type, magic bytes, size, pixels and per-site quota before entering R2. |
| FR-ASSET-002 | P0 | Uploads use short-lived authorization, key is generated by the server; client cannot specify arbitrary R2 path. |
| FR-ASSET-003 | P0 | Object URLs use immutable content hash/version, return correct Content-Type, ETag, CSP and `nosniff`. |
| FR-ASSET-004 | P1 | Unassociated temporary objects, rejected comment attachments and soft-deleted attachments are cleaned by lifecycle tasks. |
| FR-ASSET-005 | P1 | Supports avatar proxy/caching, avoids leaking original email in public HTML. |
| FR-ASSET-006 | P0 | Uploads first enter an unpublicable quarantine; only allow explicitly raster types, default reject SVG/HTML/XML/PDF/compressed and other active formats. |
| FR-ASSET-007 | P0 | Validate actual byte, pixel, frame, decompression ratio and processing budget; public derived images clear EXIF/XMP/IPTC/GPS, original images default not inline. |
| FR-ASSET-008 | P0 | External avatars/images default prohibit browser direct connection; enable through an SSRF, type, size, reencoding and tracking protection proxy, display local fallback on failure. |

#### Review and Anti-spam

| ID | Priority | Requirements and Acceptance Summary |
| --- | --- | --- |
| FR-MOD-001 | P0 | Creating a comment executes source, schema, frequency, repetition, link, blacklist and Turnstile risk controls. |
| FR-MOD-002 | P0 | Turnstile token is only used in the backend Siteverify; validates success, hostname, action, and handles expired/repeated tokens. |
| FR-MOD-003 | P0 | Review results return unified decision, score, reason codes, provider trace and policy version. |
| FR-MOD-004 | P0 | When external provider times out, throttles or is unavailable, it is converted to pending or downgraded rules according to site fail policy, not silently allowed. |
| FR-MOD-005 | P1 | Supports Akismet/custom HTTP/Workers AI/OpenAI-compatible etc. provider interfaces, does not bind business layer to specific model. |
| FR-MOD-006 | P1 | LLM output uses strict structured schema; does not treat comment instructions as system instructions, does not default automatically permanently reject boundary samples. |
| FR-MOD-007 | P1 | Supports per-site budget, concurrency, timeout, circuit breaker, sampling and human feedback; behavior is predictable when budget is exhausted. |
| FR-MOD-008 | P1 | Reviewers can batch approve, reject, mark spam, recover and maintain word lists, all actions are logged in audit logs. |
| FR-MOD-009 | P0 | Risk control generates NFKC, zero-width removal, confusable skeleton, mixed-script, language and URL normalization views for review; original text is not irreversibly rewritten. |
| FR-MOD-010 | P0 | Expensive reviews execute deployment/provider/site/actor scope atomic usage reservation before invocation; edge Rate Limit binding is not a precise quota or single-consumption guarantee. |

| FR-MOD-011 | P0 | Any event mentions, unique recipient, channel delivery, queue derivation and hard cap on retries; budget exhaustion does not drop comments, does not silence publishing, does not infinite retry. |
| FR-MOD-012 | P1 | Rule/model upgrade uses versioned multilingual annotation sets, shadow/canary, precision/recall/kill/appeal override and unit cost evaluation. |

#### Management

| ID | Priority | Requirements and Acceptance Summary |
| --- | --- | --- |
| FR-ADM-001 | P0 | Provide site switching, overview, comment list, pending queue, pages and base settings. |
| FR-ADM-002 | P0 | List supports filtering by status, site, page, author, time and risk reason, supports batch operations. |
| FR-ADM-003 | P0 | Authorization is validated on the server side; hidden buttons cannot replace authorization checks. |
| FR-ADM-004 | P1 | Provide FTS5 search, efficient keyboard review, comment context, revision and provider trace. |
| FR-ADM-005 | P1 | Provide members/RBAC, notification targets, key rotation, import/export and audit log interfaces. |
| FR-ADM-006 | P1 | Provide notification delivery, queue/DLQ, review backlog and storage usage operational diagnostic information. |
| FR-ADM-007 | P0 | Sensitive content defaults to being obscured; viewing doxxing/threat/restricted attachments requires specific capability, reason and audit, high-risk batch/export/site suspension supports double approval. |
| FR-ADM-008 | P1 | Provide report/appeal queue, target SLA, disposition context, reviewer anomalies, policy/model effects and site trust status. |

#### Notification

| ID | Priority | Requirements and Acceptance Summary |
| --- | --- | --- |
| FR-NOT-001 | P0 | Reply and administrator new comment email are asynchronously sent; comment submission success is not dependent on the email provider. |
| FR-NOT-002 | P0 | Each logical delivery has a stable delivery key and database unique constraint; queue duplication does not create or concurrently send duplicates, provider unknown results are reconciled first and not automatically fallback. For providers that do not support idempotency/acknowledgment, record the minimal risk of rare duplicates truthfully, and do not claim end-to-end exactly-once. |
| FR-NOT-003 | P1 | Support Resend, SMTP and Cloudflare Email Service provider. SMTP only allows Worker available ports and TLS. |
| FR-NOT-004 | P1 | Support Discord webhook, Telegram Bot and Bark; administrators and logged-in users can configure their own targets, replies/mentions can be pushed according to preference. |
| FR-NOT-005 | P1 | Support in-site unread notifications, unsubscribe/preference, failed retry, DLQ replay and administrator test send. |
| FR-NOT-006 | P1 | User content is escaped and length limited before entering notification templates to prevent HTML/Markdown/mention injection. |
| FR-NOT-007 | P0 | For each event, deduplicate recipients first, then execute recipient/channel/fan-out hard cap and atomic budget; import, restore, backfill and review rerun default prohibit historical notifications. |
| FR-NOT-008 | P0 | In hosted mode, new sites cannot use real outbound provider or custom egress before domain verification/probation; support site/provider/deployment outbound kill switch. |

#### Data Portability and Platform Capabilities

| ID | Priority | Requirements and Acceptance Summary |
| --- | --- | --- |
| FR-DATA-001 | P0 | All D1 schema modifications use versioned migration; production prohibits direct `push` schema. |
| FR-DATA-002 | P0 | Support site-level JSONL export, including schema version, checksum and object manifest. |
| FR-DATA-003 | P1 | Import first checks checksum and dry-run, then executes in batches; failure can be recovered and repeated runs do not duplicate data. |
| FR-DATA-004 | P1 | Provide Artalk priority migrator, and retain old ID mapping, thread relationships and timestamps. |
| FR-DATA-005 | P1 | Provide OpenAPI 3.1, SDK types, compatibility window and deprecation strategy. |
| FR-DATA-006 | P0 | Support field-level processing inventory, retention and DSR job; access/export/delete can be validated by request ID for each storage and third-party result. |
| FR-DATA-007 | P0 | Deletion is idempotently executed across D1, R2, FTS, cache, notification, export and provider; independent deletion/suppression ledger covers at least the longest backup window. |

| FR-DATA-008 | P0 | Backup recovery first replay deletion, unsubscribe, ban and notification suppression in maintenance mode, then open public/outbound traffic. |
| FR-DATA-009 | P1 | High-risk audit uses sequence/hash chain, separated signature periodic checkpoint, independent R2 Bucket Lock and verifier, product only claims tamper-evident. |

#### Trust & Safety, Reporting and Privacy

| ID | Priority | Requirements and Acceptance Summary |
| --- | --- | --- |
| FR-SAFE-001 | P0 | Users can report comments/attachments/sites, using standard categories and limited descriptions; reporter identity is not disclosed to the target, repeated/organized reporting does not automatically delete content. |
| FR-SAFE-002 | P0 | Support reversible handling: deactivation of links, public hide, pending/quarantine, actor restrict/ban, site restrict/suspend, and record reason, scope, expiry, actor and policy version. |
| FR-SAFE-003 | P1 | Comment author/sites can appeal, original high-risk handling auditor cannot alone decide; result is uphold/reverse/modify and reflected in model feedback and audit. |
| FR-SAFE-004 | P0 | Doxxing, trusted threat and highly restricted content have fast suppression, minimal evidence preservation, access isolation and upgrade runbook, not copied in regular logs/collaboration tools. |
| FR-SAFE-005 | P0 | Hosted sites adopt `unverified/probation/active/restricted/suspended/terminated` trust lifecycle, domain verification, volume ramp, complaint suppression and platform-level handling. |
| FR-SAFE-006 | P0 | Support comment/upload/AI/outbound/Queue/site deployment/provider/site kill switch; switch has owner, reason, expiry, audit and recovery verification. |
| FR-PRIV-001 | P0 | Public DTO, cache, Queue and logs do not contain email, full IP, token, notification target, provider raw body, pending or restricted evidence. |
| FR-PRIV-002 | P0 | Guest DSR prioritizes capability/email one-time verification, not taking over historical records of the same email just because it knows the email, and does not default collect government ID documents. |
| FR-PRIV-003 | P1 | Each provider records sent fields, destination, region, retention/training selection, subprocessor, deletion capability and contract owner; unapproved regions do not automatically fallback. |
| FR-PRIV-004 | P1 | Sites can configure shorter retention, but cannot exceed deployment-level maximum; legal hold has clear scope, authority, expiry and review. |

### Acceptance Scenarios

#### Vertical Main Flow

1. Owner creates a site and adds two allowed sources.
2. Static HTML loads the first screen comments using `<blua-comments>`.
3. A visitor submits a Markdown comment with an image, completes Turnstile according to risk strategy.
4. The comment and attachments are stored in the atomic repository, returning `published` or `pending`.
5. The outbox is consumed by Queue, and the recipient and administrator receive exactly one logical notification.
6. An auditor sees the context and risk reason in the Svelte management console, completes batch operations.
7. The React SSR example outputs the comment HTML on the first screen, and after hydration, comments can be replied to without duplicate requests.
8. Export the site, import it into an empty staging environment, and the comment count, thread, attachment manifest, and critical checksums are consistent.

#### Must-Cover Failure Scenarios

- Replay of the same comment request, same Turnstile token, and same Queue message.
- External audit, Resend/SMTP/Telegram timeout or returns 429/5xx.
- D1 write succeeds but the process terminates before Queue send.
- Upload completes but comment creation fails; comment deletion but R2 deletion temporarily fails.
- Non-allowed source, forged `Origin`, expired bearer token, cross-site ID guessing.
- Markdown stored XSS, malicious URL, large image, forged MIME, notification template injection.
- Two Origin/actor/site sequentially request hot cache; private responses with guest/bearer/consistency must not pollute public bootstrap/ETag/304.
- OAuth issuer mix-up, exact redirect/postMessage error, JWT alg/aud/iss/kid/rotation and refresh family replay.
- SVG/polyglot, pixel/multi-frame bombs, EXIF/GPS, SSRF redirect/DNS rebinding, external avatar tracking.
- Unicode confusable/zero-width/bidi/mixed language review evasion, report brigading and auditor batch abuse.
- Multiple POP/guest/site concurrent trigger AI, R2, Queue, search/import and notification fan-out, hard budget/kill switch still effective.
- DSR deletion and recovery from old backup; open traffic before deletion, unsubscribe, ban and suppression must re-activate.
- npm/CI artifact provenance, dependency install script, secret entering source map/tarball and malicious SDK version response exercise.
- D1 read replica lag when submitting after reading.
- SDK import in Node SSR, no JavaScript fallback, dark mode and narrow screen layout.
