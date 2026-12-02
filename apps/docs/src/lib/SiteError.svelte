<script lang="ts">
  import { ErrorPage } from 'svedocs/theme';
  import config from 'virtual:svedocs/config';
  import pages from 'virtual:svedocs/page-index';
  import tree from 'virtual:svedocs/tree';
  import loadSearch from 'virtual:svedocs/search-loader';
  import themeComponents from 'virtual:svedocs/theme-components';
  let {
    status,
    path = '',
    message = '',
  }: { status: number; path?: string; message?: string } = $props();
</script>

<ErrorPage {status} {message} {path} {config} {pages} {tree} {loadSearch} {themeComponents} />
