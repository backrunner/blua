<script lang="ts">
  import { ArrowRight } from 'lucide-svelte';
  import { LocalizedLink } from 'svedocs/theme';
  import type { SvedocsThemeContext } from 'svedocs/theme/types';
  import EmbedExample from './EmbedExample.svelte';

  let { context }: { context: SvedocsThemeContext } = $props();
  const guides = [
    { key: 'setup', href: '/docs/operations/hosting' },
    { key: 'embed', href: '/docs/embed' },
    { key: 'manage', href: '/docs/operations' },
  ] as const;
  const frameworks = ['React', 'Vue', 'Svelte', 'SSR'];
</script>

<div class="bl-home bl-width">
  <section class="bl-hero" aria-labelledby="hero-title">
    <div class="hero-copy">
      <h1 id="hero-title">{context.page?.title}</h1>
      <p>{context.page?.description}</p>
      <div class="hero-actions">
        <LocalizedLink {context} class="bl-action primary" href="/docs">
          {context.t('home.start')}
          <ArrowRight size={16} aria-hidden="true" />
        </LocalizedLink>
        <LocalizedLink {context} class="bl-action secondary" href="/playground">
          {context.t('home.try')}
        </LocalizedLink>
      </div>
    </div>
    <EmbedExample {context} />
  </section>

  <section class="guide-index" aria-labelledby="guide-title">
    <h2 id="guide-title">{context.t('home.guides')}</h2>
    <ul class="guide-list">
      {#each guides as guide (guide.key)}
        <li>
          <LocalizedLink {context} href={guide.href}>
            <strong>{context.t('home.' + guide.key)}</strong>
            <span>{context.t('home.' + guide.key + 'Body')}</span>
            <ArrowRight size={17} aria-hidden="true" />
          </LocalizedLink>
        </li>
      {/each}
    </ul>
    <nav class="frameworks" aria-label={context.t('home.adapters')}>
      <span>{context.t('home.adapters')}</span>
      <div>
        {#each frameworks as name (name)}
          <LocalizedLink {context} href={'/docs/embed/frameworks#' + name.toLowerCase()}>
            {name}
          </LocalizedLink>
        {/each}
      </div>
    </nav>
  </section>
</div>
