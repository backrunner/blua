import { loadWhenNear } from './viewport.js';

export { whenNear } from './viewport.js';

// Place the marker inside its widget. Its lifecycle also covers SPA inserts
// and removals without observing changes elsewhere in the host document.
class BluaLazy extends HTMLElement {
  private stop?: () => void;

  connectedCallback() {
    const widget = this.parentElement;
    if (widget?.localName === 'blua-comments' && !customElements.get('blua-comments')) {
      this.stop = loadWhenNear(widget, () => import('./register.js'));
    }
  }

  disconnectedCallback() {
    this.stop?.();
  }
}

if (!customElements.get('blua-lazy')) customElements.define('blua-lazy', BluaLazy);
