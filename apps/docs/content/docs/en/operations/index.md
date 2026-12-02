---
title: 'Moderation and readers'
description: 'Choose a site review policy, moderate images and replies, and handle reader data requests.'
order: 5
---

## Set a site policy

Sign in at `/account` as the installation owner and open **Settings → Sites**. Each site has its own allowed origins, filter rules, image quota and privacy notice URL. Give independent sites their own keys.

Local rules check blocked terms and link counts. Manual review holds new submissions for a decision. Webhook, chat-completions and Jev moderation require the matching provider configuration. A timeout or invalid provider response sends the post to review.

## Review comments and images

1. In **Comments**, filter by site and status or search by keyword.
2. Read the submission and publish, reject or mark it as spam. Review an attached image before it becomes public.
3. Allocate image capacity in the site policy. A comment can include one JPEG, PNG or WebP with a description. The server converts the first frame to a static WebP, removes metadata and stores only the compressed image for review. The approved image uses its description as alternative text.

## Replies and identity

Guests can post with a nickname. To connect a registered account, open the widget’s account panel and approve the site in the first-party window. Both guests and registered readers can read replies addressed to them and mark them as read. Registered readers may opt in per site to configured external notifications.

## Personal data

The widget’s account panel offers a site nickname, avatar, personal export and site erasure request. The first-party `/account` portal handles default profiles and installation-wide exports and erasure requests. The owner handles tickets in **Settings → Privacy requests**. Preserve current erasure records through a [backup and restore](/docs/operations/backups).
