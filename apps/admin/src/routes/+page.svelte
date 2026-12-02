<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { resolve } from '$app/paths';
  import {
    Activity,
    ArrowRight,
    CircleCheck,
    CircleDashed,
    CircleX,
    Database,
    Gauge,
    RefreshCw,
    TriangleAlert,
  } from 'lucide-svelte';
  import { translate } from '@blua/embed';
  import type { PageData } from './$types';
  import { originCount } from '#lib/labels.js';
  let { data }: { data: PageData } = $props();
  const t = (key: string, params: Record<string, string | number> = {}) =>
    translate(data.locale, key, params);
  let refreshing = $state(false),
    refreshMessage = $state('');
  const readyChecks = $derived(data.api.checks.filter((c) => c.status === 'ok').length);
  const stateLabel = (s: string) =>
    t(s === 'operational' ? 'Operational' : s === 'degraded' ? 'Degraded' : 'Unavailable');
  const checkLabel = (name: string) =>
    name === 'control-d1'
      ? t('Control database')
      : name.startsWith('data-')
        ? t('Comment data')
        : name;
  async function refresh() {
    if (refreshing) return;
    refreshing = true;
    refreshMessage = '';
    try {
      await invalidateAll();
      refreshMessage = stateLabel(data.api.state);
    } catch {
      refreshMessage = t('Request failed');
    } finally {
      refreshing = false;
    }
  }
  const steps = $derived([
    {
      done: data.sites.length > 0,
      title: 'Add a site',
      text: 'Register the site key and the origins allowed to embed comments.',
      href: resolve('/settings'),
      action: data.sites.length ? 'Manage sites' : 'Add site',
    },
    {
      done: false,
      title: 'Copy the embed code',
      text: 'Preview the widget with your theme, then paste the snippet into your pages.',
      href: resolve('/components'),
      action: 'Open components',
    },
    {
      done: false,
      title: 'Moderate comments',
      text: 'Approve, reject or mark comments as spam and block abusive authors.',
      href: resolve('/comments'),
      action: 'Open comments',
    },
  ]);
</script>

<svelte:head><title>{t('System status')} | Blua</title></svelte:head>
<div class="page" aria-busy={refreshing}>
  <p class="sr-only" role="status">{refreshMessage}</p>
  <header class="page-header">
    <div>
      <div class="eyebrow">{t('Overview')}</div>
      <h1>{t('System status')}</h1>
      <p class="page-subtitle">
        {t('Last checked')} ·
        <time datetime={data.api.checkedAt}
          >{new Date(data.api.checkedAt).toLocaleString(data.locale)}</time
        >
      </p>
    </div>
    <button class="btn" type="button" onclick={refresh} disabled={refreshing}>
      <RefreshCw size={16} class={refreshing ? 'spinning' : ''} aria-hidden="true" />
      {t('Refresh')}
    </button>
  </header>

  {#if data.api.state !== 'operational'}
    <div class="alert {data.api.state === 'degraded' ? 'warning' : ''}" role="alert">
      <TriangleAlert size={18} aria-hidden="true" />
      <span
        >{t(
          data.api.state === 'degraded'
            ? 'Some health checks failed. Review storage readiness before making changes.'
            : 'The API health endpoint could not be read. Displayed data may be stale.',
        )}</span
      >
    </div>
  {/if}

  <section class="metrics" aria-label={t('Storage readiness')}>
    <div class="card metric">
      <span
        class="card-icon {data.api.state === 'operational' ? 'mint' : 'danger'}"
        aria-hidden="true"
      >
        <Activity size={18} />
      </span>
      <div>
        <span class="metric-label">API</span>
        <strong class="state {data.api.state}">
          {#if data.api.state === 'operational'}<CircleCheck size={17} aria-hidden="true" />
          {:else if data.api.state === 'degraded'}<TriangleAlert size={17} aria-hidden="true" />
          {:else}<CircleX size={17} aria-hidden="true" />{/if}
          {stateLabel(data.api.state)}
        </strong>
      </div>
    </div>
    <div class="card metric">
      <span class="card-icon sky" aria-hidden="true"><Database size={18} /></span>
      <div>
        <span class="metric-label">{t('Storage readiness')}</span>
        <strong>{readyChecks} / {data.api.checks.length}</strong>
      </div>
    </div>
    <div class="card metric">
      <span class="card-icon lilac" aria-hidden="true"><Gauge size={18} /></span>
      <div>
        <span class="metric-label">{t('Latency')}</span>
        <strong>{data.api.latencyMs === null ? '–' : data.api.latencyMs + ' ms'}</strong>
      </div>
    </div>
  </section>

  <div class="columns">
    <section class="card" aria-labelledby="start-heading">
      <div class="card-header">
        <div>
          <h2 id="start-heading">{t('Get started')}</h2>
          <p>{t('Three steps to comments on your site.')}</p>
        </div>
      </div>
      <ol class="steps">
        {#each steps as step, index (step.title)}
          <li class:done={step.done}>
            <span class="step-mark" aria-hidden="true">
              {#if step.done}<CircleCheck size={20} />{:else}<CircleDashed size={20} />{/if}
            </span>
            <div>
              <strong>
                <span class="sr-only">{step.done ? t('Done') : index + 1 + '.'}</span>
                {t(step.title)}
              </strong>
              <p>{t(step.text)}</p>
            </div>
            <a class="btn btn-sm" href={step.href}
              >{t(step.action)} <ArrowRight size={14} aria-hidden="true" /></a
            >
          </li>
        {/each}
      </ol>
    </section>

    <section class="card" aria-labelledby="checks-heading">
      <div class="card-header">
        <div>
          <h2 id="checks-heading">{t('Storage readiness')}</h2>
          <p>{t('Reported by the API health endpoint')}</p>
        </div>
      </div>
      {#if data.api.checks.length}
        <ul class="list">
          {#each data.api.checks as check (check.name)}
            <li class="list-row">
              <div>
                <strong>{checkLabel(check.name)}</strong>
                <small><code translate="no">{check.name}</code></small>
              </div>
              <span class="status-pill {check.status === 'ok' ? 'ok' : 'failed'}"
                >{t(check.status === 'ok' ? 'Operational' : 'Degraded')}</span
              >
            </li>
          {/each}
        </ul>
      {:else}
        <p class="empty-state">{t('No checks were reported.')}</p>
      {/if}
      {#if data.sites.length}
        <hr class="divider" />
        <h3 class="mini-heading">{t('Sites')}</h3>
        <ul class="list">
          {#each data.sites as site (site.key)}
            <li class="list-row">
              <div>
                <strong>{site.name}</strong>
                <small><code translate="no">{site.key}</code></small>
              </div>
              <span class="pill">{originCount(data.locale, site.origins)}</span>
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  </div>
</div>

<style>
  .metrics {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
    gap: 16px;
  }

  .metric {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 18px 20px;
  }

  .metric-label {
    display: block;
    color: var(--ink-muted);
    font-size: 12px;
    font-weight: 700;
  }

  .metric strong {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-block-start: 2px;
    font-size: 20px;
    font-variant-numeric: tabular-nums;
    font-weight: 780;
  }

  .state.operational {
    color: var(--success);
  }
  .state.degraded {
    color: var(--warning);
  }
  .state.unavailable {
    color: var(--danger);
  }

  .columns {
    display: grid;
    grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
    align-items: start;
    gap: 20px;
  }

  .steps {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .steps li {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 14px;
    padding-block: 14px;
  }

  .steps li + li {
    border-block-start: 1px solid var(--line);
  }

  .step-mark {
    color: var(--ink-subtle);
  }

  .done .step-mark {
    color: var(--success);
  }

  .steps strong {
    font-size: 14px;
  }

  .done strong {
    color: var(--ink-muted);
  }

  .steps p {
    margin-block-start: 2px;
    color: var(--ink-muted);
    font-size: 13px;
  }

  .mini-heading {
    margin-block: 14px 2px;
    color: var(--ink-subtle);
    font-size: 11px;
    font-weight: 800;
    text-transform: uppercase;
  }

  @media (max-width: 64rem) {
    .columns {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  @media (max-width: 30rem) {
    .steps li {
      grid-template-columns: auto minmax(0, 1fr);
    }

    .steps .btn {
      grid-column: 2;
      justify-self: start;
    }
  }
</style>
