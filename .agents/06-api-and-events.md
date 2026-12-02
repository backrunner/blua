# HTTP API and events

To attach one image, send a `multipart/mixed` body using form-data part dispositions. Include `comment` (the JSON comment without an image field), `image` (binary JPEG, PNG or WebP) and `description` (one to 160 characters). The existing JSON `image.png` and `image.description` fields accept legacy PNG inputs up to 256 KiB and 512 × 512 pixels. The comment and its image enter the review queue before publication. A site can set `imagesPerSite` to zero to disable new uploads. It defaults to 1,024 images. Binary sources are limited to 16 MiB, 50 megapixels and 12,000 pixels per side. New attachments are stored as still WebP up to 1,600 pixels on the long side and 768 KiB. The quota is checked in the same transaction as the comment.

The public comment contracts and management operation catalog are available at `/openapi.json` and in apps/api-worker/openapi/openapi.json. All paths below are relative to the installation's public origin. The management routes require the designated owner's Better Auth session.

| Method and path | Semantics |
| --- | --- |
| GET /v1/sites/{site}/bootstrap?pageKey=... | Public site, page and first thread page. Supports If-None-Match. |
| GET /v1/sites/{site}/comments | Page through roots using pageKey, sort and cursor. |
| GET /v1/sites/{site}/comments/{id}/replies | Page through replies using the returned cursor. |
| POST /v1/sites/{site}/comments | Requires a UUID Idempotency-Key. Supports parentId, replyToId, Markdown, guest display name, client and challenge. |
| PATCH / DELETE /v1/sites/{site}/comments/{id} | Author capability, edit window and version checks. Deletes preserve needed ancestors. |
| PUT / DELETE /v1/sites/{site}/comments/{id}/vote | Set, switch or remove a vote for the scoped actor. |
| GET / PATCH /v1/sites/{site}/account | Read or correct a site profile and notification preference. |
| PUT /v1/sites/{site}/account/avatar | Raw PNG, at most 512 × 512 pixels and 256 KiB. Returns a managed key. |
| GET /v1/sites/{site}/account/export | Download the requester's site profile, authored comments and votes. |
| POST /v1/sites/{site}/account/erasure | Create or retrieve a pending site erasure ticket. Returns 202. |
| GET /v1/sites/{site}/comments/{id}/image | Return the stored WebP or legacy PNG while the article, thread and comment are public. |
| GET /v1/admin/comments/{id}/image | Open the stored WebP or legacy PNG for private review under the owner's session. |
| DELETE /v1/sites/{site}/account/session | Revoke the current embed token. |
| GET /v1/me, /v1/me/export | First-party session summary or cross-site personal export. |
| POST /v1/me/connect, /v1/me/erasure | Consent to a site capability or request full account erasure. |
| GET /v1/sites/{site}/account/replies | Return up to 20 visible replies addressed to the active site actor. The signed cursor is bound to that recipient. |
| PUT /v1/sites/{site}/account/replies/{id}/read | Mark a received reply as read. Repeating this operation preserves its original read time. |
| POST /v1/sites/{site}/account/comment-state | Return the caller’s authorship and vote for up to 80 displayed comment IDs. |
| PUT / DELETE /v1/me/avatar | Replace or remove the private default profile image in the first-party session. |
| DELETE /v1/sites/{site}/account/avatar | Unlink a site avatar from the profile and its comments and remove its object. |
| GET /v1/avatars/{key} | Serve a currently referenced avatar as image/png. |
| GET / POST /v1/admin/sites | List sites or provision a site with exact origins. |
| PUT /v1/admin/sites/{key}/policy | Validate and replace site limits, filter, thresholds and rules. |
| GET /v1/admin/comments | Filter by site, q, status and before. The result includes a next cursor. |
| PATCH /v1/admin/comments/{id} | Change moderation status using the displayed version. |
| PUT /v1/admin/actors/{id}/status | Block or unblock the site actor. |
| GET /v1/admin/accounts, PUT /v1/admin/accounts/{id}/ban | Find a provisioned account by email and manage its installation-wide posting restriction. |
| GET /v1/admin/blocks, DELETE /v1/admin/blocks/{scope} | Inspect and release active network cooldowns. |
| GET /v1/admin/erasure, POST /v1/admin/erasure/{id}/complete | Review and fulfill a subject request. |
| GET / POST /v1/admin/backups, GET /v1/admin/backups/{id} | List, create and download encrypted archives. |
| POST /v1/admin/restore | Upload an authenticated archive to an empty maintenance instance. |
| GET /health/live, /v1/health/storage | Runtime liveness and control/data readiness. |

## Comment creation example

```json
{
  "page": {"key":"articles/first-post","title":"First post"},
  "content": {"format":"markdown","value":"Thanks for the example."},
  "author": {"displayName":"Reader"},
  "client": {"sdkVersion":"1"}
}
```

The first accepted guest write can return a guestToken. Supply it in Blua-Guest-Token on subsequent personal operations. Browser writes use an active origin. Check disposition before announcing publication. A private pending response acknowledges receipt. Search and moderation never rely on the public feed.

## Delivery contract

Outbox entries contain versioned event types, site ID, aggregate ID, timestamps and request correlation. Worker cron and private polling claim due entries, re-read allowed recipient state and record progress. Retry transient failures with backoff. The separate queue health probe accepts its own strict event type. Provider secrets, email addresses and comment bodies stay out of queue envelopes.

The author-only GET /v1/sites/{siteKey}/comments/{id}/source returns Markdown and its revision. The origin replacement operation PUT /v1/admin/sites/{key}/origins accepts the complete list. Removing an origin prevents embedded access on that host, including previously issued capabilities used by its browser.

## Release acceptance details

The following requirements guide qualification and future releases. Use the implementation review for the behavior available in this revision.

### Idempotency and Concurrency

#### Idempotency

- Create comment, upload finalize, batch review, import create and notification test send use `Idempotency-Key`.
- scope is site + actor + operation; default retention is 24 hours.
- request body uses standardized JSON hash; same key with different body returns 409.
- Store full small response or resource ID + reconstructible response.

#### Optimistic Concurrency

- PATCH requests with `If-Match`/entity version.
- Version mismatch returns `409 version_conflict` and current version, does not perform silent last-write-wins.
- Batch commands return results item by item, cannot implicitly roll back successful external side effects due to one item failure.

### OpenAPI and SDK Release

CI Process:

1. Generate deterministic `openapi.json` from route schema.
2. Lint OpenAPI, check operationId uniqueness, error responses, security scheme, and examples.
3. Run breaking-change detection against the previous release.
4. Generate base transport types, but retain hand-written higher-level SDK API.
5. Run generated client contract suite on local Worker.
6. SDK release notes list the minimum server API version and deprecated items.

Server-side deprecated fields are retained for at least two minor releases or 90 days, whichever is longer; security issues may be shortened but must include a migration note upon release.
