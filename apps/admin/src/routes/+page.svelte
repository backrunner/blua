<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import {
    Activity,
    Boxes,
    CircleCheck,
    CircleX,
    Database,
    Gauge,
    RefreshCw,
    ServerCog,
    TriangleAlert,
  } from 'lucide-svelte';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
  let refreshing = $state(false);
  let refreshMessage = $state('');

  const readyChecks = $derived(data.api.checks.filter((check) => check.status === 'ok').length);

  function stateLabel(state: PageData['api']['state']): string {
    if (state === 'operational') return 'Operational';
    if (state === 'degraded') return 'Degraded';
    return 'Unavailable';
  }

  async function refresh(): Promise<void> {
    if (refreshing) return;
    refreshing = true;
    refreshMessage = 'Refreshing system status.';
    try {
      await invalidateAll();
      refreshMessage = `Status updated. API is ${stateLabel(data.api.state).toLowerCase()}.`;
    } catch {
      refreshMessage = 'Status refresh failed. The previous result remains visible.';
    } finally {
      refreshing = false;
    }
  }
</script>

<svelte:head>
  <title>System status | Blua</title>
  <meta name="description" content="Blua system status" />
</svelte:head>

<div class="status-page" aria-busy={refreshing}>
  <p class="sr-only" role="status">{refreshMessage}</p>

  <header class="page-header" id="overview">
    <div>
      <div class="eyebrow">{data.runtime.environment} environment</div>
      <h1>System status</h1>
      <p class="page-subtitle">Worker health and storage readiness at a glance.</p>
    </div>
    <div class="header-actions">
      <div class="last-check">
        <span>Last checked</span>
        <time datetime={data.api.checkedAt}>{data.api.checkedAt.slice(11, 19)} UTC</time>
      </div>
      <button
        class="icon-button"
        type="button"
        title={refreshing ? 'Refreshing status' : 'Refresh status'}
        aria-label={refreshing ? 'Refreshing status' : 'Refresh status'}
        disabled={refreshing}
        onclick={refresh}
      >
        <RefreshCw
          class={refreshing ? 'spinning' : ''}
          size={18}
          strokeWidth={2}
          aria-hidden="true"
        />
      </button>
    </div>
  </header>

  <section class="status-band" aria-labelledby="status-summary-heading">
    <h2 class="sr-only" id="status-summary-heading">Status summary</h2>
    <div class="metric">
      <span class="metric-icon pink" aria-hidden="true">
        <Activity size={18} strokeWidth={2} />
      </span>
      <span>
        <span class="metric-label">API Worker</span>
        <strong class="state-value {data.api.state}">
          {#if data.api.state === 'operational'}
            <CircleCheck size={18} strokeWidth={2} aria-hidden="true" />
          {:else if data.api.state === 'degraded'}
            <TriangleAlert size={18} strokeWidth={2} aria-hidden="true" />
          {:else}
            <CircleX size={18} strokeWidth={2} aria-hidden="true" />
          {/if}
          {stateLabel(data.api.state)}
        </strong>
      </span>
    </div>
    <div class="metric">
      <span class="metric-icon mint" aria-hidden="true">
        <Database size={18} strokeWidth={2} />
      </span>
      <span>
        <span class="metric-label">Storage probes</span>
        <strong>{readyChecks} of {data.api.checks.length} ready</strong>
      </span>
    </div>
    <div class="metric">
      <span class="metric-icon sky" aria-hidden="true">
        <Gauge size={18} strokeWidth={2} />
      </span>
      <span>
        <span class="metric-label">Binding latency</span>
        <strong>{data.api.latencyMs === null ? 'Not available' : `${data.api.latencyMs} ms`}</strong
        >
      </span>
    </div>
  </section>

  {#if data.api.state !== 'operational'}
    <section class="service-notice {data.api.state}" aria-labelledby="service-notice-heading">
      <div class="notice-icon" aria-hidden="true">
        {#if data.api.state === 'degraded'}
          <TriangleAlert size={19} strokeWidth={2} />
        {:else}
          <CircleX size={19} strokeWidth={2} />
        {/if}
      </div>
      <div>
        <h2 id="service-notice-heading">
          {data.api.state === 'degraded'
            ? 'Some health checks failed'
            : 'API status is unavailable'}
        </h2>
        <p>
          {data.api.state === 'degraded'
            ? 'Review storage readiness before making operational changes.'
            : 'The admin worker could not read the API health endpoint. Displayed data may be stale.'}
        </p>
      </div>
    </section>
  {/if}

  <section class="section" id="storage" aria-labelledby="storage-heading">
    <div class="section-heading">
      <div class="heading-icon" aria-hidden="true">
        <Database size={18} strokeWidth={2} />
      </div>
      <div>
        <h2 id="storage-heading">Storage readiness</h2>
        <p>Reported through the API service binding</p>
      </div>
    </div>

    <div class="table-frame">
      <table>
        <caption class="sr-only">Storage dependency health checks</caption>
        <thead>
          <tr>
            <th scope="col">Dependency</th>
            <th scope="col">Binding</th>
            <th scope="col">Observed state</th>
          </tr>
        </thead>
        <tbody>
          {#if data.api.checks.length > 0}
            {#each data.api.checks as check (check.name)}
              <tr>
                <td>
                  <span class="dependency-name">
                    <span class="row-marker {check.status}" aria-hidden="true"></span>
                    {check.name === 'control-d1' ? 'Control database' : 'Primary data shard'}
                  </span>
                </td>
                <td
                  ><code translate="no">{check.name === 'control-d1' ? 'CONTROL' : 'DATA_00'}</code
                  ></td
                >
                <td>
                  <span class="table-state {check.status}">
                    {#if check.status === 'ok'}
                      <CircleCheck size={15} strokeWidth={2} aria-hidden="true" />
                    {:else}
                      <CircleX size={15} strokeWidth={2} aria-hidden="true" />
                    {/if}
                    {check.status === 'ok' ? 'Ready' : 'Failed'}
                  </span>
                </td>
              </tr>
            {/each}
          {:else}
            <tr>
              <td><span class="dependency-name">Storage probes</span></td>
              <td><code translate="no">API</code></td>
              <td>
                <span class="table-state unavailable">
                  <CircleX size={15} strokeWidth={2} aria-hidden="true" />
                  Not reported
                </span>
              </td>
            </tr>
          {/if}
        </tbody>
      </table>
    </div>
  </section>

  <section class="section" id="runtime" aria-labelledby="runtime-heading">
    <div class="section-heading">
      <div class="heading-icon secondary" aria-hidden="true">
        <Boxes size={18} strokeWidth={2} />
      </div>
      <div>
        <h2 id="runtime-heading">Runtime boundaries</h2>
        <p>{data.runtime.environment} worker bindings and isolation</p>
      </div>
    </div>

    <ul class="boundary-list" aria-label="Worker boundaries">
      <li class="boundary-row">
        <div class="component-name">
          <span class="component-icon" aria-hidden="true">
            <Activity size={16} strokeWidth={2} />
          </span>
          <span><strong>Admin worker</strong><small>SSR control surface</small></span>
        </div>
        <code translate="no">API</code>
        <span class="boundary-state active">Active</span>
      </li>
      <li class="boundary-row">
        <div class="component-name">
          <span class="component-icon" aria-hidden="true">
            <ServerCog size={16} strokeWidth={2} />
          </span>
          <span><strong>API worker</strong><small>Public and internal HTTP</small></span>
        </div>
        <code translate="no">CONTROL · DATA_00 · EVENTS_QUEUE</code>
        <span class="boundary-state {data.api.state}">{stateLabel(data.api.state)}</span>
      </li>
      <li class="boundary-row">
        <div class="component-name">
          <span class="component-icon" aria-hidden="true">
            <Boxes size={16} strokeWidth={2} />
          </span>
          <span><strong>Jobs worker</strong><small>Queue and scheduled work</small></span>
        </div>
        <code translate="no">EVENTS_QUEUE</code>
        <span class="boundary-state configured">Configured</span>
      </li>
      <li class="boundary-row">
        <div class="component-name">
          <span class="component-icon" aria-hidden="true">
            <Database size={16} strokeWidth={2} />
          </span>
          <span><strong>Assets worker</strong><small>Object gateway</small></span>
        </div>
        <code translate="no">ASSETS_BUCKET</code>
        <span class="boundary-state isolated">Isolated</span>
      </li>
    </ul>
  </section>

  <footer class="trace-line">
    <span>Request trace</span>
    <code translate="no">{data.api.requestId}</code>
  </footer>
</div>

<style>
  .status-page {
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

  .page-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 24px;
    scroll-margin-top: 24px;
  }

  .eyebrow {
    margin-block-end: 7px;
    color: var(--accent-strong);
    font-size: 11px;
    font-weight: 800;
    text-transform: uppercase;
  }

  h1,
  h2,
  p {
    margin: 0;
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

  .header-actions {
    display: flex;
    align-items: center;
    gap: 12px;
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

  .icon-button {
    display: grid;
    width: 44px;
    height: 44px;
    padding: 0;
    place-items: center;
    border: 0;
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--accent-strong);
    box-shadow: var(--shadow-control);
    cursor: pointer;
  }

  .icon-button:hover:not(:disabled) {
    background: var(--surface-hover);
    box-shadow: var(--shadow-card-hover);
  }

  .icon-button:disabled {
    cursor: wait;
    opacity: 0.65;
  }

  :global(.spinning) {
    animation: spin 700ms linear infinite;
  }

  .status-band {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 14px;
    margin-block-start: 30px;
  }

  .metric {
    display: flex;
    min-width: 0;
    min-height: 116px;
    align-items: center;
    gap: 14px;
    padding: 19px;
    border: 1px solid color-mix(in oklch, var(--line) 84%, white);
    border-radius: var(--radius-card);
    background: var(--surface);
    box-shadow: var(--shadow-card);
  }

  .metric > span:last-child {
    display: grid;
    min-width: 0;
    gap: 5px;
  }

  .metric-icon {
    display: grid;
    width: 42px;
    height: 42px;
    flex: 0 0 auto;
    place-items: center;
    border-radius: var(--radius-control);
  }

  .metric-icon.pink {
    background: var(--pink-soft);
    color: var(--pink-strong);
  }

  .metric-icon.mint {
    background: var(--mint-soft);
    color: var(--mint-strong);
  }

  .metric-icon.sky {
    background: var(--sky-soft);
    color: var(--sky-strong);
  }

  .metric-label {
    display: block;
    color: var(--ink-muted);
    font-size: 12px;
    font-weight: 700;
  }

  .metric strong {
    font-family: var(--font-mono);
    font-size: 16px;
    font-variant-numeric: tabular-nums;
    font-weight: 700;
    line-height: 1.35;
  }

  .state-value {
    display: flex;
    align-items: center;
    gap: 9px;
  }

  .row-marker {
    flex: 0 0 auto;
    border-radius: 50%;
  }

  .operational,
  .ok {
    color: var(--success);
  }

  .degraded {
    color: var(--warning);
  }

  .failed,
  .unavailable {
    color: var(--danger);
  }

  .service-notice {
    --notice-color: var(--warning);
    display: flex;
    gap: 12px;
    margin-block-start: 16px;
    padding: 16px 18px;
    border: 1px solid color-mix(in oklch, var(--notice-color) 22%, var(--line));
    border-inline-start: 4px solid var(--notice-color);
    border-radius: var(--radius-card);
    background: color-mix(in oklch, var(--notice-color) 9%, var(--surface));
    color: var(--ink);
    box-shadow: var(--shadow-control);
  }

  .service-notice.unavailable {
    --notice-color: var(--danger);
    color: var(--ink);
  }

  .notice-icon {
    display: grid;
    width: 24px;
    height: 24px;
    flex: 0 0 auto;
    place-items: center;
    color: var(--notice-color);
  }

  .service-notice h2 {
    font-size: 14px;
    font-weight: 750;
    line-height: 1.4;
  }

  .service-notice p {
    max-width: 68ch;
    margin-block-start: 3px;
    color: var(--ink-muted);
    font-size: 13px;
    line-height: 1.45;
    text-wrap: pretty;
  }

  .section {
    padding-block-start: 50px;
    scroll-margin-top: 24px;
  }

  .section-heading {
    display: flex;
    align-items: center;
    gap: 13px;
    margin-block-end: 17px;
  }

  .heading-icon {
    display: grid;
    width: 40px;
    height: 40px;
    flex: 0 0 auto;
    place-items: center;
    border-radius: var(--radius-control);
    background: var(--accent-soft);
    color: var(--accent);
  }

  .heading-icon.secondary {
    background: var(--lilac-soft);
    color: var(--lilac-strong);
  }

  h2 {
    font-size: 18px;
    font-weight: 760;
    line-height: 1.3;
    text-wrap: balance;
  }

  .section-heading p {
    margin-block-start: 2px;
    color: var(--ink-muted);
    font-size: 13px;
    line-height: 1.4;
    text-wrap: pretty;
  }

  .table-frame {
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
    padding: 15px 18px;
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

  th:first-child {
    width: 44%;
  }

  th:last-child,
  td:last-child {
    text-align: end;
  }

  tbody tr:last-child td {
    border-bottom: 0;
  }

  .dependency-name {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 14px;
    font-weight: 680;
  }

  .row-marker {
    width: 6px;
    height: 6px;
    background: currentColor;
  }

  code {
    overflow-wrap: anywhere;
    color: var(--ink-muted);
    font-family: var(--font-mono);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }

  .table-state {
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
  }

  .table-state,
  .boundary-state {
    font-size: 12px;
    font-weight: 650;
    line-height: 1.35;
  }

  .table-state.ok {
    color: var(--success);
  }

  .table-state.failed {
    color: var(--danger);
  }

  .boundary-list {
    margin: 0;
    padding: 0 18px;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: var(--radius-card);
    background: var(--surface);
    box-shadow: var(--shadow-card);
    list-style: none;
  }

  .boundary-row {
    display: grid;
    grid-template-columns: minmax(210px, 1.25fr) minmax(220px, 1fr) 110px;
    align-items: center;
    gap: 20px;
    min-height: 78px;
    border-block-end: 1px solid var(--line);
  }

  .boundary-row:last-child {
    border-block-end: 0;
  }

  .component-name {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .component-icon {
    display: grid;
    width: 34px;
    height: 34px;
    flex: 0 0 auto;
    place-items: center;
    border-radius: 11px;
    background: var(--sky-soft);
    color: var(--sky-strong);
  }

  .component-name strong,
  .component-name small {
    display: block;
  }

  .component-name strong {
    font-size: 14px;
    font-weight: 720;
  }

  .component-name small {
    margin-block-start: 2px;
    color: var(--ink-muted);
    font-size: 12px;
    line-height: 1.35;
  }

  .boundary-state {
    justify-self: end;
  }

  .boundary-state.active {
    color: var(--success);
  }

  .boundary-state.configured {
    color: var(--sky-strong);
  }

  .boundary-state.isolated {
    color: var(--ink-muted);
  }

  .trace-line {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
    margin-block-start: 38px;
    color: var(--ink-subtle);
    font-size: 12px;
    line-height: 1.4;
  }

  .trace-line code {
    color: var(--ink-subtle);
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  tbody tr:hover {
    background: color-mix(in oklch, var(--accent) 3%, var(--surface));
  }

  @media (prefers-reduced-motion: no-preference) {
    .icon-button {
      transition:
        scale 140ms ease-out,
        background-color 120ms ease-out,
        box-shadow 120ms ease-out;
    }

    .icon-button:active:not(:disabled) {
      scale: 0.96;
    }

    tbody tr {
      transition: background-color 100ms ease-out;
    }
  }

  @media (forced-colors: active) {
    .icon-button {
      border: 1px solid ButtonText;
    }

    .row-marker {
      forced-color-adjust: auto;
    }
  }

  @media (max-width: 40rem) {
    .page-header {
      align-items: flex-start;
      flex-wrap: wrap;
      gap: 18px;
    }

    .header-actions {
      width: 100%;
      justify-content: space-between;
    }

    .last-check {
      text-align: start;
    }

    .status-band {
      grid-template-columns: 1fr;
      margin-block-start: 28px;
    }

    .metric {
      min-height: 94px;
      padding: 16px;
    }

    .service-notice {
      margin-block-start: 12px;
      padding: 14px 15px;
    }

    th:nth-child(2),
    td:nth-child(2) {
      display: none;
    }

    th:first-child {
      width: 64%;
    }

    .boundary-row {
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 12px;
      padding-block: 14px;
    }

    .boundary-row > code {
      display: none;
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

    .section {
      padding-block-start: 40px;
    }

    th,
    td {
      padding-inline: 12px;
    }
  }
</style>
