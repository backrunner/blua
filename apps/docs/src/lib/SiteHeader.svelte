<script lang="ts">
  import { afterNavigate } from '$app/navigation';
  import { ChevronDown, Globe2, Menu, Search } from 'lucide-svelte';
  import { onMount, tick } from 'svelte';
  import { SearchDialog, SidebarTree, ThemeToggle } from 'svedocs/theme';
  import { isActiveNavItem, resolveLocalizedNavItem } from 'svedocs/theme/headless';
  import type { SvedocsHeaderProps } from 'svedocs/theme/types';
  import Brand from './Brand.svelte';
  import LanguageLinks from './LanguageLinks.svelte';

  let { context, mobileTree = [], mobileCurrentPath = '' }: SvedocsHeaderProps = $props();
  const menuId = $props.id();
  let menuButton: HTMLButtonElement;
  let panel: HTMLDivElement;
  onMount(() => {
    if (!('popover' in HTMLElement.prototype)) void import('@oddbird/popover-polyfill');
  });
  afterNavigate(({ from }) => {
    if (from) panel?.hidePopover?.();
  });

  async function handleWindowKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && panel?.getClientRects().length) {
      event.preventDefault();
      panel.hidePopover();
      menuButton.focus({ preventScroll: true });
    }
    if (
      event.defaultPrevented &&
      (event.key === 'ArrowDown' || event.key === 'ArrowUp') &&
      event.target instanceof HTMLInputElement &&
      event.target.closest('.sd-search-dialog')
    ) {
      const input = event.target;
      await tick();
      const id = input.getAttribute('aria-activedescendant');
      if (id) document.getElementById(id)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<header class="bl-navbar">
  <Brand {context} />
  <nav class="bl-primary" aria-label={context.t('nav.primary')}>
    {#each context.config.theme.nav as item (item.href)}
      {@const link = resolveLocalizedNavItem(item, context)}
      {@const active = isActiveNavItem(link, context.activeNavHref)}
      <a
        href={link.href}
        aria-current={active
          ? context.page?.scopePath === item.href
            ? 'page'
            : 'location'
          : undefined}
      >
        {#if item.href === '/playground'}
          <span class="wide-label">{link.label}</span><span class="short-label"
            >{context.t('nav.demo')}</span
          >
        {:else}{link.label}{/if}
      </a>
    {/each}
  </nav>
  <div class="bl-nav-tools">
    <div class="bl-search">
      <Search size={17} aria-hidden="true" />
      <SearchDialog
        {context}
        records={context.search}
        loadRecords={context.loadSearch}
        scope={context.searchScope}
        provider={context.config.search.provider}
        buildMode={context.config.build.mode}
      />
    </div>
    <button
      type="button"
      class="nav-options"
      bind:this={menuButton}
      popovertarget={menuId}
      aria-controls={menuId}
      aria-label={context.t('nav.options')}
      title={context.t('nav.options')}
    >
      <Globe2 class="wide-tool" size={17} aria-hidden="true" /><span class="wide-tool"
        >{context.locale?.label}</span
      >
      <ChevronDown class="wide-tool" size={13} aria-hidden="true" /><Menu
        class="compact-tool"
        size={19}
        aria-hidden="true"
      />
    </button>
    <div class="bl-nav-panel" popover="auto" id={menuId} bind:this={panel}>
      <p>{context.t('scope.locale')}</p>
      <LanguageLinks {context} />
      {#if mobileTree.length > 0}
        <nav class="panel-outline" aria-label={context.t('nav.documentation')}>
          <p>{context.t('nav.documentation')}</p>
          <SidebarTree items={mobileTree} currentPath={mobileCurrentPath} />
        </nav>
      {/if}
    </div>
    <ThemeToggle defaultMode={context.config.theme.defaultMode} {context} />
  </div>
</header>
