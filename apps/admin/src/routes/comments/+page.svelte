<script lang="ts">
  import { resolve } from '$app/paths';
  import { ArrowDown, ArrowUp, CircleAlert, MessagesSquare, RotateCcw } from 'lucide-svelte';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  const view = $derived(data.comments);
</script>

<svelte:head>
  <title>Comments | Blua</title>
  <meta name="description" content="Blua comment overview" />
</svelte:head>

<div class="comments-page">
  <header class="page-header">
    <div>
      <div class="eyebrow">Moderation</div>
      <h1>Comments</h1>
      <p class="page-subtitle">
        Latest comments on the demo page. Moderation actions arrive with admin auth later.
      </p>
    </div>
    <div class="header-meta">
      <span class="count-pill">
        <MessagesSquare size={14} strokeWidth={2} aria-hidden="true" />
        {view.commentCount}
        {view.commentCount === 1 ? 'comment' : 'comments'}
      </span>
      <div class="last-check">
        <span>Last checked</span>
        <time datetime={view.checkedAt}>{view.checkedAt.slice(11, 19)} UTC</time>
      </div>
    </div>
  </header>

  {#if view.state === 'unavailable'}
    <section class="notice" aria-labelledby="comments-notice-heading">
      <div class="notice-icon" aria-hidden="true">
        <CircleAlert size={19} strokeWidth={2} />
      </div>
      <div>
        <h2 id="comments-notice-heading">Comments are unavailable right now</h2>
        <p>
          The admin worker could not read the comment list from the API. Nothing is broken on your
          side — the list can be reloaded once the API answers again.
        </p>
        <a class="retry-link" href={resolve('/comments')} data-sveltekit-reload>
          <RotateCcw size={15} strokeWidth={2} aria-hidden="true" />
          Try again
        </a>
      </div>
    </section>
  {:else if view.comments.length === 0}
    <div class="empty-state">
      <span class="empty-icon" aria-hidden="true">💬</span>
      <strong>No comments yet</strong>
      <span>Comments left on the demo page will show up here.</span>
    </div>
  {:else}
    <div class="table-frame">
      <table>
        <caption class="sr-only">Latest comments on the demo page</caption>
        <thead>
          <tr>
            <th scope="col">Author</th>
            <th scope="col">Comment</th>
            <th scope="col">Status</th>
            <th scope="col">Votes</th>
            <th scope="col">Posted</th>
          </tr>
        </thead>
        <tbody>
          {#each view.comments as comment (comment.id)}
            <tr>
              <td>
                <span class="author-name">{comment.authorName}</span>
              </td>
              <td>
                <span class="excerpt" class:tombstone={comment.status === 'deleted'}>
                  {comment.excerpt}
                </span>
                {#if comment.replyCount > 0}
                  <span class="reply-count"
                    >{comment.replyCount} {comment.replyCount === 1 ? 'reply' : 'replies'}</span
                  >
                {/if}
              </td>
              <td>
                <span class="status-pill {comment.status}">{comment.status}</span>
              </td>
              <td>
                <span class="vote-counts">
                  <span class="vote up">
                    <ArrowUp size={13} strokeWidth={2.4} aria-hidden="true" />
                    {comment.upVotes}
                  </span>
                  <span class="vote down">
                    <ArrowDown size={13} strokeWidth={2.4} aria-hidden="true" />
                    {comment.downVotes}
                  </span>
                </span>
              </td>
              <td>
                <time datetime={comment.createdAt} title={comment.createdAt}>
                  {comment.createdAtRelative}
                </time>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}

  <footer class="trace-line">
    <span>Request trace</span>
    <code translate="no">{view.requestId}</code>
  </footer>
</div>

<style>
  .comments-page {
    min-width: 0;
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    padding: 0;
    overflow: hidden;
    border: 0;
    clip: rect(0 0 0 0);
    clip-path: inset(50%);
    white-space: nowrap;
  }

  h1,
  h2,
  p {
    margin: 0;
  }

  .page-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 18px;
  }

  .eyebrow {
    margin-block-end: 7px;
    color: var(--accent-strong);
    font-size: 11px;
    font-weight: 800;
    text-transform: uppercase;
  }

  h1 {
    font-size: 32px;
    font-weight: 780;
    line-height: 1.18;
    text-wrap: balance;
  }

  .page-subtitle {
    max-width: 52ch;
    margin-block-start: 7px;
    color: var(--ink-muted);
    font-size: 14px;
    text-wrap: pretty;
  }

  .header-meta {
    display: flex;
    align-items: center;
    gap: 16px;
  }

  .count-pill {
    display: inline-flex;
    min-height: 32px;
    align-items: center;
    gap: 7px;
    padding-inline: 12px;
    border-radius: 999px;
    background: var(--accent-soft);
    color: var(--accent-strong);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    font-weight: 750;
  }

  .last-check {
    text-align: end;
  }

  .last-check span,
  .last-check time {
    display: block;
  }

  .last-check span {
    color: var(--ink-muted);
    font-size: 12px;
    line-height: 1.35;
  }

  .last-check time {
    margin-block-start: 2px;
    font-family: var(--font-mono);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    font-weight: 600;
  }

  .notice {
    display: flex;
    gap: 12px;
    margin-block-start: 24px;
    padding: 16px 18px;
    border: 1px solid color-mix(in oklch, var(--danger) 22%, var(--line));
    border-inline-start: 4px solid var(--danger);
    border-radius: var(--radius-card);
    background: color-mix(in oklch, var(--danger) 7%, var(--surface));
    box-shadow: var(--shadow-control);
  }

  .notice-icon {
    display: grid;
    width: 24px;
    height: 24px;
    flex: 0 0 auto;
    place-items: center;
    color: var(--danger);
  }

  .notice h2 {
    font-size: 14px;
    font-weight: 750;
    line-height: 1.4;
  }

  .notice p {
    max-width: 68ch;
    margin-block-start: 3px;
    color: var(--ink-muted);
    font-size: 13px;
    line-height: 1.45;
    text-wrap: pretty;
  }

  .retry-link {
    display: inline-flex;
    min-height: 44px;
    align-items: center;
    gap: 7px;
    margin-block-start: 10px;
    padding-inline: 14px;
    border-radius: var(--radius-control);
    background: var(--accent);
    color: white;
    font-size: 13px;
    font-weight: 750;
    text-decoration: none;
  }

  .retry-link:hover {
    background: var(--accent-hover);
  }

  .empty-state {
    display: grid;
    min-height: 220px;
    margin-block-start: 24px;
    place-items: center;
    align-content: center;
    padding: 24px;
    border: 1px dashed var(--line);
    border-radius: var(--radius-card);
    color: var(--ink-muted);
    text-align: center;
  }

  .empty-icon {
    display: grid;
    width: 52px;
    height: 52px;
    margin-block-end: 10px;
    place-items: center;
    border-radius: 16px;
    background: var(--accent-soft);
    font-size: 26px;
  }

  .empty-state strong {
    color: var(--ink);
    font-size: 14px;
  }

  .empty-state span {
    margin-block-start: 3px;
    font-size: 12px;
  }

  .table-frame {
    margin-block-start: 24px;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: var(--radius-card);
    background: var(--surface);
    box-shadow: var(--shadow-card);
  }

  table {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
  }

  th,
  td {
    padding: 14px 18px;
    border-block-end: 1px solid var(--line);
    text-align: start;
    vertical-align: middle;
  }

  th {
    padding-block: 11px;
    background: var(--surface-muted);
    color: var(--ink-muted);
    font-size: 12px;
    font-weight: 750;
    line-height: 1.35;
  }

  th:nth-child(1) {
    width: 16%;
  }

  th:nth-child(3) {
    width: 12%;
  }

  th:nth-child(4) {
    width: 13%;
  }

  th:nth-child(5) {
    width: 15%;
  }

  tbody tr:last-child td {
    border-bottom: 0;
  }

  tbody tr:hover {
    background: color-mix(in oklch, var(--accent) 3%, var(--surface));
  }

  .author-name {
    font-size: 13px;
    font-weight: 720;
    overflow-wrap: anywhere;
  }

  .excerpt {
    display: block;
    color: var(--ink-muted);
    font-size: 13px;
    line-height: 1.5;
    overflow-wrap: anywhere;
  }

  .excerpt.tombstone {
    color: var(--ink-subtle);
    font-style: italic;
  }

  .reply-count {
    display: inline-block;
    margin-block-start: 4px;
    color: var(--ink-subtle);
    font-size: 11px;
    font-weight: 700;
  }

  .status-pill {
    display: inline-flex;
    min-height: 24px;
    align-items: center;
    padding-inline: 10px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 750;
    line-height: 1;
  }

  .status-pill.published {
    background: var(--mint-soft);
    color: var(--mint-strong);
  }

  .status-pill.pending {
    background: var(--butter-soft);
    color: var(--butter-strong);
  }

  .status-pill.deleted {
    background: var(--surface-muted);
    color: var(--ink-subtle);
  }

  .vote-counts {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    font-variant-numeric: tabular-nums;
  }

  .vote {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    font-weight: 700;
  }

  .vote.up {
    color: var(--pink-strong);
  }

  .vote.down {
    color: var(--ink-subtle);
  }

  time {
    color: var(--ink-muted);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }

  .trace-line {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
    margin-block-start: 32px;
    color: var(--ink-subtle);
    font-size: 12px;
    line-height: 1.4;
  }

  code {
    overflow-wrap: anywhere;
    color: var(--ink-subtle);
    font-family: var(--font-mono);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }

  @media (prefers-reduced-motion: no-preference) {
    tbody tr {
      transition: background-color 100ms ease-out;
    }
  }

  @media (max-width: 40rem) {
    .page-header {
      align-items: flex-start;
      flex-direction: column;
    }

    .header-meta {
      width: 100%;
      justify-content: space-between;
    }

    .last-check {
      text-align: start;
    }

    /* Stack rows into cards: a fixed table at this width breaks author names
       mid-word and lets the status pill overlap neighbouring cells. */
    .table-frame {
      border: 0;
      background: transparent;
      box-shadow: none;
    }

    table,
    tbody,
    tr,
    td {
      display: block;
    }

    thead {
      display: none;
    }

    tbody {
      display: grid;
      gap: 10px;
    }

    tbody tr {
      display: grid;
      grid-template-areas:
        'author status'
        'comment comment'
        'votes posted';
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: center;
      gap: 8px 12px;
      padding: 14px 16px;
      border: 1px solid var(--line);
      border-radius: var(--radius-card);
      background: var(--surface);
      box-shadow: var(--shadow-card);
    }

    tbody tr:hover {
      background: var(--surface);
    }

    td {
      padding: 0;
      border: 0;
    }

    td:nth-child(1) {
      grid-area: author;
    }

    td:nth-child(2) {
      grid-area: comment;
    }

    td:nth-child(3) {
      grid-area: status;
      justify-self: end;
    }

    td:nth-child(4) {
      grid-area: votes;
    }

    td:nth-child(5) {
      grid-area: posted;
      justify-self: end;
      text-align: end;
    }

    .author-name {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .trace-line {
      justify-content: flex-start;
      flex-wrap: wrap;
    }
  }

  @media (max-width: 27rem) {
    h1 {
      font-size: 28px;
    }

    th,
    td {
      padding-inline: 12px;
    }
  }
</style>
