<script lang="ts">
  import { translate } from '@blua/embed';
  import { asset, resolve } from '$app/paths';
  import { afterNavigate } from '$app/navigation';
  import { page } from '$app/state';
  import {
    CircleUser,
    Gauge,
    Globe,
    Languages,
    Menu,
    MessagesSquare,
    PanelsTopLeft,
    RadioTower,
    X,
  } from 'lucide-svelte';
  import type { Snippet } from 'svelte';
  import { Select } from '#lib/forms/index.js';
  import '../app.css';
  import type { LayoutData } from './$types';

  let { children, data }: { children: Snippet; data: LayoutData } = $props();

  const t = (key: string) => translate(data.locale, key);
  function changeLocale(e: Event) {
    const u = new URL(location.href);
    u.searchParams.set('lang', (e.currentTarget as HTMLSelectElement).value);
    location.assign(u);
  }
  const accountHref = resolve('/account');
  const links = [
    { href: resolve('/'), label: 'Overview', icon: Gauge, exact: true },
    { href: resolve('/components'), label: 'Components', icon: PanelsTopLeft, exact: false },
    { href: resolve('/comments'), label: 'Comments', icon: MessagesSquare, exact: false },
    { href: resolve('/settings'), label: 'Sites', icon: Globe, exact: false },
  ];
  const path = $derived(page.url.pathname);
  const isActive = (href: string, exact: boolean) =>
    exact ? path === href : path === href || path.startsWith(href + '/');
  const user = $derived(
    (page.data as { user?: { admin?: boolean } | null }).user as
      { admin?: boolean } | null | undefined,
  );
  // Signed-out visitors, non-admin users and the embed's connect popup get a
  // focused page without the operator navigation.
  const bare = $derived(
    path === accountHref && (!user?.admin || page.url.searchParams.has('site')),
  );
  let menuOpen = $state(false);
  let menuButton = $state<HTMLButtonElement>();
  function closeMenuOnEscape(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !menuOpen) return;
    menuOpen = false;
    menuButton?.focus();
  }
  afterNavigate(() => {
    menuOpen = false;
  });
</script>

{#snippet brand()}
  <a class="brand" href={bare ? accountHref : resolve('/')} aria-label="Blua">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset={asset('brand/blua-on-dark.svg')} />
      <img src={asset('brand/blua.svg')} alt="" width="102" height="32" />
    </picture>
    {#if !bare}<small>{t('Admin')}</small>{/if}
  </a>
{/snippet}

{#snippet localeSelect()}
  <div class="locale">
    <Select icon={Languages} aria-label={t('Language')} value={data.locale} onchange={changeLocale}>
      <option value="en">English</option>
      <option value="zh">简体中文</option>
      <option value="ja">日本語</option>
    </Select>
  </div>
{/snippet}

<a class="skip-link" href="#main-content">{t('Skip to content')}</a>

<svelte:window onkeydown={closeMenuOnEscape} />

{#if bare}
  <div class="auth-shell">
    <header class="auth-header">
      {@render brand()}
      {@render localeSelect()}
    </header>
    <main id="main-content" class="auth-main">
      {@render children()}
    </main>
  </div>
{:else}
  <div class="shell" class:menu-open={menuOpen}>
    <aside class="sidebar">
      <div class="sidebar-inner">
        <div class="sidebar-top">
          {@render brand()}
          <button
            class="menu-button"
            type="button"
            aria-expanded={menuOpen}
            aria-controls="admin-nav"
            aria-label={t(menuOpen ? 'Close menu' : 'Open menu')}
            bind:this={menuButton}
            onclick={() => (menuOpen = !menuOpen)}
          >
            {#if menuOpen}<X size={20} aria-hidden="true" />{:else}<Menu
                size={20}
                aria-hidden="true"
              />{/if}
          </button>
        </div>

        <div class="sidebar-body" id="admin-nav">
          <nav aria-label={t('Admin')}>
            <span class="nav-label">{t('Workspace')}</span>
            {#each links as link (link.href)}
              {@const active = isActive(link.href, link.exact)}
              <a class:active href={link.href} aria-current={active ? 'page' : undefined}>
                <link.icon size={18} strokeWidth={2} aria-hidden="true" />
                {t(link.label)}
              </a>
            {/each}
            <span class="nav-label">{t('Account')}</span>
            <a
              class:active={path === accountHref}
              href={accountHref}
              aria-current={path === accountHref ? 'page' : undefined}
            >
              <CircleUser size={18} strokeWidth={2} aria-hidden="true" />
              {t('Account settings')}
            </a>
          </nav>

          <div class="sidebar-footer">
            {@render localeSelect()}
            <div class="sidebar-runtime">
              <span class="runtime-icon" aria-hidden="true">
                <RadioTower size={16} strokeWidth={2} />
              </span>
              <div>
                <span>{data.runtime.environment}</span>
                <small>v{data.runtime.version}</small>
              </div>
            </div>
          </div>
        </div>
      </div>
    </aside>

    <main id="main-content">
      <div class="workspace">
        {@render children()}
      </div>
    </main>
  </div>
{/if}

<style>
  .skip-link {
    position: fixed;
    inset-block-start: 12px;
    inset-inline-start: 12px;
    z-index: 60;
    min-height: 44px;
    padding: 11px 15px;
    border-radius: var(--radius-control);
    background: var(--accent);
    color: white;
    font-size: 14px;
    font-weight: 750;
    text-decoration: none;
    box-shadow: var(--shadow-control);
    transform: translateY(calc(-100% - 24px));
  }

  .skip-link:focus {
    transform: translateY(0);
  }

  /* The sidebar is a full-height grid column (so its surface always reaches
     the bottom of the page); its contents stick to the viewport and scroll on
     their own when the window is too short for the nav and footer. */
  .shell {
    display: grid;
    min-height: 100vh;
    grid-template-columns: 248px minmax(0, 1fr);
  }

  .sidebar {
    position: relative;
    z-index: 20;
    min-width: 0;
    border-inline-end: 1px solid var(--line);
    background: color-mix(in oklch, var(--surface) 88%, var(--accent-soft));
    box-shadow: 8px 0 28px oklch(0.4 0.03 40 / 0.06);
  }

  .sidebar-inner {
    position: sticky;
    inset-block-start: 0;
    display: flex;
    height: 100vh;
    height: 100dvh;
    flex-direction: column;
    padding: 24px 18px 18px;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
  }

  .sidebar-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .brand {
    display: flex;
    min-height: 44px;
    align-items: center;
    gap: 12px;
    color: inherit;
    text-decoration: none;
  }

  .brand img {
    display: block;
  }

  .brand small {
    padding-inline-start: 12px;
    border-inline-start: 1px solid var(--line-strong);
    color: var(--ink-muted);
    font-size: 11px;
    font-weight: 700;
    line-height: 1.5;
  }

  .menu-button {
    display: none;
  }

  .sidebar-body {
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
  }

  nav {
    display: grid;
    gap: 4px;
    margin-block-start: 34px;
  }

  .nav-label {
    margin-block: 10px 6px;
    padding-inline: 12px;
    color: var(--ink-subtle);
    font-size: 10px;
    font-weight: 800;
    text-transform: uppercase;
  }

  .nav-label:first-child {
    margin-block-start: 0;
  }

  nav a {
    display: flex;
    min-height: 44px;
    align-items: center;
    gap: 11px;
    padding-inline: 13px;
    border-radius: 999px;
    color: var(--ink-muted);
    font-size: 14px;
    font-weight: 650;
    text-decoration: none;
  }

  nav a:hover {
    background: var(--accent-soft);
    color: var(--ink);
  }

  nav a.active {
    background: var(--accent-soft);
    color: var(--accent-strong);
    box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--accent) 14%, transparent);
  }

  .sidebar-footer {
    display: grid;
    gap: 10px;
    margin-block-start: auto;
    padding-block-start: 20px;
  }

  .sidebar-runtime {
    display: flex;
    align-items: center;
    gap: 11px;
    padding: 11px;
    border: 1px solid var(--line);
    border-radius: 14px;
    background: var(--surface);
  }

  .runtime-icon {
    display: grid;
    width: 32px;
    height: 32px;
    flex: 0 0 auto;
    place-items: center;
    border-radius: 10px;
    background: var(--pink-soft);
    color: var(--pink-strong);
  }

  .sidebar-runtime span,
  .sidebar-runtime small {
    display: block;
  }

  .sidebar-runtime > div > span {
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 700;
  }

  .sidebar-runtime small {
    margin-block-start: 2px;
    color: var(--ink-subtle);
    font-family: var(--font-mono);
    font-size: 10px;
  }

  main {
    min-width: 0;
    min-height: 100vh;
  }

  .workspace {
    width: min(100%, 1180px);
    margin: 0 auto;
    padding: 40px 48px 72px;
  }

  /* Focused layout for sign-in and the embed's connect popup */
  .auth-shell {
    display: flex;
    min-height: 100vh;
    flex-direction: column;
    background:
      radial-gradient(60rem 30rem at 50% -10%, var(--accent-soft), transparent 70%), var(--canvas);
  }

  .auth-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 20px 24px;
  }

  /* Size to the longest language name (e.g. 简体中文) instead of truncating. */
  .auth-header .locale {
    width: max-content;
    max-width: 60vw;
  }

  .auth-main {
    display: grid;
    flex: 1;
    /* Centre the card in the viewport; the bottom padding offsets the header
       so it sits optically centred. 'safe' keeps tall pages (the signed-in
       account page) top-aligned instead of clipping their start. */
    align-content: safe center;
    justify-items: center;
    padding: 24px 20px 104px;
  }

  @media (prefers-reduced-motion: no-preference) {
    .skip-link,
    nav a {
      transition:
        background-color 140ms ease-out,
        color 140ms ease-out,
        transform 160ms ease-out;
    }
  }

  @media (max-width: 56rem) {
    .shell {
      display: block;
    }

    .sidebar-inner {
      position: static;
      height: auto;
      padding: 0;
      overflow: visible;
    }

    .sidebar {
      position: sticky;
      inset-block: 0 auto;
      width: 100%;
      padding: 10px 16px;
      border-block-end: 1px solid var(--line);
      border-inline-end: 0;
      background: color-mix(in oklch, var(--surface) 94%, var(--accent-soft));
      box-shadow: 0 6px 20px oklch(0.4 0.03 40 / 0.05);
    }

    .menu-button {
      display: grid;
      width: 44px;
      height: 44px;
      place-items: center;
      border: 1px solid var(--line);
      border-radius: var(--radius-control);
      background: var(--surface);
      color: var(--ink);
      cursor: pointer;
    }

    .sidebar-body {
      display: none;
      max-height: calc(100vh - 66px);
      overflow-y: auto;
      padding-block: 8px 6px;
    }

    .menu-open .sidebar-body {
      display: flex;
    }

    nav {
      margin-block-start: 8px;
    }

    .sidebar-footer {
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: center;
      padding-block-start: 14px;
    }

    .sidebar-runtime {
      padding: 4px 10px 4px 4px;
    }

    .workspace {
      padding: 28px 20px 56px;
    }
  }

  @media (max-width: 27rem) {
    .workspace {
      padding: 22px 16px 48px;
    }

    .auth-header {
      padding: 16px;
    }
  }
</style>
