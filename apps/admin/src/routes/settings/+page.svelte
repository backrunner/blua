<script lang="ts">
  import { resolve } from '$app/paths';
  import { invalidateAll, replaceState } from '$app/navigation';
  import { page } from '$app/state';
  import { onMount, untrack } from 'svelte';
  import { translate } from '@blua/embed';
  import {
    Archive,
    ChevronDown,
    Code,
    Download,
    Globe,
    Plus,
    RefreshCw,
    Search,
    ShieldBan,
    Upload,
    UserX,
  } from 'lucide-svelte';
  import { api } from '#lib/http.js';
  import Toast from '#lib/Toast.svelte';
  import { originCount } from '#lib/labels.js';
  import { Field, FileInput, Input, Select, Textarea } from '#lib/forms/index.js';
  import type { PageData } from './$types';
  let { data }: { data: PageData } = $props();
  let notice = $state<Toast>();
  let ready = $state(false);
  let busy = $state(false);
  onMount(() => {
    ready = true;
  });
  const t = (key: string, params: Record<string, string | number> = {}) =>
    translate(data.locale, key, params);

  const tabs = [
    ['sites', 'Sites'],
    ['people', 'Accounts & blocks'],
    ['privacy', 'Privacy requests'],
    ['backups', 'Backups'],
  ] as const;
  type Tab = (typeof tabs)[number][0];
  let tab = $state<Tab>('sites');
  function selectTab(next: Tab, focus = false) {
    tab = next;
    if (page.url.hash !== '#' + next) void replaceState('#' + next, page.state);
    if (next === 'people' && !blocksLoaded) void action(loadBlocks, false);
    if (focus) document.getElementById('tab-' + next)?.focus();
  }
  function tabKeydown(e: KeyboardEvent) {
    const index = tabs.findIndex(([key]) => key === tab);
    const delta = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!delta) return;
    e.preventDefault();
    const next = tabs[(index + delta + tabs.length) % tabs.length];
    if (next) selectTab(next[0], true);
  }
  // Follow the URL hash so links such as /settings#backups open the right tab.
  $effect(() => {
    const hash = page.url.hash.slice(1);
    const match = tabs.find(([key]) => key === hash);
    if (match && match[0] !== untrack(() => tab)) selectTab(match[0]);
  });

  async function action(fn: () => Promise<unknown>, announce = true) {
    if (busy) return;
    busy = true;
    try {
      await fn();
      if (announce) {
        await invalidateAll();
        notice?.show(t('Saved'));
      }
    } catch {
      notice?.show(t('Request failed'), 'error');
    } finally {
      busy = false;
    }
  }
  function fields(e: SubmitEvent) {
    e.preventDefault();
    return new FormData(e.currentTarget as HTMLFormElement);
  }
  function lines(value: FormDataEntryValue | null) {
    return String(value ?? '')
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  function add(e: SubmitEvent) {
    const formElement = e.currentTarget as HTMLFormElement;
    const form = fields(e);
    void action(async () => {
      await api('/v1/admin/sites', 'POST', {
        key: form.get('key'),
        name: form.get('name'),
        origins: lines(form.get('origins')),
      });
      formElement.reset();
    });
  }
  const numbers = {
    postsPerMinute: ['Posts per actor per minute', 'Per visitor identity.'],
    ipPostsPerMinute: ['Posts per network per minute', 'Shared by everyone on one network.'],
    votesPerMinute: ['Votes per minute', 'Likes and downvotes per visitor.'],
    imagesPerSite: ['Maximum comment images per site', 'Set 0 to turn image attachments off.'],
    cooldownMinutes: ['Network cooldown (minutes)', 'How long an abusive network stays blocked.'],
    reviewProbability: ['Review probability', 'Share of comments held for review, 0–1.'],
    spamProbability: ['Spam probability', 'Classifier score treated as spam, 0–1.'],
  } as const;
  function policy(e: SubmitEvent, key: string) {
    const f = fields(e);
    void action(() =>
      api('/v1/admin/sites/' + encodeURIComponent(key) + '/policy', 'PUT', {
        moderation: f.get('moderation'),
        ...(f.get('privacy') ? { privacyUrl: f.get('privacy') } : {}),
        blockedTerms: lines(f.get('terms')),
        ...Object.fromEntries(Object.keys(numbers).map((k) => [k, Number(f.get(k))])),
      }),
    );
  }
  function restore(e: SubmitEvent) {
    const f = fields(e).get('archive');
    if (
      f instanceof File &&
      f.size &&
      window.confirm(t('Restore this backup to the empty maintenance instance?'))
    )
      void action(() => api('/v1/admin/restore', 'POST', f));
  }
  let email = $state(''),
    searched = $state(false),
    accounts = $state<{ id: string; name: string; email: string; blocked: boolean }[]>([]);
  let blocks = $state<{ scope: string; expires_at: number }[]>([]),
    blocksLoaded = $state(false);
  async function searchAccounts() {
    accounts = await api('/v1/admin/accounts?email=' + encodeURIComponent(email));
    searched = true;
  }
  async function loadBlocks() {
    blocks = await api('/v1/admin/blocks');
    blocksLoaded = true;
  }
  const formatSize = (bytes: number) =>
    bytes < 1024
      ? bytes + ' B'
      : bytes < 1048576
        ? (bytes / 1024).toFixed(1) + ' KiB'
        : (bytes / 1048576).toFixed(1) + ' MiB';
</script>

<svelte:head><title>{t('Sites')} | Blua</title></svelte:head>
<div class="page">
  <header class="page-header">
    <div>
      <div class="eyebrow">{t('Settings')}</div>
      <h1>{t('Sites')}</h1>
      <p class="page-subtitle">
        {t('Configure embedding origins and spam rules, manage people and keep backups.')}
      </p>
    </div>
  </header>

  <div class="tabs" role="tablist" aria-label={t('Settings')}>
    {#each tabs as [key, label] (key)}
      <button
        type="button"
        role="tab"
        id={'tab-' + key}
        aria-controls={'panel-' + key}
        aria-selected={tab === key}
        tabindex={tab === key ? 0 : -1}
        onclick={() => selectTab(key)}
        onkeydown={tabKeydown}>{t(label)}</button
      >
    {/each}
  </div>

  <div
    class="stack"
    role="tabpanel"
    id="panel-sites"
    aria-labelledby="tab-sites"
    hidden={tab !== 'sites'}
  >
    {#each data.sites as site, index (site.key)}
      <details class="card" open={index === 0}>
        <summary>
          <span class="card-icon" aria-hidden="true"><Globe size={18} /></span>
          <span class="summary-text">
            <strong>{site.name}</strong>
            <span
              ><code translate="no">{site.key}</code> · {originCount(
                data.locale,
                site.origins.length,
              )}</span
            >
          </span>
          <ChevronDown class="chevron" size={18} aria-hidden="true" />
        </summary>
        <div class="details-body">
          <form
            class="stack-sm"
            onsubmit={(e) => {
              const f = fields(e);
              void action(() =>
                api('/v1/admin/sites/' + encodeURIComponent(site.key) + '/origins', 'PUT', {
                  origins: lines(f.get('origins')),
                }),
              );
            }}
          >
            <h2>{t('Allowed origins')}</h2>
            <Field
              label={t('Allowed origins')}
              hideLabel
              hint={t('One origin per line, for example https://blog.example.org')}
            >
              <Textarea required name="origins" rows={3} value={site.origins.join('\n')} />
            </Field>
            <div class="row row-end">
              <a
                class="btn btn-ghost"
                href={resolve('/components') + '?site=' + encodeURIComponent(site.key)}
                ><Code size={16} aria-hidden="true" />{t('Get embed code')}</a
              >
              <button class="btn btn-primary" disabled={busy || !ready}>{t('Save')}</button>
            </div>
          </form>
          <hr class="divider" />
          <form class="stack-sm" method="POST" onsubmit={(e) => policy(e, site.key)}>
            <h2>{t('Security policy')}</h2>
            <div class="form-grid">
              <Field label={t('Spam filter')}>
                <Select name="moderation" value={site.policy.moderation}>
                  {#each ['rules', 'manual', 'webhook', 'llm', 'jev'] as mode (mode)}<option
                      value={mode}>{t(mode)}</option
                    >{/each}
                </Select>
              </Field>
              <Field label={t('Privacy notice')} hint={t('Linked from the comment form.')}>
                <Input
                  name="privacy"
                  type="url"
                  placeholder="https://"
                  value={site.policy.privacyUrl ?? ''}
                />
              </Field>
              {#each Object.entries(numbers) as [key, [label, hint]] (key)}
                <Field label={t(label)} hint={t(hint)}>
                  <Input
                    type="number"
                    name={key}
                    required
                    step={key.endsWith('Probability') ? '0.01' : '1'}
                    min="0"
                    max={key.endsWith('Probability') ? '1' : undefined}
                    value={site.policy[key as keyof typeof numbers]}
                  />
                </Field>
              {/each}
              <Field
                class="span-all"
                label={t('Blocked terms')}
                hint={t('One term per line. Matching comments are rejected.')}
              >
                <Textarea name="terms" rows={3} value={site.policy.blockedTerms.join('\n')} />
              </Field>
            </div>
            <div class="row row-end">
              <button class="btn btn-primary" disabled={busy || !ready}>{t('Save')}</button>
            </div>
          </form>
        </div>
      </details>
    {/each}

    <details class="card add-site" open={!data.sites.length}>
      <summary>
        <span class="card-icon mint" aria-hidden="true"><Plus size={18} /></span>
        <span class="summary-text">
          <strong>{t('Add site')}</strong>
          <span>{t('Each site keeps its own threads, origins and rules.')}</span>
        </span>
        <ChevronDown class="chevron" size={18} aria-hidden="true" />
      </summary>
      <form class="details-body" method="POST" onsubmit={add}>
        <div class="form-grid">
          <Field label={t('Name')}>
            <Input name="name" required placeholder="My blog" />
          </Field>
          <Field
            label={t('Site key')}
            hint={t('Letters, digits, - and _. Used in the embed code.')}
          >
            <Input
              name="key"
              pattern="[a-zA-Z0-9_\-]+"
              required
              placeholder="myblog"
              autocapitalize="off"
              spellcheck="false"
            />
          </Field>
          <Field
            class="span-all"
            label={t('Allowed origins')}
            hint={t('One origin per line, for example https://blog.example.org')}
          >
            <Textarea name="origins" rows={3} required placeholder="https://blog.example.org" />
          </Field>
        </div>
        <div class="row row-end">
          <button class="btn btn-primary" disabled={busy || !ready}
            ><Plus size={16} aria-hidden="true" />{t('Add site')}</button
          >
        </div>
      </form>
    </details>
  </div>

  <div
    class="stack"
    role="tabpanel"
    id="panel-people"
    aria-labelledby="tab-people"
    hidden={tab !== 'people'}
  >
    <div class="card">
      <div class="card-header">
        <div class="card-title">
          <span class="card-icon lilac" aria-hidden="true"><UserX size={18} /></span>
          <div>
            <h2>{t('Accounts')}</h2>
            <p>{t('Find a registered account by email to block or unblock it.')}</p>
          </div>
        </div>
      </div>
      <form
        class="row search-row"
        role="search"
        onsubmit={(e) => {
          e.preventDefault();
          void action(searchAccounts, false);
        }}
      >
        <Field class="grow" label={t('Email')} hideLabel>
          <Input type="email" required placeholder="name@example.org" bind:value={email} />
        </Field>
        <button class="btn" disabled={busy}
          ><Search size={16} aria-hidden="true" />{t('Search')}</button
        >
      </form>
      {#if accounts.length}
        <ul class="list">
          {#each accounts as user (user.id)}
            <li class="list-row">
              <div>
                <strong>{user.name}</strong>
                <small>{user.email}</small>
              </div>
              {#if user.blocked}<span class="status-pill blocked">{t('Blocked')}</span>{/if}
              <button
                class="btn btn-sm {user.blocked ? '' : 'btn-danger'}"
                disabled={busy}
                onclick={() =>
                  void action(async () => {
                    await api('/v1/admin/accounts/' + user.id + '/ban', 'PUT', {
                      blocked: !user.blocked,
                    });
                    await searchAccounts();
                  })}>{t(user.blocked ? 'Unblock account' : 'Block account')}</button
              >
            </li>
          {/each}
        </ul>
      {:else if searched}
        <p class="subtle results">{t('No results')}</p>
      {/if}
    </div>

    <div class="card">
      <div class="card-header">
        <div class="card-title">
          <span class="card-icon danger" aria-hidden="true"><ShieldBan size={18} /></span>
          <div>
            <h2>{t('Network blocks')}</h2>
            <p>{t('Networks cooling down after abuse. They unblock automatically.')}</p>
          </div>
        </div>
        <button class="btn btn-sm" disabled={busy} onclick={() => void action(loadBlocks, false)}
          ><RefreshCw size={15} aria-hidden="true" />{t('Refresh')}</button
        >
      </div>
      {#if blocks.length}
        <ul class="list">
          {#each blocks as block (block.scope)}
            <li class="list-row">
              <div>
                <strong><code translate="no">{block.scope}</code></strong>
                <small
                  >{t('Until {time}', {
                    time: new Date(block.expires_at).toLocaleString(data.locale),
                  })}</small
                >
              </div>
              <button
                class="btn btn-sm"
                disabled={busy}
                onclick={() =>
                  void action(async () => {
                    await api('/v1/admin/blocks/' + encodeURIComponent(block.scope), 'DELETE');
                    await loadBlocks();
                  })}>{t('Unblock')}</button
              >
            </li>
          {/each}
        </ul>
      {:else}
        <p class="subtle results">{t(blocksLoaded ? 'No networks are blocked.' : 'Loading…')}</p>
      {/if}
    </div>
  </div>

  <div
    class="stack"
    role="tabpanel"
    id="panel-privacy"
    aria-labelledby="tab-privacy"
    hidden={tab !== 'privacy'}
  >
    <div class="card">
      <div class="card-header">
        <div>
          <h2>{t('Erasure requests')}</h2>
          <p>{t('People who asked for their data to be deleted.')}</p>
        </div>
        <span class="pill accent">{data.erasure.length}</span>
      </div>
      {#if data.erasure.length}
        <ul class="list">
          {#each data.erasure as item (item.id)}
            <li class="list-row">
              <div>
                <strong>{item.kind}</strong>
                <small>{new Date(item.created_at).toLocaleString(data.locale)}</small>
              </div>
              <button
                class="btn btn-sm btn-danger"
                disabled={busy}
                onclick={() => {
                  if (window.confirm(t('Permanently erase this subject’s data?')))
                    void action(() => api('/v1/admin/erasure/' + item.id + '/complete', 'POST'));
                }}>{t('Complete erasure')}</button
              >
            </li>
          {/each}
        </ul>
      {:else}
        <p class="empty-state">{t('No pending requests.')}</p>
      {/if}
    </div>
  </div>

  <div
    class="stack"
    role="tabpanel"
    id="panel-backups"
    aria-labelledby="tab-backups"
    hidden={tab !== 'backups'}
  >
    <div class="card">
      <div class="card-header">
        <div class="card-title">
          <span class="card-icon sky" aria-hidden="true"><Archive size={18} /></span>
          <div>
            <h2>{t('Backups')}</h2>
            <p>{t('Backups require maintenance mode and a backup key.')}</p>
          </div>
        </div>
        <button
          class="btn btn-primary"
          disabled={busy}
          onclick={() => void action(() => api('/v1/admin/backups', 'POST'))}
          ><Plus size={16} aria-hidden="true" />{t('Create backup')}</button
        >
      </div>
      {#if data.backups.items.length}
        <ul class="list">
          {#each data.backups.items as item (item.id)}
            <li class="list-row">
              <div>
                <strong>{new Date(item.created).toLocaleString(data.locale)}</strong>
                <small>{formatSize(item.size)}</small>
              </div>
              <a
                class="btn btn-sm"
                href={resolve('/v1/[...path]', { path: 'admin/backups/' + item.id })}
                download><Download size={15} aria-hidden="true" />{t('Download')}</a
              >
            </li>
          {/each}
        </ul>
      {:else}
        <p class="empty-state">{t('No backups yet.')}</p>
      {/if}
      {#if data.backups.cursor}<form class="row row-end more" action="#backups">
          <button class="btn btn-sm" name="cursor" value={data.backups.cursor}
            >{t('Next page')}</button
          >
        </form>{/if}
    </div>

    <form class="card stack-sm" method="POST" onsubmit={restore}>
      <div class="card-header">
        <div class="card-title">
          <span class="card-icon butter" aria-hidden="true"><Upload size={18} /></span>
          <div>
            <h2>{t('Import backup')}</h2>
            <p>{t('Restores into an empty instance running in maintenance mode.')}</p>
          </div>
        </div>
      </div>
      <Field label={t('Import backup')} hideLabel>
        <FileInput name="archive" accept=".backup" required />
      </Field>
      <div class="row row-end">
        <button class="btn" disabled={busy || !ready}
          ><Upload size={16} aria-hidden="true" />{t('Import backup')}</button
        >
      </div>
    </form>
  </div>
</div>
<Toast bind:this={notice} />

<style>
  .details-body h2 {
    font-size: 15px;
  }

  .search-row {
    margin-block-end: 8px;
  }

  .search-row :global(.grow) {
    flex: 1 1 240px;
  }

  .results {
    padding-block: 8px;
  }

  .more {
    margin-block-start: 12px;
  }

  [role='tabpanel'][hidden] {
    display: none;
  }
</style>
