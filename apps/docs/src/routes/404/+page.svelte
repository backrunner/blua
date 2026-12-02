<script lang="ts">
  import { page } from '$app/state';
  import SiteError from '#lib/SiteError.svelte';
</script>

<SiteError
  status={404}
  path={typeof window === 'undefined' ? page.url.pathname : location.pathname}
/>
