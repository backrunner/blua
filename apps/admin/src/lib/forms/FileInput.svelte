<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements';

  let { class: className, ...rest }: Omit<HTMLInputAttributes, 'type' | 'value'> = $props();
</script>

<input class={['input', className]} type="file" {...rest} />
