import { prepareBootstrap } from './bootstrap-request.js';

// Start just ahead of the reader without adding scroll listeners to the host.
export function whenNear(element: Element, start: () => void): () => void {
  if (typeof IntersectionObserver === 'undefined' || element.getAttribute('loading') === 'eager') {
    start();
    return () => undefined;
  }
  let observing = true;
  const stop = () => {
    observing = false;
    observer.disconnect();
  };
  const observer = new IntersectionObserver(
    (entries) => {
      if (observing && element.isConnected && entries.some((entry) => entry.isIntersecting)) {
        stop();
        start();
      }
    },
    { rootMargin: '600px 0px' },
  );
  observer.observe(element);
  return stop;
}

export function loadWhenNear(widget: Element, loadRuntime: () => Promise<unknown>) {
  let cancelRequest: (() => void) | undefined;
  const stop = whenNear(widget, () => {
    if (customElements.get('blua-comments')) return;
    cancelRequest = prepareBootstrap(widget);
    void loadRuntime().catch(() => {
      cancelRequest?.();
      if (widget.isConnected)
        widget.dispatchEvent(
          new CustomEvent('blua:error', {
            detail: { code: 'load_failed', message: 'Could not load comments.' },
            bubbles: true,
            composed: true,
          }),
        );
    });
  });
  return () => {
    stop();
    cancelRequest?.();
  };
}
