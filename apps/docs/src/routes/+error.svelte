<script lang="ts">
  import { page } from '$app/state';
  import SiteError from '#lib/SiteError.svelte';
</script>

<SiteError status={page.status} path={page.url.pathname} message={page.error?.message} />
