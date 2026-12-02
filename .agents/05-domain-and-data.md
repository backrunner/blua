# Domain and storage

| Group | Tables | Identity and lifecycle |
| --- | --- | --- |
| Tenancy | sites, site_origins, shard_assignments | Unique public site key and exact active origins. Policy JSON has validated defaults. |
| First-party identity | auth_users, auth_accounts, auth_sessions, auth_verifications, auth_rate_limits | Better Auth models live in the control store. Password hashes and session tokens are privileged data. |
| Discussion | pages, comments | Unique (site_id, page_key). Parent and root IDs preserve the tree. Author snapshots and renderer output are stored with the comment. |
| Site identities | site_actors, guest_sessions | One registered site actor per (site_id, user_id). Random capabilities are looked up by digest and carry expiry and origin scope. |
| Votes | comment_votes | A unique (site, comment, actor fingerprint) represents one vote. Replacing or removing it refreshes totals. |
| Abuse | rate_limit_windows, abuse_blocks, account_bans | Atomic counters and expiring network restrictions. Account restrictions span site actors. |
| Reliable writes | idempotency_records, outbox_events, deliveries | Request scope and hash govern replays. Each published reply/channel pair has a delivery receipt. |
| Reply inbox | reply_reads | Actor and comment form the primary key. A row records when the recipient first marked a visible reply as read. Deleting either subject removes the receipt. |
| Privacy | privacy_requests, private erasure objects | A request records a subject, scope and completion time. Suppression must survive database restoration. |
| Objects | bodies/, avatars/, profiles/, backups/, erased/ | Immutable original comment Markdown, sanitized avatar bytes, authenticated encrypted archives and the controller's restricted suppression ledger |

## Thread invariants

A root stores its own ID as root_id. A reply requires a published parent on the same site and page and a publicly visible root. An explicit reply target also has to be published and in the same thread. The target determines the recipient. Sorting uses created_at and id. Returning one bounded reply preview per root prevents a popular thread from materializing every reply on bootstrap. Later requests page through the thread.

New writes store the original Markdown in R2 or the private object directory, with an immutable key in SQL. Public threads and admin search use the rendered SQL projections. Earlier rows continue to serve their original inline Markdown until edited. An author can retrieve the source and current revision to edit a comment. The dispatcher sweeps unreferenced body objects after a grace period, and erasure also removes the subject’s object prefix. A comment may reference a second immutable object containing a metadata-free static WebP. Older image objects retain their PNG bytes. Its description is stored in SQL for accessible rendering, operator review and personal export. Both keys share the author’s erasure prefix. Both count as live references during the orphan sweep. The server produces safe HTML and plain text. Deleted comments with descendants preserve thread structure while losing author and content data. Publishing or hiding a comment changes public counters and invalidates the page representation.

Actor names and avatars are site-scoped. Updating a profile refreshes existing snapshots and bumps affected page versions. The per-site notification flag defaults to off. Full account deletion covers actors across the installation and the Better Auth credentials. Guest deletion covers the proven site identity.

## Schema evolution

D1 uses migrations/control and migrations/data. Private SQLite applies both tracks to one database. PostgreSQL applies migrations/postgres. PostgreSQL timestamps are integer milliseconds held in bigint columns; the driver converts them to JavaScript numbers. Existing SQLite migrations remain replayable. New schema changes require a PostgreSQL companion migration.

Operational data includes session capabilities, provider account tokens and abuse counters. Generic database exports are restricted to the owner and encrypted. Personal exports use explicit projections. Restore ordering follows foreign keys, with root comments before descendants. Auth sessions and cached idempotency responses are invalidated on restore.

## Release acceptance details

The following requirements guide qualification and future releases. Use the implementation review for the behavior available in this revision.

### Migration Specifications

1. The migration file cannot modify already published content, only new numbering can be added.
2. Adding non-nullable columns: first set nullable/default, fill in the data, then tighten in subsequent versions.
3. Deletion/renaming: perform a compatible window with either dual read or dual write, complete backfill, then contract.
4. FTS/aggregate reconstruction runs as a resumable job, not completed in deploy request.
5. Perform remote schema/capacity checks and staging restore rehearsal before production migration.
6. Application version declarations support `minSchemaVersion/maxSchemaVersion`; reject new paths when incompatible.
7. Better Auth schema diff is a separate review item.
8. New tenant tables must be created with `site_id` as the starting point, and must be validated by migration test for cross site same ID/same business key.
9. New PII/secret/provider fields must declare classification, purpose, retention, DSR/export/log behavior in migration metadata.

### Data Integrity Testing

- Generate random comment tree to verify root/parent/reply/depth and tombstone invariants.
- Concurrent vote, reply count, and state flip property test.
- Parallel submissions with the same idempotency key produce only one aggregate/outbox.
- All critical queries perform `EXPLAIN QUERY PLAN`; prohibit accidental table scan/temp sort.
- Export -> empty database import -> normalized data and object manifest checksum comparison.
- Delete/retain tasks succeed even when repeated execution and partial R2 missing.
- Each repository test simultaneously verifies that site A cannot see site B data.
- Generate concurrent state transitions for report/appeal/enforcement, verifying that reviewer conflict, expiry, and reversal do not rewrite history.
- Parallel reserve/settle/expire for usage reservation do not exceed hard cap and do not produce negative balances; simulate multiple POP edge limits all being allowed and apply ledger still takes effect.
- DSR deletion covers D1/FTS/R2/cache/notification/export/provider steps; after restoring from backup before deletion, replay ledger first, public/outbound paths remain invisible.
- When audit row, sequence, chain head/checkpoint is tampered with, verifier must detect; at the same time, record Bucket Lock is only tamper-evident control.
