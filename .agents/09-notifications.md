# Reply notification delivery

The personal inbox includes published replies addressed to the current site actor, including guests. A reply addresses its explicit `replyToId` when set, otherwise its structural parent. Self-replies are omitted. In **Account settings → Replies to me**, readers can open the article, page through the inbox and mark a reply as read. The API checks the visibility of the page, root and addressed comment when listing or recording a read.

External delivery additionally requires an active recipient with per-site notifications enabled and a verified account email. The dispatcher checks current visibility, site status, account restrictions and active article origins before sending.

| Transport | Operator settings | Delivery API |
| --- | --- | --- |
| Cloudflare Email Sending | MAIL_PROVIDER=cloudflare, MAIL_FROM, Jobs Worker EMAIL send_email binding | `env.EMAIL.send({from,to,subject,text})` using an onboarded sender domain. [Workers API](https://developers.cloudflare.com/email-service/api/send-emails/workers-api/), [binding configuration](https://developers.cloudflare.com/email-service/configuration/send-bindings/) |
| Resend | MAIL_PROVIDER=resend, MAIL_FROM, RESEND_API_KEY | POST /emails with the reply ID as an idempotency key. [Resend API](https://resend.com/docs/api-reference/emails/send-email) |
| SMTP | MAIL_PROVIDER=smtp, MAIL_FROM, SMTP_HOST, SMTP_PORT, optional SMTP_USER and SMTP_PASSWORD | Worker TCP transport uses implicit TLS, conventionally port 465. Node supports implicit TLS on 465 and mandatory STARTTLS on submission ports. |
| Telegram | TELEGRAM_BOT_TOKEN and a paired chat ID | sendMessage with link previews disabled. [Bot API](https://core.telegram.org/bots/api#sendmessage) |
| Discord | DISCORD_BOT_TOKEN and a paired Discord user ID | Create a DM channel and post a message with mentions disabled. [Discord DM resource](https://discord.com/developers/docs/resources/user#create-dm) |
| Bark | BARK_ORIGIN and a paired device key | POST /push to the operator-selected server. [Bark](https://github.com/Finb/Bark) |

For push, set NOTIFICATION_ROUTES to a server-side JSON map from Better Auth user IDs to operator-verified destinations. For example, a mapping can contain telegram, discord and bark keys for a single user. Protect this mapping as a secret and remove withdrawn destinations. Omitting all provider settings keeps delivery local and silent. A fully private installation can use its own SMTP and Bark servers.

## Scheduling and recovery

The comment transaction persists an outbox record. A short scheduled poll claims up to 25 due records with a three-minute lease. Failed work becomes eligible after backoff. After eight unsuccessful attempts it enters failed state. A per-channel lease allows independent delivery and retries when another transport fails. A receipt keyed by comment ID and channel suppresses repeat sends of acknowledged work. A crash between the provider's acceptance and the receipt write can duplicate a notification on transports without receiver-side idempotency.

Inspect outbox status, available_at and attempt_count. Repair a configuration or destination before requeuing failed work. Check provider state before redriving an ambiguous delivery. Keep credentials, device keys, rendered message bodies and recipient lists out of logs. Test fixture acceptance, live provider acceptance and delivery to the recipient are distinct evidence.

## Release acceptance details

The following requirements guide qualification and future releases. Use the implementation review for the behavior available in this revision.

### Deliverability and Compliance

- Each sending domain is configured with SPF, DKIM, and DMARC; alignment is verified before go-live.
- From uses verified domains; Reply-To does not directly use unverified guest email addresses.
- Monitor hard bounce, complaint, suppression, block, and continuous 4xx.
- Do not perform automatic testing on non-existent/placeholder addresses.
- Comment notifications are transactional and cannot be reused for marketing mass mailing.
- Hosting platforms perform domain verification, probation, volume ramp, recipient entropy/traffic step monitoring, and site/provider/deployment outbound kill switch for new sites.
- Complaint, hard bounce, blocked/invalid target immediately write purpose-scoped suppression; Queue replay, provider switch, and restore must all be reapplied.
- If provider suppression is wider than Blua's purpose scope, it must be truthfully displayed in capability/operational documentation; necessary identity emails use independent suppression/account boundaries and cannot guarantee that a message in the same account can bypass provider suppression.
- Emails clearly state the site origin and triggering reason, and provide a notification preference entry.
- Administrators can configure templates in 1.0 to only allow restricted text/tokens, and do not accept any scripts or unsafe HTML.

### Testing

- Planner recipient/preference/auto-reply/status flip combination table test.
- Same event and repeated Queue message create only one delivery.
- Success, 429, 5xx, timeout, invalid auth, unknown result contract test for each provider.
- Cloudflare Email all `E_*` categories, single recipient, sender/destination binding limit, daily/rate circuit, and attachment closure test.
- Cloudflare lifecycle event repeated/unordered/unknown message/schema, deferred not double send, bounce/complaint not fallback, and dedicated Queue/DLQ no PII persistence test.
- New sending domain preview default value detection and closure; GraphQL aggregation query does not select recipient/subject, individual query permissions/audit/break-glass test.
- SMTP 465/587 tested on real test server in staging to verify TLS and CRLF protection; readable diagnosis when port 25 is rejected.
- Discord mention injection, Telegram parse escaping, Bark SSRF/redirect test.
- DNS rebinding, IPv4/IPv6 confusion, per-hop redirect, response bomb for Bark/custom endpoint; verify feature disabled when actual target cannot be constrained.
- HTML/text email snapshot, link validation, no secret/PII snapshot.
- DLQ replay, credential repair, provider fallback, and lease expiry test.
- Repeated status/import/restore/backfill do not send historical notifications; maximum mention/admin target/channel fan-out cap and persistent budget still effective.
- New site unverified/probation, complaint suppression, site/provider/global kill switch and no re-sending during recovery exercise.
- Notification load test does not send to real users, uses sandbox/sink provider.
