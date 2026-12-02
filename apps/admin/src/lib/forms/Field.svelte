<!--
  Labelled form field. Wraps one control (Input, Select, Textarea, FileInput)
  so the visible label is its accessible name, with optional hint and error.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    label,
    hint,
    error,
    hideLabel = false,
    class: className,
    children,
  }: {
    label: string;
    hint?: string | undefined;
    error?: string | undefined;
    /** Keep the label for assistive tech only (e.g. a search box with a button). */
    hideLabel?: boolean;
    class?: string | undefined;
    children: Snippet;
  } = $props();
</script>

<label class={['field', className]}>
  <span class={hideLabel ? 'sr-only' : 'field-label'}>{label}</span>
  {@render children()}
  {#if error}<small class="field-error" role="alert">{error}</small>{/if}
  {#if hint}<small class="hint">{hint}</small>{/if}
</label>
