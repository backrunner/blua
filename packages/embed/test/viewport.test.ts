import { afterEach, describe, expect, it, vi } from 'vitest';
import { takeBootstrap } from '../src/bootstrap-request.js';
import { loadWhenNear } from '../src/viewport.js';

function fixture(ssr = false) {
  const attributes = new Map(
    Object.entries({ endpoint: 'https://blua.test', 'site-key': 'blog', 'page-key': '/a' }),
  );
  const host = {
    isConnected: true,
    getAttribute: (name: string) => attributes.get(name) ?? null,
    hasAttribute: (name: string) => attributes.has(name),
    querySelector: () => (ssr ? {} : null),
  } as unknown as Element;
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}'));
  vi.stubGlobal('fetch', fetcher);
  vi.stubGlobal('customElements', { get: () => undefined });
  let deliver: (entries: { isIntersecting: boolean }[]) => void = () => undefined;
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: typeof deliver) {
        deliver = callback;
      }
      observe() {
        /* driven by the fixture */
      }
      disconnect() {
        /* queued notifications may still arrive */
      }
    },
  );
  const load = vi.fn().mockResolvedValue(undefined);
  const stop = loadWhenNear(host, load);
  return { host, stop, load, fetcher, deliver };
}

describe('viewport bootstrap', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('starts one anonymous GET alongside the runtime and hands it to the matching widget once', () => {
    const { host, fetcher, load, deliver, stop } = fixture();
    deliver([{ isIntersecting: false }]);
    expect(load).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
    deliver([{ isIntersecting: true }]);
    deliver([{ isIntersecting: true }]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const url = 'https://blua.test/v1/sites/blog/bootstrap?pageKey=%2Fa&sort=newest&view=compact';
    expect(fetcher.mock.calls[0]?.[0]).toBe(url);
    expect(fetcher.mock.calls[0]?.[1]?.credentials).toBe('omit');
    expect(takeBootstrap(host, url)).toBe(fetcher.mock.results[0]?.value);
    expect(takeBootstrap(host, url)).toBeUndefined();
    stop();
    expect(fetcher.mock.calls[0]?.[1]?.signal?.aborted).toBe(false);
  });
  it('drops cancelled observations, stale page requests and redundant SSR reads', () => {
    const removed = fixture();
    removed.stop();
    removed.deliver([{ isIntersecting: true }]);
    expect(removed.load).not.toHaveBeenCalled();
    const stale = fixture();
    stale.deliver([{ isIntersecting: true }]);
    expect(takeBootstrap(stale.host, 'https://blua.test/other')).toBeUndefined();
    expect(stale.fetcher.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    const ssr = fixture(true);
    ssr.deliver([{ isIntersecting: true }]);
    expect(ssr.load).toHaveBeenCalledOnce();
    expect(ssr.fetcher).not.toHaveBeenCalled();
  });
});
