<!--
  Single-choice segmented control built on native radio inputs, so arrow
  keys, form submission and screen-reader semantics come for free.
-->
<script lang="ts" generics="T extends string | number | boolean">
  import type { ChevronDown } from 'lucide-svelte';

  interface Option {
    value: T;
    label: string;
    icon?: typeof ChevronDown | undefined;
    disabled?: boolean | undefined;
  }

  let {
    value = $bindable(),
    options,
    label,
    name,
    hideLabel = false,
    block = false,
    class: className,
  }: {
    value: T;
    options: readonly Option[];
    /** Group label: shown above the control unless hideLabel is set. */
    label: string;
    /** Radio group name; defaults to a unique id. */
    name?: string | undefined;
    hideLabel?: boolean;
    /** Stretch segments to the full width. */
    block?: boolean;
    class?: string | undefined;
  } = $props();

  const id = $props.id();
</script>

{#snippet control()}
  <div
    class={['segmented', block && 'block', hideLabel && className]}
    role="radiogroup"
    aria-labelledby={hideLabel ? undefined : id + '-label'}
    aria-label={hideLabel ? label : undefined}
  >
    {#each options as option (option.value)}
      <label>
        <input
          type="radio"
          name={name ?? id}
          value={option.value}
          disabled={option.disabled}
          bind:group={value}
        />
        <span>
          {#if option.icon}<option.icon size={15} aria-hidden="true" />{/if}
          {option.label}
        </span>
      </label>
    {/each}
  </div>
{/snippet}

{#if hideLabel}
  {@render control()}
{:else}
  <div class={['field', className]}>
    <span class="field-label" id={id + '-label'}>{label}</span>
    {@render control()}
  </div>
{/if}
