# Artalk parity and acceptance

Artalk is the functional reference for a self-hosted, multi-site comment service. Its documentation covers the visitor client, notifications, moderation, social login, migration and advanced presentation. [Artalk documentation](https://artalk.js.org/)

| Capability | Blua implementation | Remaining release work |
| --- | --- | --- |
| Embedding and theming | Browser ESM, vanilla mount, hosted iframe with optional automatic height, per-instance palettes and CSS parts, DOM renderer plugins, headless client, React/Vue/Svelte adapters | Publish versioned SDK artifacts and test consuming projects against the published package |
| Server rendering | Escaped static thread, inline safe bootstrap and client adoption | Accessibility, no-JS and hydration comparisons across maintained framework versions |
| Thread interaction | Roots and replies, newest/oldest keyset paging, drafts, emoji picker, Markdown, votes, timed author edits, deletion and tombstones | Hot sorting, pinned threads, author-only filter, deep-link resolution across pages, richer editor and content extensions |
| Internationalization | English, Chinese and Japanese catalogs and locale-aware timestamps | Translation review and screen-reader acceptance for each locale |
| Multiple sites | Site keys, allowed origins and per-site policy; page keys survive title changes | Delegated site administration, page merge/archive tooling and member roles |
| Identity | Guest capabilities, Better Auth password login with offline provisioning, optional GitHub OAuth, consent window | Additional social providers, MFA, recovery and independently tested step-up controls |
| Moderation | Private queue/search, versioned review actions, rules, HTTP classifier, LLM and Jev probabilities | Bulk review, labeled evaluations, appeals, feedback and model spend budgets |
| Abuse | Turnstile, actor and network limits, timed network bans, account and actor restrictions | Distributed load and abuse-cost qualification |
| Notifications | Personal reply inbox, read receipts and opted-in delivery via Cloudflare Email Sending, Resend, SMTP, Discord, Telegram and Bark | Production provider delivery, user-driven push pairing and thread subscriptions |
| Media | Managed PNG avatars and one moderated PNG per comment, private object storage, site quotas and erasure | Additional image formats, lightbox and galleries |
| Search | Site-scoped operator search over text, author, page key and status | Backend-native full-text indexes, ranking and CJK performance measurements |
| Migration and backup | Encrypted Blua archive including relational records, original Markdown and avatar objects, with restore and deletion suppression | Artalk/Artrans converter with dry run, ID maps and reconciliation; large-installation restore drills |
| Analytics | Page and reply counts, vote totals and storage health | Page-view de-duplication, page votes, analytics roles and optional coarse attribution |
| Deployment | Workers/D1/R2 and private Docker with SQLite or PostgreSQL | Public staging, multi-region and release observation |

Acceptance for each row combines a visitor journey, a moderator/operator journey and recovery after interruption. Switching PrivatePlot to a new endpoint selects Blua's store. Historical Artalk imports require an ID-preserving migration.

## Release acceptance details

The following requirements guide qualification and future releases. Use the implementation review for the behavior available in this revision.

### Benchmark Acceptance Method

1. Establish an independent e2e or contract test ID for each item in the matrix.
2. Retain four integration paths: vanilla, React SSR, Vue SSR, and SvelteKit in `examples/`.
3. Validate the list, thread, sort, vote, review, and migration with the same dataset.
4. Publish the candidate version step by step: completed, explicitly degraded, known limitations, not completed.
5. Do not use "API already exists" to replace product acceptance; must validate that users can complete the full workflow.
