import { BLUA_COMMENTS_TAG } from './types.js';
import { BluaComments } from './blua-comments.js';
import { attributes, configureElement, type CommentProps } from './adapters/props.js';
import { serializeBluaBootstrap } from './ssr.js';

export function registerBluaComments(registry: CustomElementRegistry = customElements): void {
  if (!registry.get(BLUA_COMMENTS_TAG)) {
    registry.define(BLUA_COMMENTS_TAG, BluaComments);
  }
}

registerBluaComments();

export { BluaComments };

/** Append a configured widget. The returned element owns its events and lifecycle. */
export function mountBluaComments(container: HTMLElement, options: CommentProps): BluaComments {
  const element = container.ownerDocument.createElement(BLUA_COMMENTS_TAG);
  for (const [key, value] of Object.entries(attributes(options))) {
    if (value !== undefined) element.setAttribute(key, value);
  }
  configureElement(element, options.plugins, options.themeTokens);
  if (options.bootstrap) {
    const script = container.ownerDocument.createElement('script');
    script.type = 'application/json';
    script.dataset.bluaBootstrap = '';
    script.textContent = serializeBluaBootstrap(options.bootstrap);
    element.append(script);
  }
  container.append(element);
  return element;
}

export { connectBluaFrame, createBluaFrameUrl } from './frame.js';
