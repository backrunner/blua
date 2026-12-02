<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements';

  let {
    checked = $bindable(false),
    label,
    class: className,
    ...rest
  }: Omit<HTMLInputAttributes, 'type'> & { label: string } = $props();
</script>

<label class={['switch', className]}>
  <input type="checkbox" role="switch" bind:checked {...rest} />
  <span>{label}</span>
</label>
