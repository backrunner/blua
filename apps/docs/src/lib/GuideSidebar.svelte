<script lang="ts">
  import { SidebarTree } from 'svedocs/theme';
  import { useSvedocsTheme } from 'svedocs/theme/headless';
  import type { SvedocsSidebarProps } from 'svedocs/theme/types';

  let { items, currentPath, depth }: SvedocsSidebarProps = $props();
  const context = useSvedocsTheme();
</script>

<p class="bl-side-label">{$context.t('nav.documentation')}</p>
<SidebarTree {items} {currentPath} {depth} />
