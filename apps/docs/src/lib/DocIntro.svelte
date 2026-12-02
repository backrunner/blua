<script lang="ts">
  import { Download, FileCode2 } from 'lucide-svelte';
  import { useSvedocsTheme } from 'svedocs/theme/headless';
  import type { SvedocsPage } from 'svedocs/core';
  let { page, breadcrumbs }: { page: SvedocsPage; breadcrumbs: { label: string; path: string }[] } =
    $props();
  const context = useSvedocsTheme();
</script>

<header class="bl-doc-intro">
  <div class="doc-links">
    <nav aria-label={$context.t('article.breadcrumb')}>
      {#each breadcrumbs as crumb, index (crumb.path)}
        {#if index}<span aria-hidden="true">/</span>{/if}
        <a href={crumb.path}>{crumb.label}</a>
      {/each}
    </nav>
    <div class="doc-formats">
      {#if page.scopePath === '/docs/api'}
        <a href="/openapi.json" download="blua-openapi.json"
          ><Download size={15} aria-hidden="true" /> OpenAPI JSON</a
        >
      {/if}
      <a href={page.routePath.replace(/\/$/, '') + '/index.md'} data-sveltekit-reload
        ><FileCode2 size={15} aria-hidden="true" /> Markdown</a
      >
    </div>
  </div>
  <h1>{page.title}</h1>
  <p>{page.description}</p>
</header>
