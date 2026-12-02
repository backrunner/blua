<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { MediaQuery } from 'svelte/reactivity';
  import { translate, type BluaThemeMode } from '@blua/embed';
  import { calloutsPlugin } from '@blua/embed/plugins/callouts';
  import { Check, Copy, Monitor, RotateCcw, Smartphone } from 'lucide-svelte';
  import { embedCode, embedThemeTokens } from '#lib/embed-code.js';
  import { Field, Input, Segmented, Select, Switch } from '#lib/forms/index.js';
  import type { PageData } from './$types';
  let { data }: { data: PageData } = $props();
  const t = (k: string) => translate(data.locale, k);
  // The controls start from the URL (?site=) or the first site, then stay user-owned.
  const initialSite = untrack(() => {
    const requested = page.url.searchParams.get('site');
    return data.sites.find((s) => s.key === requested)?.key ?? data.sites[0]?.key ?? '';
  });
  let site = $state(initialSite),
    key = $state('/demo'),
    live = $state(false),
    phone = $state(false),
    failed = $state(false);
  const selectedSite = $derived(data.sites.find((s) => s.key === site));
  const canLivePreview = $derived(Boolean(selectedSite?.origins.includes(data.publicOrigin)));
  $effect(() => {
    if (live && !canLivePreview) live = false;
  });
  let mode = $state<'element' | 'iframe'>('element');
  let theme = $state<BluaThemeMode>('auto');
  let buttonColor = $state('');
  const systemDark = new MediaQuery('(prefers-color-scheme: dark)');
  // sRGB equivalents of the default primary colors for native color pickers.
  const defaultButtonColor = $derived(
    theme === 'dark' || (theme === 'auto' && systemDark.current) ? '#f599a5' : '#e07081',
  );
  let cardRadius = $state<number>();
  const themeTokens = $derived(embedThemeTokens(buttonColor, cardRadius));
  let callouts = $state(false);
  let copied = $state('');
  let source = $state<HTMLElement>();
  const snippet = $derived(
    embedCode(
      mode,
      {
        endpoint: data.publicOrigin,
        siteKey: site,
        pageKey: key,
        locale: data.locale,
        theme,
        ...(Object.keys(themeTokens).length ? { themeTokens } : {}),
      },
      callouts,
    ),
  );
  async function copy() {
    const value = snippet;
    try {
      await navigator.clipboard.writeText(value);
      copied = value;
    } catch {
      // Fall back to selecting the code so the user can copy it manually.
      if (source) getSelection()?.selectAllChildren(source);
    }
  }
  async function load() {
    try {
      await import('@blua/embed/register');
      failed = false;
    } catch {
      failed = true;
    }
  }
  onMount(() => {
    void load();
  });
  const themes = [
    ['auto', 'System'],
    ['light', 'Light'],
    ['dark', 'Dark'],
  ] as const;
  const showLive = $derived(live && canLivePreview && site !== '' && key !== '');
</script>

<svelte:head><title>{t('Components')} | Blua</title></svelte:head>
<div class="page">
  <header class="page-header">
    <div>
      <div class="eyebrow">{t('Embed')}</div>
      <h1>{t('Components')}</h1>
      <p class="page-subtitle">
        {t('Style the comment widget, preview it, and copy the code for your site.')}
      </p>
    </div>
  </header>

  <div class="workbench">
    <aside class="card controls" aria-label={t('Widget settings')}>
      <section aria-labelledby="content-heading">
        <h2 class="group-title" id="content-heading">{t('Content')}</h2>
        {#if data.sites.length}
          <Field label={t('Site')}>
            <Select bind:value={site}>
              {#each data.sites as s (s.key)}<option value={s.key}>{s.name} · {s.key}</option
                >{/each}
            </Select>
          </Field>
        {:else}
          <p class="alert info">
            <span
              >{t('Add a site to preview real comments and get embed code.')}
              <a href={resolve('/settings')}>{t('Add site')}</a></span
            >
          </p>
        {/if}
        <Field label={t('Page key')} hint={t('A stable ID for the page, such as its path.')}>
          <Input bind:value={key} spellcheck="false" autocapitalize="off" />
        </Field>
        <Segmented
          label={t('Preview data')}
          block
          bind:value={live}
          options={[
            { value: false, label: t('Sample') },
            { value: true, label: t('Live'), disabled: !canLivePreview },
          ]}
        />
      </section>

      <section aria-labelledby="appearance-heading">
        <h2 class="group-title" id="appearance-heading">{t('Appearance')}</h2>
        <Segmented
          label={t('Theme')}
          block
          bind:value={theme}
          options={themes.map(([value, label]) => ({ value, label: t(label) }))}
        />
        <div class="style-fields">
          <Field label={t('Button color')}>
            <Input
              type="color"
              value={buttonColor || defaultButtonColor}
              oninput={(event) => (buttonColor = event.currentTarget.value)}
            />
          </Field>
          <Field label={t('Card radius (px)')}>
            <Input
              class="radius"
              type="number"
              min="0"
              step="any"
              placeholder="18"
              bind:value={cardRadius}
            />
          </Field>
          {#if buttonColor || cardRadius !== undefined}
            <button
              class="btn btn-ghost reset"
              type="button"
              onclick={() => {
                buttonColor = '';
                cardRadius = undefined;
              }}><RotateCcw size={15} aria-hidden="true" />{t('Reset styles')}</button
            >
          {/if}
        </div>
        <Switch label={t('Markdown callouts')} bind:checked={callouts} />
      </section>
    </aside>

    <div class="stack preview-column">
      <section class="card preview-card" aria-labelledby="preview-heading">
        <div class="card-header">
          <div>
            <h2 id="preview-heading">{t('Preview')}</h2>
            <p>
              {t(
                showLive
                  ? 'Live comments — posts here are real.'
                  : 'Sample comments — nothing is saved.',
              )}
            </p>
          </div>
          <Segmented
            label={t('Viewport')}
            hideLabel
            bind:value={phone}
            options={[
              { value: false, label: t('Desktop'), icon: Monitor },
              { value: true, label: t('Phone'), icon: Smartphone },
            ]}
          />
        </div>
        <div class="stage" class:phone>
          {#if failed}
            <div class="empty-state">
              <strong>{t('Comments could not be loaded')}</strong>
              <button class="btn" onclick={() => void load()}>{t('Try again')}</button>
            </div>
          {:else}
            {#key JSON.stringify([site, key, showLive])}<blua-comments
                endpoint={data.publicOrigin}
                site-key={showLive ? site : 'preview'}
                page-key={key || '/demo'}
                preview={showLive ? undefined : true}
                locale={data.locale}
                {theme}
                {themeTokens}
                plugins={callouts ? [calloutsPlugin] : []}
              ></blua-comments>{/key}
          {/if}
        </div>
      </section>

      <section class="card" aria-labelledby="code-heading">
        <div class="card-header">
          <div>
            <h2 id="code-heading">{t('Embed code')}</h2>
            <p>
              {t(
                mode === 'element'
                  ? 'Paste where the comments should appear. Best for sites you control.'
                  : 'For CMSs that only accept iframes. Register the parent origin first.',
              )}
            </p>
          </div>
          <Segmented
            label={t('Integration')}
            hideLabel
            bind:value={mode}
            options={[
              { value: 'element', label: 'Web Component' },
              { value: 'iframe', label: 'iframe' },
            ]}
          />
        </div>
        {#if site}
          <div class="code-frame">
            <pre bind:this={source} aria-label={t('HTML code')}><code translate="no">{snippet}</code
              ></pre>
            <button class="btn btn-primary copy" type="button" onclick={copy}>
              {#if copied === snippet}<Check size={16} aria-hidden="true" />{t(
                  'Copied',
                )}{:else}<Copy size={16} aria-hidden="true" />{t('Copy code')}{/if}
            </button>
          </div>
          <span class="sr-only" role="status">{copied === snippet ? t('Copied') : ''}</span>
        {:else}
          <p class="empty-state">{t('Add a site to preview real comments and get embed code.')}</p>
        {/if}
      </section>
    </div>
  </div>
</div>

<style>
  .workbench {
    display: grid;
    grid-template-columns: 320px minmax(0, 1fr);
    align-items: start;
    gap: 20px;
  }

  .controls {
    position: sticky;
    inset-block-start: 24px;
    display: grid;
    /* Never taller than the window, so every control stays reachable while
       the long preview scrolls. */
    max-height: calc(100vh - 48px);
    max-height: calc(100dvh - 48px);
    gap: 22px;
    padding: 20px;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
  }

  .controls > section {
    display: grid;
    min-width: 0;
    gap: 14px;
  }

  .controls > section + section {
    padding-block-start: 20px;
    border-block-start: 1px solid var(--line);
  }

  .controls .group-title {
    color: var(--ink-subtle);
    font-size: 11px;
    font-weight: 800;
    text-transform: uppercase;
  }

  .style-fields {
    display: flex;
    align-items: flex-end;
    flex-wrap: wrap;
    gap: 12px;
  }

  .style-fields :global(.radius) {
    width: 96px;
  }

  .reset {
    padding-inline: 8px;
  }

  .preview-column {
    min-width: 0;
  }

  .preview-card {
    padding-block-end: 22px;
  }

  .stage {
    min-width: 0;
    padding: 20px;
    border: 1px dashed var(--line-strong);
    border-radius: var(--radius-card);
    background:
      radial-gradient(circle at 1px 1px, var(--line) 1px, transparent 0) 0 0 / 16px 16px,
      var(--canvas);
  }

  .stage.phone {
    padding-inline: max(20px, calc((100% - 390px) / 2));
  }

  .code-frame {
    position: relative;
    min-width: 0;
  }

  pre {
    max-height: 340px;
    margin: 0;
    overflow: auto;
    padding: 16px 18px;
    padding-block-end: 60px;
    border: 1px solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface-muted);
    font-size: 12.5px;
    line-height: 1.6;
  }

  pre code {
    padding: 0;
    background: none;
    white-space: pre;
  }

  .copy {
    position: absolute;
    inset-block-end: 12px;
    inset-inline-end: 12px;
  }

  @media (max-width: 64rem) {
    .workbench {
      grid-template-columns: minmax(0, 1fr);
    }

    /* Above the preview, the two groups sit side by side when there is room. */
    .controls {
      position: static;
      max-height: none;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr));
      align-items: start;
      gap: 22px 32px;
      overflow: visible;
    }

    .controls > section + section {
      padding-block-start: 0;
      border-block-start: 0;
    }
  }

  @media (max-width: 40rem) {
    .preview-card {
      padding-inline: 12px;
    }

    .preview-card .card-header {
      padding-inline: 6px;
    }

    .stage,
    .stage.phone {
      padding: 0;
      border: 0;
      background: none;
    }
  }
</style>
