---
title: 'Troubleshooting'
description: 'Use what the reader sees to narrow down an origin, page key, review or storage problem.'
order: 8
---

## The widget does not appear

In the browser network panel, confirm `embed.js` returns JavaScript from the public gateway. Check `endpoint`, `site-key` and the script’s `type="module"`. The host’s CSP must allow the gateway for scripts, API requests and avatar images. An HTTPS page needs an HTTPS gateway.

## An origin or iframe is refused

Inspect `location.origin` on the article page and compare it with **Settings → Sites → Allowed origins**. `localhost` and `127.0.0.1` are different hosts. Different ports need their own entries. For an iframe, check `referrerpolicy="origin"`, the host’s `frame-src` and the gateway’s `frame-ancestors` response.

## A familiar article shows an empty thread

Compare the gateway, `site-key` and `page-key` with the original page. If a title or template change introduced a new key, restore the original key to reopen the existing discussion.

## Other readers cannot see a post or image

Find the item in **Comments** for that site and inspect the manual review, rule or provider decision. An image submission needs available site quota, a description and operator approval. Recheck with a separate browser session after publishing.

## Check a private installation

```sh
docker compose ps
docker compose logs --tail 80 blua
```

Check the container state, required settings and volume mounts. For recovery, keep the original volumes and follow [Back up and restore](/docs/operations/backups) on an isolated target.
