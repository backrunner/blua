<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import { attributes, configureElement, registerWhenNear, type CommentProps } from './props.js';
  import type { BluaComments as CommentsElement } from '../blua-comments.js';
  import { renderBluaFallback } from '../ssr.js';
  let props: CommentProps & Pick<HTMLAttributes<HTMLElement>, 'id' | 'class' | 'style'> = $props();
  let element = $state<CommentsElement>();
  $effect(() => {
    if (element) configureElement(element, props.plugins, props.themeTokens);
  });
  $effect(() => {
    if (element) return registerWhenNear(element);
    return undefined;
  });
</script>

{#key JSON.stringify([props.endpoint, props.siteKey, props.pageKey])}
  <blua-comments
    bind:this={element}
    {...attributes(props)}
    {...props.id !== undefined ? { id: props.id } : {}}
    class={props.class}
    style={props.style}
    >{#if props.bootstrap}
      <!-- The SSR helper escapes data and renders the server-sanitized comment body. -->
      <!-- eslint-disable-next-line svelte/no-at-html-tags -->
      {@html renderBluaFallback(props.bootstrap, props.locale, props.endpoint)}
    {/if}</blua-comments
  >
{/key}
