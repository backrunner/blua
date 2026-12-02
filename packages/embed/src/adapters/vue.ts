import { defineComponent, h, watch, shallowRef, watchEffect, type PropType } from 'vue';
import { renderBluaFallback } from '../ssr.js';
import type { ApiBootstrapResponse } from '../api-client.js';
import type { BluaComments as CommentsElement } from '../blua-comments.js';
import type { BluaRenderPlugin } from '../plugins.js';
import type { BluaThemeMode, BluaThemeTokens } from '../theme.js';
import { attributes, configureElement, registerWhenNear } from './props.js';
export const BluaComments = defineComponent({
  name: 'BluaComments',
  props: {
    endpoint: { type: String, required: true },
    siteKey: { type: String, required: true },
    pageKey: { type: String, required: true },
    pageTitle: String,
    heading: String,
    locale: String,
    theme: String as PropType<BluaThemeMode>,
    themeTokens: Object as PropType<BluaThemeTokens>,
    plugins: Array as PropType<readonly BluaRenderPlugin[]>,
    bootstrap: Object as PropType<ApiBootstrapResponse>,
  },
  setup(p) {
    const element = shallowRef<CommentsElement | null>(null);
    watchEffect(
      () => {
        if (element.value) configureElement(element.value, p.plugins, p.themeTokens);
      },
      { flush: 'post' },
    );
    watch(
      element,
      (node, _, onCleanup) => {
        if (node) onCleanup(registerWhenNear(node));
      },
      { flush: 'post' },
    );
    return () =>
      h('blua-comments', {
        ref: element,
        ...attributes(p),
        key: JSON.stringify([p.endpoint, p.siteKey, p.pageKey]),
        ...(p.bootstrap
          ? { innerHTML: renderBluaFallback(p.bootstrap, p.locale, p.endpoint) }
          : {}),
      });
  },
});
