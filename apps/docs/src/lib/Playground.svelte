<script lang="ts">
  import { onMount } from 'svelte';
  import { renderMarkdown } from '@blua/domain';
  import type { BluaCommentView, BluaThemeMode } from '@blua/embed';
  import { useSvedocsTheme } from 'svedocs/theme/headless';
  import EmbedExample from './EmbedExample.svelte';

  const context = useSvedocsTheme();
  const modes = [
    { value: 'auto', label: 'lab.system' },
    { value: 'light', label: 'lab.light' },
    { value: 'dark', label: 'lab.dark' },
  ] as const;
  let theme = $state<BluaThemeMode>('auto');
  let failed = $state(false);
  let ready = $state(false);
  onMount(() => {
    void import('@blua/embed/register')
      .then(() => {
        ready = true;
      })
      .catch(() => {
        failed = true;
      });
  });

  function sample(
    id: string,
    name: string,
    text: string,
    parentId: string | null,
  ): BluaCommentView {
    return {
      id,
      parentId,
      rootId: parentId ?? id,
      replyToId: parentId,
      depth: parentId ? 1 : 0,
      authorName: name,
      initials: name[0],
      avatarTone: parentId ? 'mint' : 'rose',
      plainText: text,
      html: renderMarkdown(text).html,
      createdAt: '2026-04-14T08:00:00Z',
      status: 'published',
      upVotes: 0,
      downVotes: 0,
      replyCount: 0,
      viewerVote: null,
      own: false,
      replies: [],
    };
  }
  let comments = $derived.by(() => {
    const root = sample('mio', 'Mio', $context.t('sample.reader'), null);
    return [
      {
        ...root,
        replyCount: 1,
        replies: [sample('ren', 'Ren', $context.t('sample.reply'), root.id)],
      },
    ];
  });
</script>

<div class="widget-lab not-prose">
  <div class="lab-toolbar">
    <div class="lab-article">
      <img src="/swallows.webp" alt="" width="1000" height="512" />
      <div>
        <span>{$context.t('sample.article')}</span>
        <h2>{$context.t('sample.title')}</h2>
      </div>
    </div>
    {#if ready}
      <fieldset>
        <legend>{$context.t('lab.appearance')}</legend>
        {#each modes as mode (mode.value)}
          <label
            ><input type="radio" name="widget-mode" value={mode.value} bind:group={theme} /><span
              >{$context.t(mode.label)}</span
            ></label
          >
        {/each}
      </fieldset>
    {/if}
  </div>
  {#if ready}
    <blua-comments
      preview
      {comments}
      {theme}
      locale={$context.localeCode}
      page-key="blua-docs-preview"
    ></blua-comments>
  {:else if failed}
    <p role="status">{$context.t('lab.loadError')}</p>
  {:else}
    <noscript>{$context.t('lab.fallback')}</noscript>
  {/if}
  <EmbedExample context={$context} {theme} />
</div>
