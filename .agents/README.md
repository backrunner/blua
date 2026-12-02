# Blua implementation handbook

Blua serves independent comment threads to multiple host sites from one installation. The same TypeScript HTTP application runs on Cloudflare Workers, on SQLite in a container, and on PostgreSQL in a container. This handbook describes the working system, the remaining Artalk parity work and the evidence needed for a public release.

| Document | Use it to |
| --- | --- |
| [Product requirements](01-product-requirements.md) | Identify users, journeys, acceptance criteria and service objectives |
| [Artalk parity](02-artalk-parity.md) | Separate shipped capabilities from the remaining product backlog |
| [System architecture](03-system-architecture.md) | Follow requests, credentials, storage and jobs across both runtimes |
| [Module design](04-module-design.md) | Locate implementation owners and boundaries |
| [Domain and data](05-domain-and-data.md) | Review schemas, consistency and migration requirements |
| [API and events](06-api-and-events.md) | Integrate public, personal and management operations |
| [SDK and admin](07-sdk-and-admin.md) | Embed in HTML, React, Vue, Svelte or PrivatePlot |
| [Identity and moderation](08-auth-security-moderation.md) | Configure identity, policy and decision models |
| [Notifications](09-notifications.md) | Enable mail and push transports, inspect retries |
| [Deployment and recovery](10-cloudflare-operations.md) | Run Workers or Docker and restore a backup |
| [Technical research](11-technical-research.md) | Inspect the primary references behind implementation decisions |
| [Project plan](12-project-plan.md) | Organize delivery and verification by dependency |
| [Milestones](13-roadmap-and-milestones.md) | Track pilot, parity and release exit criteria |
| [Threat model](14-security-threat-model.md) | Review trust boundaries and risk owners |
| [Abuse controls](15-abuse-and-trust-safety.md) | Review quotas, model abuse, escalation and appeals |
| [Privacy and incidents](16-privacy-compliance-and-incident-response.md) | Assign controller responsibilities and operate data subject requests |
| [Security verification](17-security-verification-plan.md) | Map security and recovery claims to release evidence |
| [Implementation review](18-implementation-status.md) | Check what was inspected, exercised and left open |

Start a local installation with the [repository quick start](../README.md).
