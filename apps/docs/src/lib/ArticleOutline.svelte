<script lang="ts">
  import { afterNavigate } from '$app/navigation';
  import { onMount, untrack } from 'svelte';
  import { createTocController, useSvedocsTheme } from 'svedocs/theme/headless';
  import type { SvedocsTocProps } from 'svedocs/theme/types';

  let { page, controller }: SvedocsTocProps = $props();
  const context = useSvedocsTheme();
  const fallback = createTocController({ page: untrack(() => page) });
  let toc = $derived(controller ?? fallback);
  let active = $derived(toc.activeHeading);
  let mobileOpen = $state(false);
  $effect(() => {
    toc.setPage(page);
  });
  onMount(() => {
    if (!controller) return fallback.mount();
  });
  afterNavigate(() => (mobileOpen = false));
</script>

{#snippet links()}
  {#each page.headings as heading (heading.id)}
    <a
      class={'sd-toc-link sd-depth-' + heading.depth}
      href={'#' + heading.id}
      aria-current={$active === heading.id ? 'location' : undefined}
      onclick={() => {
        toc.activate(heading.id);
        mobileOpen = false;
      }}
    >
      {heading.text}
    </a>
  {/each}
{/snippet}

{#if page.headings.length}
  <details class="sd-mobile-toc" bind:open={mobileOpen}>
    <summary>{$context.t('toc.label')}</summary>
    <nav aria-label={$context.t('toc.label')}>{@render links()}</nav>
  </details>
  <nav class="bl-outline" aria-label={$context.t('toc.label')} data-theme-component="toc">
    <p class="bl-side-label">{$context.t('toc.label')}</p>
    {@render links()}
  </nav>
{/if}
