<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import {
    Gauge,
    MessageCircleHeart,
    MessagesSquare,
    PanelsTopLeft,
    RadioTower,
  } from 'lucide-svelte';
  import type { Snippet } from 'svelte';
  import '../app.css';
  import type { LayoutData } from './$types';

  let { children, data }: { children: Snippet; data: LayoutData } = $props();

  const overviewHref = resolve('/');
  const componentsHref = resolve('/components');
  const commentsHref = resolve('/comments');
  const isOverview = $derived(page.url.pathname === overviewHref);
  const isComponents = $derived(page.url.pathname.startsWith(componentsHref));
  const isComments = $derived(page.url.pathname.startsWith(commentsHref));
</script>

<div class="shell">
  <a class="skip-link" href="#main-content">Skip to content</a>

  <aside class="sidebar">
    <a class="brand" href={overviewHref} aria-label="Blua admin home">
      <span class="brand-mark" aria-hidden="true">
        <MessageCircleHeart size={21} strokeWidth={2.2} />
      </span>
      <span class="brand-copy">
        <strong translate="no">Blua</strong>
        <small>Admin</small>
      </span>
    </a>

    <nav aria-label="Admin sections">
      <span class="nav-label">Workspace</span>
      <a
        class:active={isOverview}
        href={overviewHref}
        aria-current={isOverview ? 'page' : undefined}
      >
        <Gauge size={18} strokeWidth={2} aria-hidden="true" />
        Overview
      </a>
      <a
        class:active={isComponents}
        href={componentsHref}
        aria-current={isComponents ? 'page' : undefined}
      >
        <PanelsTopLeft size={18} strokeWidth={2} aria-hidden="true" />
        Components
      </a>
      <a
        class:active={isComments}
        href={commentsHref}
        aria-current={isComments ? 'page' : undefined}
      >
        <MessagesSquare size={18} strokeWidth={2} aria-hidden="true" />
        Comments
      </a>
    </nav>

    <div class="sidebar-runtime">
      <span class="runtime-icon" aria-hidden="true">
        <RadioTower size={17} strokeWidth={2} />
      </span>
      <div>
        <span>{data.runtime.environment}</span>
        <small>v{data.runtime.version}</small>
      </div>
    </div>
  </aside>

  <main id="main-content">
    <div class="workspace">
      {@render children()}
    </div>
  </main>
</div>

<style>
  .shell {
    min-height: 100vh;
  }

  .skip-link {
    position: fixed;
    inset-block-start: 12px;
    inset-inline-start: 12px;
    z-index: 20;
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

  .sidebar {
    position: fixed;
    inset-block: 0;
    inset-inline-start: 0;
    z-index: 5;
    display: flex;
    width: 248px;
    flex-direction: column;
    padding: 26px 20px 20px;
    border-inline-end: 1px solid var(--line);
    background: color-mix(in oklch, var(--surface) 88%, var(--accent-soft));
    color: var(--ink);
    box-shadow: 8px 0 28px oklch(0.4 0.03 40 / 0.06);
  }

  .brand {
    display: flex;
    min-height: 48px;
    align-items: center;
    gap: 12px;
    color: inherit;
    text-decoration: none;
  }

  .brand-mark {
    display: grid;
    width: 44px;
    height: 44px;
    flex: 0 0 auto;
    place-items: center;
    border-radius: 14px;
    background: var(--accent);
    color: white;
    box-shadow: 0 7px 18px color-mix(in oklch, var(--accent) 28%, transparent);
  }

  .brand-copy strong,
  .brand-copy small {
    display: block;
  }

  .brand-copy strong {
    font-size: 18px;
    font-weight: 800;
    line-height: 1.1;
  }

  .brand-copy small {
    margin-block-start: 4px;
    color: var(--ink-muted);
    font-size: 11px;
    font-weight: 700;
    line-height: 1;
  }

  nav {
    display: grid;
    gap: 5px;
    margin-block-start: 42px;
  }

  .nav-label {
    margin-block-end: 7px;
    padding-inline: 12px;
    color: var(--ink-subtle);
    font-size: 10px;
    font-weight: 800;
    text-transform: uppercase;
  }

  nav a {
    display: flex;
    min-height: 46px;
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

  .sidebar-runtime {
    display: flex;
    align-items: center;
    gap: 11px;
    margin-block-start: auto;
    padding: 13px;
    border: 1px solid var(--line);
    border-radius: 14px;
    background: var(--surface);
    box-shadow: var(--shadow-control);
  }

  .runtime-icon {
    display: grid;
    width: 34px;
    height: 34px;
    flex: 0 0 auto;
    place-items: center;
    border-radius: 11px;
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
    min-height: 100vh;
    margin-inline-start: 248px;
  }

  .workspace {
    width: min(100%, 1180px);
    margin: 0 auto;
    padding: 42px 48px 64px;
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
    .sidebar {
      position: relative;
      inset: auto;
      width: 100%;
      min-height: auto;
      padding: 16px 20px 13px;
      border-block-end: 1px solid var(--line);
      border-inline-end: 0;
      box-shadow: 0 8px 24px oklch(0.4 0.03 40 / 0.05);
    }

    .brand-mark {
      width: 40px;
      height: 40px;
      border-radius: 13px;
    }

    nav {
      display: flex;
      gap: 5px;
      margin-block-start: 13px;
      overflow-x: auto;
      overscroll-behavior-inline: contain;
      scrollbar-width: none;
    }

    .nav-label {
      display: none;
    }

    nav a {
      min-width: max-content;
      min-height: 44px;
    }

    .sidebar-runtime {
      position: absolute;
      inset-block-start: 17px;
      inset-inline-end: 20px;
      margin: 0;
      padding: 5px 10px 5px 6px;
      border-radius: 12px;
      box-shadow: none;
    }

    .runtime-icon {
      width: 30px;
      height: 30px;
      border-radius: 9px;
    }

    main {
      margin-inline-start: 0;
    }

    .workspace {
      padding: 34px 24px 52px;
    }
  }

  @media (max-width: 27rem) {
    .sidebar {
      padding-inline: 16px;
    }

    .sidebar-runtime {
      display: none;
    }

    nav a {
      gap: 8px;
      padding-inline: 11px;
      font-size: 13px;
    }

    .workspace {
      padding: 28px 16px 44px;
    }
  }
</style>
