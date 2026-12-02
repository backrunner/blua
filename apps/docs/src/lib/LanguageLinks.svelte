<script lang="ts">
  import { page } from '$app/state';
  import type { SvedocsThemeContext } from 'svedocs/theme/types';

  let { context }: { context: SvedocsThemeContext } = $props();
  let options = $derived.by(() => {
    const source = context.page;
    return context.config.i18n.locales.flatMap((locale) => {
      const target = context.pages.find(
        (item) =>
          !item.hidden &&
          item.locale === locale.code &&
          item.kind === (source?.kind ?? 'page') &&
          item.scopePath === (source?.scopePath ?? '/'),
      );
      return target ? [{ locale, path: target.routePath }] : [];
    });
  });
  function localizedHref(path: string) {
    const href = path.replace(/\/?$/, '/');
    if (typeof window === 'undefined') return href;
    const { search, hash } = page.url;
    const base = href + search;
    if (!hash || hash === '#top' || hash === '#content' || path === context.page?.routePath) {
      return base + hash;
    }

    const outlines = page.data.sectionIds;
    const current = outlines?.[context.page?.routePath ?? ''] ?? [];
    const target = outlines?.[path] ?? [];
    let decoded = hash.slice(1);
    try {
      decoded = decodeURIComponent(decoded);
    } catch {
      // Keep raw fragment if percent-encoding is malformed.
    }
    const matches = (id: string) => id === decoded || '#' + encodeURIComponent(id) === hash;
    const index = current.findIndex(matches);
    // Translated guides follow the same section order. Prefer a shared explicit anchor.
    const id =
      target.find(matches) ?? (target.length === current.length ? target[index] : undefined);
    return id ? base + '#' + encodeURIComponent(id) : base;
  }
</script>

<nav class="language-links" aria-label={context.t('scope.localeOptions')}>
  {#each options as option (option.locale.code)}
    <a
      href={localizedHref(option.path)}
      lang={option.locale.hreflang ?? option.locale.code}
      hreflang={option.locale.hreflang ?? option.locale.code}
      aria-current={context.localeCode === option.locale.code ? 'page' : undefined}
    >
      {option.locale.label}
    </a>
  {/each}
</nav>
