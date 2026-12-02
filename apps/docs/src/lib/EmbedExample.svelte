<script lang="ts">
  import { Check, Copy } from 'lucide-svelte';
  import { onMount } from 'svelte';
  import { copyTextToClipboard } from 'svedocs/theme/headless';
  import type { SvedocsThemeContext } from 'svedocs/theme/types';
  import type { BluaThemeMode } from '@blua/embed';

  let { context, theme }: { context: SvedocsThemeContext; theme?: BluaThemeMode } = $props();
  const origin = 'https://blua.example';
  const loader = ` type="module" fetchpriority="low"\n  src="${origin}/embed/lazy.js"\n`;
  const marker = '\n  <blua-lazy></blua-lazy>\n';
  const blockBreak = '\n\n';
  let attributes = $derived(
    `\n  endpoint="${origin}"\n  site-key="garden"\n  page-key="spring-swallows"\n  locale="${context.localeCode}"` +
      (theme ? ` theme="${theme}"` : '') +
      '\n',
  );
  let code: HTMLElement;
  let mounted = $state(false);
  let feedback = $state<'copied' | 'failed' | undefined>();
  let timer: ReturnType<typeof setTimeout>;
  onMount(() => {
    mounted = true;
    return () => clearTimeout(timer);
  });

  async function copy() {
    try {
      await copyTextToClipboard(code.textContent ?? '');
      feedback = 'copied';
    } catch {
      feedback = 'failed';
    }
    clearTimeout(timer);
    timer = setTimeout(() => (feedback = undefined), 2200);
  }
</script>

<figure class="embed-example">
  <figcaption>
    <span>{context.t('lab.html')}</span>
    {#if mounted}
      <button
        type="button"
        onclick={copy}
        aria-label={context.t('code.copy')}
        title={context.t('code.copy')}
      >
        {#if feedback === 'copied'}<Check size={16} />{:else}<Copy size={16} />{/if}
      </button>
    {/if}
    <span class="copy-status" role="status"
      >{feedback ? context.t(feedback === 'copied' ? 'code.copied' : 'code.manualCopy') : ''}</span
    >
  </figcaption>
  <pre><code bind:this={code}
      ><span>&lt;script</span>{loader}<span>&gt;&lt;/script&gt;</span>{blockBreak}<span
        >&lt;blua-comments</span
      >{attributes}<span>&gt;{marker}&lt;/blua-comments&gt;</span></code
    ></pre>
</figure>
