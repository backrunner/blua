<script lang="ts">
  import 'svedocs/theme/styles.css';
  import '#lib/site.css';
  import '#lib/shell.css';
  import favicon from '../../../admin/static/favicon.svg';
  import type { LayoutProps } from './$types';
  let { children }: LayoutProps = $props();
</script>

<svelte:head><link rel="icon" href={favicon} type="image/svg+xml" /></svelte:head>
{@render children()}
