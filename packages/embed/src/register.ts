import { BLUA_COMMENTS_TAG } from './index.js';
import { BluaComments } from './blua-comments.js';

export function registerBluaComments(registry: CustomElementRegistry = customElements): void {
  if (!registry.get(BLUA_COMMENTS_TAG)) {
    registry.define(BLUA_COMMENTS_TAG, BluaComments);
  }
}

registerBluaComments();

export { BluaComments };
