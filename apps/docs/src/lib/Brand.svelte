<script lang="ts">
  import { LocalizedLink } from 'svedocs/theme';
  import type { SvedocsBrandProps } from 'svedocs/theme/types';
  import light from '../../../admin/static/brand/blua.svg';
  import dark from '../../../admin/static/brand/blua-on-dark.svg';
  let { context }: SvedocsBrandProps = $props();
</script>

<LocalizedLink {context} href="/" class="bl-brand" aria-label={context.t('brand.home')}>
  <img src={light} class="logo-light" width="80" height="25" alt="" />
  <img src={dark} class="logo-dark" width="80" height="25" alt="" />
  <span>{context.t('brand.docs')}</span>
</LocalizedLink>
