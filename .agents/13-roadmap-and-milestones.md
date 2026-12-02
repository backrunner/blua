# Roadmap and milestone exits

Milestones use evidence-based exits. The dates in the original planning exercise have been superseded by the implementation review. A milestone can contain working features while its operational exit remains open.

| Milestone | Required exit |
| --- | --- |
| M0 — Foundation | Reproducible workspace, generated bindings, migrations, strict type checks, unit and Worker runtime tests, deployment dry runs and isolated resource provisioning. |
| M1 — Comment flow | Two sites with independent threads. Guest creation and replay, reply paging, edit/delete, votes, safe Markdown and real public embedding. |
| M2 — Moderated pilot | Protected operator access, per-site search, review on create/edit, bans and limits, basic notification delivery, tested archive restore and an operational erasure queue. |
| M3 — Identity and SDK | Successful provisioned-password and live social login, verified popup consent under third-party-cookie restrictions, three localized clients, CSR and SSR across all adapters, and downstream PrivatePlot use. |
| M4 — Artalk coverage | Close the remaining parity matrix with migration reconciliation, page management, media, richer thread controls, subscriptions and representative model evaluation. |
| M5 — Release candidate | Qualified regional storage and providers, private Docker matrix, measured load/cost, accessibility and browser coverage, security review, signed/pinned artifacts and tested rollback. |
| M6 — General availability | Release observation, reviewed incident and abuse metrics, successful recovery and deletion drills, published support boundaries and an operator on call. |

## Next acceptance work

- Run the real OAuth callback and direct Cloudflare email transport on the intended domain using authorized test identities.
- Establish per-site budgets and review quality from a held-out multilingual corpus. Include low confidence and provider errors.
- Exercise large archives, storage failures during import and restores after deletion. Record RPO/RTO separately for each deployment profile.
- Close the feature gaps in the [Artalk matrix](02-artalk-parity.md), including the Artalk historical data converter required for an existing site's cutover.
- Exercise MFA, delegated moderation roles, privacy incident handling, richer content and supply-chain gates before public multi-tenant hosting.

## Release acceptance details

The following requirements guide qualification and future releases. Use the implementation review for the behavior available in this revision.

### Key Dependencies

```text
M0 auth/cache/egress/budget/privacy/D1/R2/DSD spikes
  ├──> M1 comment vertical
  │      └──> M2 admin/moderation/MVP
  ├──> M3 social popup/framework SSR
  └──> M3 email providers

M1 data model/outbox
  ├──> M2 notification baseline
  ├──> M4 votes/search/import
  └──> M5 load/restore

M2 safe MVP and recovery evidence -> pilot -> M3/M4 default policies -> M5 RC
```

The critical path is M0 identity/cache/egress/budget/recovery risk -> M1 data/comments -> M2 safe MVP/Trust & Safety -> pilot -> M4 data migration/alignment -> M5 independent verification. Admin visual details and additional providers can be parallelized, but cannot mask the gaps in the critical path.

### Progress Metrics

Weekly tracking:

- milestone burn-up: completed requirement IDs, not just task count.
- P0/P1 defect count and average resolution time.
- CI stability/length/flaky tests.
- public API p95, D1 rows, bundle size, Queue age.
- security/privacy open actions.
- threat/test evidence freshness, MFA coverage, cache synthetic, usage/fan-out amplification, report/appeal SLA and site complaint/suspension.
- spike decision remaining unknowns.
- docs/examples synchronization rate with implementation.

Do not use code lines, commit count or story points as product progress proxies.
