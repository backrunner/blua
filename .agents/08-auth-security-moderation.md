# Authentication, security and moderation

## Account lifecycle

Set PUBLIC_ORIGIN to the external portal origin and BETTER_AUTH_SECRET to a strong secret. Better Auth uses Drizzle on the control store. Configure GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET together to enable GitHub sign-in. Register the callback at `{PUBLIC_ORIGIN}/api/auth/callback/github`. Login by password is enabled and public password signup is disabled. The operator provisions credentials through a local command. ADMIN_USER_ID is an immutable account ID.

Password sign-in has flood protection in addition to Better Auth's per-IP burst limit (3 attempts per 10 seconds). Failed attempts are counted in three buckets keyed by HMAC, so neither emails nor IP addresses are stored: one email from one network (5 failures per 15 minutes), one network across all emails (20 per hour) and one email across all networks (50 per hour). A tripped network bucket pauses sign-in until its window ends. A tripped email bucket asks for a Turnstile challenge when TURNSTILE_SITE_KEY and TURNSTILE_SECRET are set, and otherwise pauses sign-in. Configure Turnstile so an attacker on another network cannot pause the owner's sign-in. A successful sign-in clears the email-and-network bucket. The portal shows how long to wait. The limits live in apps/api-worker/src/lib/login-guard.ts.

The embed opens /account on the public gateway. Credentials stay in that first-party page. After the user selects Allow this site, /v1/me/connect checks the session, the caller's Origin, the selected site and its active embedding origin. It issues a capability that expires at the earlier of one hour and the underlying session expiry. Each request checks the origin and a live Better Auth session. Signing out of that session invalidates all associated site capabilities. The popup addresses the initiating origin explicitly. The embed checks the sender window, gateway origin and site key. Third-party cookies are unnecessary. Guests receive a time-limited capability when they first post. A host that embeds the widget is trusted with that site's scoped token.

The account page uses its first-party cookie for global personal operations. A site capability can request the erasure of its site profile. Installation-wide erasure requires the first-party identity. Banning a registered account restricts comment writes across site actors while retaining a path to exercise privacy rights.

## Upload and discussion boundaries

The API caps ordinary JSON at 64 KiB. Binary comment uploads allow a 16 MiB image and 64 KiB of comment JSON plus multipart overhead. The legacy JSON path allows an additional base64-encoded PNG of 256 KiB. Avatar uploads are limited to 256 KiB and encrypted archive uploads to 32 MiB. It counts streamed bytes even when the transport omits a length. Avatar readers require a static PNG with dimensions up to 512 × 512, valid checksums and a raster matching its header. The server removes metadata and retains only display chunks. Default account photos are private. A site avatar is publicly readable while a current eligible site profile references it. Replacing or deleting the photo retires its old URL. Comment uploads are checked for raster format and source dimensions. The server encodes a bounded static WebP and strips metadata before storing it. Uploaded comments with images require operator approval. Public reads check the article, thread and comment on every request. An operator rejection removes the image bytes and releases its quota slot. The login gateway explicitly lists supported Better Auth endpoints. Provisioning, profile and deletion routes go through Blua's own access and storage checks.

The author and installation owner have separate mutation paths. Hiding a root withdraws the thread from public reads, replies, votes and the recipient inbox. An author's edit preserves an operator's hold or rejection until review. The public thread remains cacheable, while authorship and viewer votes are retrieved through a separate authenticated request.

## Site policy and disposition

| Setting | Default | Effect |
| --- | --- | --- |
| moderation | rules | Select rules, manual, webhook, llm or jev |
| reviewProbability | 0.50 | Send an external score at or above this value to manual review |
| spamProbability | 0.95 | Store the comment as spam at or above this value |
| blockedTerms | Empty list | NFKC-normalized, case-insensitive matches go to review |
| postsPerMinute / ipPostsPerMinute | 10 / 30 | Count creates by site actor and keyed network fingerprint |
| votesPerMinute | 30 | Bound vote writes by actor |
| cooldownMinutes | 0 | A positive value extends a network limit breach into a timed block |

The operator can publish or reject held items. A visitor sees a pending disposition for a held or spam-classified submission. Source text, internal reason and provider probability stay in authorized storage. Timeouts, authentication errors and invalid score shapes hold the comment.

### TypeSafe decision model

Set TYPESAFE_API_KEY on the API service. TYPESAFE_MODEL selects a model returned by the provider; the default alias is jev-latest. Select jev on the site. Blua sends a single Noul question over the comment text to POST /v1/systemone with a server-side bearer token. The answer's noul field is the probability of a positive spam judgment, in [0,1]. The application applies thresholds, stores the outcome and retains human override. [HTTP API](https://docs.typesafe.ai/api/system-one), [Noul semantics](https://docs.typesafe.ai/primitives/noul), [filter cookbook](https://docs.typesafe.ai/cookbooks/twitch_chat_filter)

For calibration, freeze labeled legitimate, commercial spam and ambiguous data in all three languages. Include relevant product recommendations, quoted spam, unsolicited links and provider failures. Track false positives, spam recall, review volume, tokens and elapsed time separately. Version the model, question and policy. The shipped thresholds are operating defaults; provider contract tests measure software behavior, and model quality requires labeled evaluation.

### Other providers

MODERATION_URL accepts POST JSON with version and comment and returns a numeric spamProbability in [0,1]. MODERATION_KEY is an optional bearer credential. LLM_URL is an operator-selected chat completions endpoint with LLM_MODEL and optional LLM_KEY. Blua requests JSON output and validates the same score shape. The model URL can point at an on-premises service in a private installation. A site administrator cannot submit arbitrary remote URLs through policy JSON.

### Challenge and rate handling

A configured Turnstile pair activates the browser challenge and server verification. Production pairs belong to the intended hostnames. Keep the development test keys confined to development. Blua uses server verification before accepting a new challenged write and treats verifier errors as failures. IP throttling uses a keyed site-specific fingerprint; raw network addresses do not appear in public comment DTOs. The private server uses the connecting socket and canonicalizes IPv4 and IPv6. An operator can list the exact addresses of trusted reverse proxies in `TRUSTED_PROXY_IPS`. Each listed proxy must overwrite `X-Real-IP` with the client address. The portal and the public API use the same resolved address for authentication and comment limits.

Set the site privacy notice URL under Sites. The widget links to the controller’s HTTPS notice alongside account management. Describe optional providers, data destinations, retention and the controller contact in the notice. Authentication sessions omit IP addresses and user agent strings. Authentication rate buckets and comment network keys use scoped keyed digests.

## Release acceptance details

The following requirements guide qualification and future releases. Use the implementation review for the behavior available in this revision.

### Failures and Degradation

| Failure | Default Behavior |
| --- | --- |
| Turnstile 4xx invalid token | Require rechallenge, do not create comment |
| Turnstile timeout/5xx | Limited retries; balanced/strict transitions to pending or return retryable challenge error |
| Sync moderation timeout | Save as pending, queue for async retry |
| AI budget exhausted | Skip AI, use rules + pending policy, send health alert |
| Queue unavailable | Comment transactions retained in outbox, scheduled drain retry |
| Provider long-term failure | Circuit open, stop amplification requests, show integrated degraded |
| FTS unavailable/index delay | Manage search degradation, comment read/write continue |
| Exact AI/Notification/R2 budget exhausted | Reject new expensive reservation; AI rules + pending, notifications retained in inbox/outbox, upload rejected before receiving bytes |
| Egress target cannot prevent DNS rebinding | Custom endpoint/remote media features remain closed, only allow fixed provider host |
| Audit/security event writer fails for high-risk actions | Mutation fail closed; ordinary probes degrade to bounded counting and alert |

### Security and Audit Testing

- Perform IDOR test on each resource ID across sites.
- Markdown/URL/attribute context uses OWASP XSS payload corpus and custom regression samples.
- OAuth state/PKCE/code replay, error opener/source/origin, token family reuse.
- OAuth exact redirect/issuer mix-up; JWT `none`/algorithm confusion, aud/iss/kid/key rotation/clock/replay negative corpus.
- Password sign-up endpoint always rejects in production configuration.
- Privileged TOTP enrollment, backup code at-rest/single-use, 5-minute freshness, cookie cache revoke, MFA reset and break-glass.
- Turnstile missing/invalid/expired/duplicate/action mismatch/hostname mismatch/timeout.
- Rate limiting tested across IPv4/IPv6/NAT/multiple sites dimensions, does not trust forged forwarded headers.
- Moderation provider schema error, 429, 5xx, timeout, malicious prompt, long input, budget exhausted.
- Unicode confusable/zero-width/bidi/mixed script/multilingual misclassification, malicious IDN/percent-encoded URL.
- Report brigading, appeal reviewer conflict, sensitive evidence access and auditor batch anomalies.
- Envelope key rotation, error AAD, old key reading and log redaction.
- Queue/event replay does not result in repeated notifications or repeated state flipping.
- Perform dependency scanning, secret scanning, SAST and manual threat review for each release candidate.
