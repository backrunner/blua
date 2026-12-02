<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { avatarToneForName, formatRelativeTime, initialsForName, translate } from '@blua/embed';
  import {
    Ban,
    Check,
    ChevronRight,
    ImageIcon,
    MessagesSquare,
    Search,
    ShieldAlert,
    X,
  } from 'lucide-svelte';
  import { SvelteURLSearchParams } from 'svelte/reactivity';
  import { api } from '#lib/http.js';
  import Toast from '#lib/Toast.svelte';
  import { reasonLabel, statusLabel } from '#lib/labels.js';
  import { Field, Input, Select } from '#lib/forms/index.js';
  import type { PageData } from './$types';
  let { data }: { data: PageData } = $props();
  let notice = $state<Toast>();
  let busyId = $state<string | null>(null);
  const t = (k: string, params: Record<string, string | number> = {}) =>
    translate(data.locale, k, params);
  const statuses = ['', 'pending', 'published', 'spam', 'rejected', 'deleted'] as const;
  function tabHref(status: string) {
    const params = new SvelteURLSearchParams({ site: data.site });
    if (data.q) params.set('q', data.q);
    if (status) params.set('status', status);
    return resolve('/comments') + '?' + params.toString();
  }
  async function change(id: string, path: string, method: string, body: unknown) {
    busyId = id;
    try {
      await api(path, method, body);
      await invalidateAll();
      notice?.show(t('Saved'));
    } catch {
      notice?.show(t('Request failed'), 'error');
    } finally {
      busyId = null;
    }
  }
  const actions = [
    ['published', 'Approve', Check, 'btn-primary'],
    ['rejected', 'Reject', X, ''],
    ['spam', 'Mark spam', ShieldAlert, ''],
  ] as const;
  const siteName = $derived(data.sites.find((s) => s.key === data.site)?.name ?? data.site);
</script>

<svelte:head><title>{t('Comments')} | Blua</title></svelte:head>
<div class="page">
  <header class="page-header">
    <div>
      <div class="eyebrow">{t('Moderation')}</div>
      <h1>{t('Comments')}</h1>
      <p class="page-subtitle">
        {t('Review, approve and remove comments across your sites.')}
      </p>
    </div>
  </header>

  {#if !data.sites.length}
    <div class="empty-state">
      <span class="card-icon" aria-hidden="true"><MessagesSquare size={22} /></span>
      <strong>{t('No sites yet')}</strong>
      <span>{t('Add a site before comments can arrive.')}</span>
      <a class="btn btn-primary" href={resolve('/settings')}>{t('Add site')}</a>
    </div>
  {:else}
    <form class="card filter" role="search">
      <Field class="site" label={t('Site')}>
        <Select
          name="site"
          value={data.site}
          onchange={(e) => e.currentTarget.form?.requestSubmit()}
        >
          {#each data.sites as s (s.key)}<option value={s.key}>{s.name}</option>{/each}
        </Select>
      </Field>
      <Field class="query" label={t('Search')}>
        <Input
          name="q"
          type="search"
          maxlength={200}
          value={data.q}
          placeholder={t('Author, page or text')}
        />
      </Field>
      {#if data.status}<input type="hidden" name="status" value={data.status} />{/if}
      <button class="btn btn-primary"><Search size={16} aria-hidden="true" />{t('Search')}</button>
    </form>

    <nav class="tabs status-tabs" aria-label={t('Filter by status')}>
      {#each statuses as s (s)}
        <a
          href={tabHref(s)}
          aria-current={data.status === s ? 'page' : undefined}
          data-sveltekit-noscroll>{statusLabel(data.locale, s)}</a
        >
      {/each}
    </nav>

    {#if data.items.length}
      <ol class="comment-list" aria-label={t('Comments') + ' · ' + siteName}>
        {#each data.items as row (row.id)}
          {@const name = row.author_name || t('Deleted comment')}
          {@const busy = busyId === row.id}
          <li class="card comment" aria-busy={busyId === row.id}>
            <div class="comment-head">
              <span class="avatar {avatarToneForName(name)}" aria-hidden="true"
                >{initialsForName(name)}</span
              >
              <div class="who">
                <strong>{name}</strong>
                <span class="meta">
                  <code translate="no">{row.page_key}</code>
                  <time
                    datetime={new Date(row.created_at).toISOString()}
                    title={new Date(row.created_at).toLocaleString(data.locale)}
                    >{formatRelativeTime(new Date(row.created_at).toISOString(), data.locale)}</time
                  >
                </span>
              </div>
              <div class="badges">
                {#if row.actor_status === 'blocked'}<span class="status-pill blocked"
                    >{t('Blocked')}</span
                  >{/if}
                {#if row.status_reason}<span class="pill" title={t('Reason')}
                    >{reasonLabel(data.locale, row.status_reason)}</span
                  >{/if}
                <span class="status-pill {row.status}">{statusLabel(data.locale, row.status)}</span>
              </div>
            </div>
            <p class="text" class:removed={row.status === 'deleted'}>{row.plain_text}</p>
            {#if row.image_description}<a
                class="image-link"
                target="_blank"
                rel="noopener"
                href={'/v1/admin/comments/' + encodeURIComponent(row.id) + '/image'}
                ><ImageIcon size={16} aria-hidden="true" />{t('Review attached image')} · {row.image_description}</a
              >{/if}
            <div class="row actions">
              {#if row.status !== 'deleted' && row.actor_id !== 'erased'}
                {#each actions as [status, label, Icon, tone] (status)}
                  <button
                    class="btn btn-sm {row.status === status ? '' : tone}"
                    disabled={busy || row.status === status}
                    onclick={() =>
                      void change(row.id, '/v1/admin/comments/' + row.id, 'PATCH', {
                        status,
                        version: row.version,
                      })}><Icon size={15} aria-hidden="true" />{t(label)}</button
                  >
                {/each}
              {/if}
              {#if row.actor_status}
                {@const blocked = row.actor_status === 'blocked'}
                <button
                  class="btn btn-sm btn-ghost danger block"
                  disabled={busy}
                  onclick={() => {
                    if (!blocked && !window.confirm(t('Block {name} on this site?', { name })))
                      return;
                    void change(row.id, '/v1/admin/actors/' + row.actor_id + '/status', 'PUT', {
                      status: blocked ? 'active' : 'blocked',
                    });
                  }}
                  ><Ban size={15} aria-hidden="true" />{t(
                    blocked ? 'Unblock author' : 'Block author',
                  )}</button
                >
              {/if}
            </div>
          </li>
        {/each}
      </ol>
    {:else}
      <div class="empty-state">
        <span class="card-icon mint" aria-hidden="true"><MessagesSquare size={22} /></span>
        <strong>{t('No results')}</strong>
        <span
          >{t(
            data.q || data.status
              ? 'Try another search or status.'
              : 'New comments will show up here.',
          )}</span
        >
      </div>
    {/if}

    {#if data.next}<form class="row row-end">
        <input type="hidden" name="site" value={data.site} /><input
          type="hidden"
          name="q"
          value={data.q}
        /><input type="hidden" name="status" value={data.status} /><button
          class="btn"
          name="before"
          value={data.next}>{t('Next page')} <ChevronRight size={16} aria-hidden="true" /></button
        >
      </form>{/if}
  {/if}
</div>
<Toast bind:this={notice} />

<style>
  .filter {
    display: flex;
    align-items: flex-end;
    flex-wrap: wrap;
    gap: 12px;
    padding: 16px 18px;
  }

  .filter :global(.site) {
    flex: 0 1 220px;
  }

  .filter :global(.query) {
    flex: 1 1 240px;
  }

  .tabs {
    margin-block-start: -8px;
  }

  .comment-list {
    display: grid;
    gap: 12px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .comment {
    display: grid;
    gap: 10px;
    padding: 18px 20px;
  }

  .comment[aria-busy='true'] {
    opacity: 0.65;
  }

  .comment-head {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .who {
    display: grid;
    min-width: 0;
    flex: 1;
    gap: 2px;
  }

  .who strong {
    font-size: 14px;
    overflow-wrap: anywhere;
  }

  .meta {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px 10px;
    color: var(--ink-subtle);
    font-size: 12px;
  }

  .badges {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 6px;
  }

  .text {
    font-size: 14px;
    line-height: 1.6;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }

  .text.removed {
    color: var(--ink-subtle);
    font-style: italic;
  }

  .image-link {
    display: inline-flex;
    width: fit-content;
    align-items: center;
    gap: 7px;
    padding: 8px 12px;
    border-radius: var(--radius-control);
    background: var(--sky-soft);
    color: var(--sky-strong);
    font-size: 13px;
    font-weight: 700;
    text-decoration: none;
  }

  .actions {
    gap: 8px;
    padding-block-start: 4px;
  }

  .actions .block {
    margin-inline-start: auto;
  }

  @media (max-width: 30rem) {
    .filter :global(.site),
    .filter :global(.query) {
      flex-basis: 100%;
    }

    .comment-head {
      flex-wrap: wrap;
    }

    .badges {
      width: 100%;
      justify-content: flex-start;
      padding-inline-start: 52px;
    }

    .actions .block {
      margin-inline-start: 0;
    }
  }
</style>
