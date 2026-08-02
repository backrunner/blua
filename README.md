# Blua

Blua is a Cloudflare-native, embeddable comment system. The repository is currently in the M0 foundation milestone.

The implementation specification lives in [`.agents/README.md`](./.agents/README.md).

## Prerequisites

- Node.js 24
- pnpm 11.11.0

## Local development

```bash
pnpm install
pnpm types:workers
pnpm dev
```

To run the Admin through its real local Service Binding, start these in separate terminals:

```bash
pnpm dev:api
pnpm dev:admin:worker
```

Default local ports:

| Service            | URL                     |
| ------------------ | ----------------------- |
| API Worker         | `http://127.0.0.1:8787` |
| Jobs Worker health | `http://127.0.0.1:8788` |
| Assets Worker      | `http://127.0.0.1:8789` |
| Admin              | `http://127.0.0.1:5173` |

No production secrets or Cloudflare resource IDs belong in Git. Local secrets use ignored `.dev.vars` files; remote secrets use `wrangler secret put` or protected CI environments.

## Verification

```bash
pnpm check
```

`pnpm workers:dry-run` validates Worker bundles without deploying them. Remote deployment remains disabled until the M0 staging resources, account boundaries, and approvals exist.
