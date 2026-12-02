<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements';

  let {
    value = $bindable(),
    class: className,
    ...rest
  }: Omit<HTMLInputAttributes, 'type'> & {
    type?: 'text' | 'email' | 'password' | 'search' | 'url' | 'number' | 'color' | 'tel';
  } = $props();
</script>

<input class={['input', className]} bind:value {...rest} />
