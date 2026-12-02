<!--
  Native <select> (keyboard, mobile pickers and form submission stay native)
  with the shared chevron and an optional leading icon.
-->
<script lang="ts">
  import { ChevronDown } from 'lucide-svelte';
  import type { Snippet } from 'svelte';
  import type { HTMLSelectAttributes } from 'svelte/elements';

  let {
    value = $bindable(),
    icon: Icon,
    class: className,
    children,
    ...rest
  }: HTMLSelectAttributes & {
    icon?: typeof ChevronDown | undefined;
    children: Snippet;
  } = $props();
</script>

<span class={['select-wrap', Icon && 'has-icon', className]}>
  {#if Icon}<Icon class="select-icon" size={16} strokeWidth={2} aria-hidden="true" />{/if}
  <select class="select" bind:value {...rest}>{@render children()}</select>
  <ChevronDown class="select-chevron" size={16} strokeWidth={2} aria-hidden="true" />
</span>
