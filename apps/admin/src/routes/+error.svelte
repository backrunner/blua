<script lang="ts">
  import { translate } from '@blua/embed';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { ArrowLeft, CloudRainWind, RotateCcw, SearchX, ShieldAlert } from 'lucide-svelte';
  const t = (k: string) => translate(page.data.locale ?? 'en', k);
  const kind = $derived(
    page.status === 404 ? 'missing' : page.status === 403 ? 'forbidden' : 'failed',
  );
  const title = $derived(
    kind === 'missing'
      ? t('Page not found')
      : kind === 'forbidden'
        ? t('You don’t have access to this page')
        : t('Something went wrong'),
  );
  const detail = $derived(
    kind === 'missing'
      ? t('The page you’re looking for doesn’t exist or has moved.')
      : kind === 'forbidden'
        ? t('Sign in with an account that can open it.')
        : t('The server could not complete the request. Try again in a moment.'),
  );
</script>

<svelte:head>
  <title>{title} · {page.status} | Blua</title>
</svelte:head>

<!-- Rendered inside the layout's <main>, so this is a plain container. -->
<div class="error-page">
  <div class="error-mark" aria-hidden="true">
    {#if kind === 'missing'}<SearchX
        size={22}
        strokeWidth={2}
      />{:else if kind === 'forbidden'}<ShieldAlert
        size={22}
        strokeWidth={2}
      />{:else}<CloudRainWind size={22} strokeWidth={2} />{/if}
  </div>
  <p class="error-code">{t('Error')} {page.status}</p>
  <h1>{title}</h1>
  <p class="error-detail">{detail}</p>

  <div class="error-actions">
    {#if kind === 'failed'}
      <button class="btn" type="button" onclick={() => location.reload()}>
        <RotateCcw size={16} aria-hidden="true" />
        {t('Try again')}
      </button>
    {/if}
    <a class="btn btn-primary" href={resolve('/')}>
      <ArrowLeft size={17} strokeWidth={2} aria-hidden="true" />
      {t('Return home')}
    </a>
  </div>
</div>

<style>
  .error-page {
    display: grid;
    min-height: calc(100vh - 106px);
    place-content: center;
    justify-items: center;
    padding: 48px 24px;
    text-align: center;
  }

  .error-mark {
    display: grid;
    width: 60px;
    height: 60px;
    margin-block-end: 22px;
    place-items: center;
    border: 1px solid color-mix(in oklch, var(--danger) 16%, var(--line));
    border-radius: var(--radius-card);
    background: var(--danger-soft);
    color: var(--danger);
    box-shadow: var(--shadow-control);
  }

  .error-code {
    margin: 0;
    color: var(--danger);
    font-family: var(--font-mono);
    font-size: 12px;
    font-weight: 750;
  }

  .error-detail {
    max-width: 44ch;
    margin: 8px 0 0;
    color: var(--ink-muted);
    font-size: 15px;
    text-wrap: pretty;
  }

  .error-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 10px;
    margin-block-start: 22px;
  }

  h1 {
    max-width: 24ch;
    margin: 8px 0 0;
    font-size: 32px;
    font-weight: 780;
    line-height: 1.2;
    overflow-wrap: break-word;
    text-wrap: balance;
  }

  @media (max-width: 56rem) {
    .error-page {
      min-height: 55vh;
    }
  }

  @media (max-width: 27rem) {
    .error-page {
      padding-inline: 20px;
    }

    h1 {
      font-size: 27px;
    }
  }
</style>
