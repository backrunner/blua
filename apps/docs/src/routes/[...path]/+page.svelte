<script lang="ts">
  import { DocsApp } from 'svedocs/theme';
  import loadSearch from 'virtual:svedocs/search-loader';
  import themeComponents from 'virtual:svedocs/theme-components';
  import Landing from '#lib/Landing.svelte';
  import DocIntro from '#lib/DocIntro.svelte';
  import type { PageData } from './$types';

  export let data: PageData;
</script>

<DocsApp {...data} {loadSearch} {themeComponents}>
  <svelte:fragment slot="landing" let:context><Landing {context} /></svelte:fragment>
  <svelte:fragment slot="doc-header" let:page let:breadcrumbs
    ><DocIntro {page} {breadcrumbs} /></svelte:fragment
  >
</DocsApp>
