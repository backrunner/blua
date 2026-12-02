<script lang="ts">
  import { ArrowUp, Download } from 'lucide-svelte';
  import { onMount } from 'svelte';
  import { LocalizedLink } from 'svedocs/theme';
  import type { SvedocsFooterProps } from 'svedocs/theme/types';
  import Brand from './Brand.svelte';
  import LanguageLinks from './LanguageLinks.svelte';

  let { context }: SvedocsFooterProps = $props();
  let footer: HTMLElement;
  let visible = $state(false);
  onMount(() => {
    const observer = new IntersectionObserver(([entry]) => (visible = entry.isIntersecting));
    observer.observe(footer);
    return () => observer.disconnect();
  });
  const groups = [
    {
      label: 'nav.handbook',
      links: [
        { label: 'home.start', href: '/docs' },
        { label: 'home.setup', href: '/docs/operations/hosting' },
        { label: 'home.manage', href: '/docs/operations' },
      ],
    },
    {
      label: 'footer.developers',
      links: [
        { label: 'home.embed', href: '/docs/embed' },
        { label: 'nav.playground', href: '/playground' },
        { label: 'nav.reference', href: '/docs/api' },
      ],
    },
  ];
</script>

<footer class="bl-footer" bind:this={footer} data-in-view={visible || undefined}>
  <div class="bl-width">
    <div class="footer-main">
      <div class="footer-brand">
        <Brand {context} />
        <p>{context.t('footer.about')}</p>
      </div>
      {#each groups as group (group.label)}
        <nav class="footer-group" aria-label={context.t(group.label)}>
          <strong>{context.t(group.label)}</strong>
          {#each group.links as item (item.href)}
            <LocalizedLink {context} href={item.href}>{context.t(item.label)}</LocalizedLink>
          {/each}
        </nav>
      {/each}
      <nav class="footer-group" aria-label={context.t('footer.resources')}>
        <strong>{context.t('footer.resources')}</strong>
        <LocalizedLink {context} href="/docs/troubleshooting">{context.t('nav.help')}</LocalizedLink
        >
        <a href="/openapi.json" download="blua-openapi.json"
          >OpenAPI JSON <Download size={13} aria-hidden="true" /></a
        >
        <a href="/llms.txt" data-sveltekit-reload>llms.txt</a>
      </nav>
    </div>
    <div class="footer-utilities">
      <LanguageLinks {context} />
      <a class="back-top" href="#top"
        ><ArrowUp size={16} aria-hidden="true" /><span>{context.t('tools.backToTop')}</span></a
      >
    </div>
  </div>
</footer>
