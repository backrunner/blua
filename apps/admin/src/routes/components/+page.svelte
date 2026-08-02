<script lang="ts">
  import { Monitor, RadioTower, RotateCcw, Smartphone, Sparkles } from 'lucide-svelte';
  import { onMount } from 'svelte';

  type PreviewSize = 'desktop' | 'phone';
  type LoadState = 'loading' | 'ready' | 'error';
  type DemoMode = 'live' | 'preview';

  let loadState: LoadState = $state('loading');
  let previewSize: PreviewSize = $state('desktop');
  let demoMode: DemoMode = $state('live');
  let mounted = false;

  async function loadEmbed(): Promise<void> {
    loadState = 'loading';
    try {
      await import('@blua/embed/register');
      if (mounted) loadState = 'ready';
    } catch {
      if (mounted) loadState = 'error';
    }
  }

  onMount(() => {
    mounted = true;
    void loadEmbed();
    return () => {
      mounted = false;
    };
  });
</script>

<svelte:head>
  <title>Components | Blua</title>
  <meta name="description" content="Blua visitor component preview" />
</svelte:head>

<div class="components-page">
  <header class="page-header">
    <div>
      <div class="eyebrow">Visitor experience</div>
      <h1>Components</h1>
      <p class="page-subtitle">The default conversation surface across Blua sites.</p>
    </div>
    <span class="mode-badge" class:live={demoMode === 'live'}>
      {#if demoMode === 'live'}
        <RadioTower size={15} strokeWidth={2} aria-hidden="true" />
        Live demo
        <small>Local API</small>
      {:else}
        <Sparkles size={15} strokeWidth={2} aria-hidden="true" />
        UI prototype
        <small>Local state</small>
      {/if}
    </span>
  </header>

  <section class="preview-section" aria-labelledby="preview-heading">
    <header class="preview-toolbar">
      <div>
        <span class="section-kicker">Comments</span>
        <h2 id="preview-heading">{demoMode === 'live' ? 'Live API preview' : 'Local preview'}</h2>
      </div>

      <div class="toolbar-controls">
        <div class="segmented" role="group" aria-label="Demo data source">
          <button
            class:active={demoMode === 'live'}
            type="button"
            aria-pressed={demoMode === 'live'}
            onclick={() => (demoMode = 'live')}
          >
            Live API
          </button>
          <button
            class:active={demoMode === 'preview'}
            type="button"
            aria-pressed={demoMode === 'preview'}
            onclick={() => (demoMode = 'preview')}
          >
            Local preview
          </button>
        </div>

        <div class="segmented icons" role="group" aria-label="Preview width">
          <button
            class:active={previewSize === 'desktop'}
            type="button"
            title="Desktop preview"
            aria-label="Desktop preview"
            aria-pressed={previewSize === 'desktop'}
            onclick={() => (previewSize = 'desktop')}
          >
            <Monitor size={18} strokeWidth={2} aria-hidden="true" />
          </button>
          <button
            class:active={previewSize === 'phone'}
            type="button"
            title="Phone preview"
            aria-label="Phone preview"
            aria-pressed={previewSize === 'phone'}
            onclick={() => (previewSize = 'phone')}
          >
            <Smartphone size={18} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>

    <div class="preview-rail">
      <div class="preview-canvas" class:phone={previewSize === 'phone'}>
        <article class="article-context">
          <span>Field notes · 6 min read</span>
          <h3>Designing calmer conversations</h3>
          <p>
            A thoughtful discussion should feel close to the story, with enough rhythm and space for
            every voice to be easy to follow.
          </p>
        </article>

        <div class="component-mount">
          {#if loadState === 'ready'}
            {#if demoMode === 'live'}
              <blua-comments
                endpoint="http://127.0.0.1:8787"
                site-key="pk_demo"
                page-key="/demo"
                page-title="Blua demo"
                heading="Conversation"
              ></blua-comments>
            {:else}
              <blua-comments preview heading="Conversation"></blua-comments>
            {/if}
          {:else if loadState === 'error'}
            <div class="preview-error" role="alert">
              <strong>Component preview could not load.</strong>
              <button type="button" onclick={() => void loadEmbed()}>
                <RotateCcw size={16} strokeWidth={2} aria-hidden="true" />
                Retry
              </button>
            </div>
          {:else}
            <div class="preview-loading" role="status">
              <span aria-hidden="true"></span>
              Loading preview
            </div>
          {/if}
        </div>
      </div>
    </div>
  </section>
</div>

<style>
  .components-page {
    min-width: 0;
  }

  h1,
  h2,
  h3,
  p {
    margin: 0;
  }

  .page-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 24px;
  }

  .eyebrow,
  .section-kicker {
    color: var(--accent-strong);
    font-size: 11px;
    font-weight: 800;
    text-transform: uppercase;
  }

  .eyebrow {
    margin-block-end: 7px;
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

  .mode-badge {
    display: inline-flex;
    min-height: 44px;
    flex: 0 0 auto;
    align-items: center;
    gap: 7px;
    padding: 7px 8px 7px 13px;
    border: 1px solid color-mix(in oklch, var(--accent) 18%, var(--line));
    border-radius: var(--radius-control);
    background: var(--accent-soft);
    color: var(--accent-strong);
    font-size: 12px;
    font-weight: 750;
    box-shadow: var(--shadow-control);
  }

  .mode-badge.live {
    border-color: color-mix(in oklch, var(--mint-strong) 22%, var(--line));
    background: var(--mint-soft);
    color: var(--mint-strong);
  }

  .mode-badge small {
    padding: 5px 8px;
    border-radius: 8px;
    background: var(--surface);
    color: var(--ink-muted);
    font-size: 10px;
    font-weight: 750;
  }

  .preview-section {
    padding-block-start: 40px;
  }

  .preview-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 16px;
    margin-block-end: 16px;
  }

  h2 {
    margin-block-start: 3px;
    font-size: 18px;
    font-weight: 760;
    line-height: 1.3;
  }

  .toolbar-controls {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
  }

  .segmented {
    display: flex;
    gap: 3px;
    padding: 3px;
    border: 1px solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    box-shadow: var(--shadow-control);
  }

  .segmented button {
    display: inline-flex;
    min-width: 44px;
    min-height: 44px;
    align-items: center;
    justify-content: center;
    padding: 0 12px;
    border: 0;
    border-radius: 9px;
    background: transparent;
    color: var(--ink-muted);
    cursor: pointer;
    font-size: 12px;
    font-weight: 750;
  }

  .segmented.icons button {
    padding: 0;
  }

  .segmented button:hover {
    background: var(--surface-hover);
    color: var(--ink);
  }

  .segmented button.active {
    background: var(--accent-soft);
    color: var(--accent-strong);
  }

  .preview-rail {
    display: grid;
    min-width: 0;
    min-height: 720px;
    justify-items: center;
    padding: 34px;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: var(--radius-card);
    background: color-mix(in oklch, var(--surface-muted) 68%, var(--surface));
    box-shadow: var(--shadow-card);
  }

  .preview-canvas {
    width: min(100%, 850px);
    min-width: 0;
    padding: 42px;
    border: 1px solid color-mix(in oklch, var(--line) 85%, transparent);
    border-radius: var(--radius-card);
    background: var(--surface);
    box-shadow: var(--shadow-card);
  }

  .preview-canvas.phone {
    width: min(100%, 390px);
    padding: 22px 16px;
  }

  .article-context {
    max-width: 680px;
    margin: 0 auto 36px;
  }

  .article-context > span {
    color: var(--accent-strong);
    font-size: 11px;
    font-weight: 750;
  }

  .article-context h3 {
    margin-block-start: 8px;
    font-size: 25px;
    font-weight: 780;
    line-height: 1.25;
    text-wrap: balance;
  }

  .article-context p {
    margin-block-start: 10px;
    color: var(--ink-muted);
    font-size: 14px;
    line-height: 1.65;
    text-wrap: pretty;
  }

  .phone .article-context {
    margin-block-end: 26px;
  }

  .phone .article-context h3 {
    font-size: 22px;
  }

  .component-mount {
    min-width: 0;
  }

  blua-comments {
    width: 100%;
  }

  .preview-loading,
  .preview-error {
    display: grid;
    min-height: 260px;
    place-content: center;
    justify-items: center;
    gap: 12px;
    border: 1px dashed var(--line-strong);
    border-radius: var(--radius-card);
    color: var(--ink-muted);
    font-size: 13px;
    text-align: center;
  }

  .preview-loading span {
    width: 24px;
    height: 24px;
    border: 3px solid var(--accent-soft);
    border-block-start-color: var(--accent);
    border-radius: 50%;
    animation: spin 700ms linear infinite;
  }

  .preview-error strong {
    color: var(--ink);
    font-size: 14px;
  }

  .preview-error button {
    display: inline-flex;
    min-height: 44px;
    align-items: center;
    gap: 8px;
    padding-inline: 14px;
    border: 0;
    border-radius: var(--radius-control);
    background: var(--accent);
    color: white;
    cursor: pointer;
    font-size: 13px;
    font-weight: 750;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .segmented button,
    .preview-error button {
      transition:
        background-color 140ms ease-out,
        color 140ms ease-out,
        scale 140ms ease-out;
    }

    .segmented button:active,
    .preview-error button:active {
      scale: 0.96;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .preview-loading span {
      animation: none;
      border-color: var(--accent);
    }
  }

  @media (max-width: 44rem) {
    .page-header {
      align-items: flex-start;
      flex-direction: column;
      gap: 16px;
    }

    .mode-badge {
      align-self: flex-start;
    }

    .preview-section {
      padding-block-start: 34px;
    }

    .preview-rail {
      min-height: 0;
      padding: 0;
      border: 0;
      border-radius: 0;
      background: transparent;
      box-shadow: none;
    }

    .preview-canvas,
    .preview-canvas.phone {
      width: 100%;
      padding: 24px 0 0;
      border: 0;
      border-radius: 0;
      background: transparent;
      box-shadow: none;
    }
  }

  @media (max-width: 27rem) {
    h1 {
      font-size: 28px;
    }

    .preview-toolbar {
      align-items: flex-end;
    }

    .preview-canvas,
    .preview-canvas.phone {
      padding-block-start: 20px;
    }

    .article-context {
      padding-inline: 4px;
    }
  }
</style>
