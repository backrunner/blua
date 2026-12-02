import { API, BLUA_INTERNAL_ORIGIN, BLUA_TARGET, PORT } from '$app/env/private';
import type { RequestEvent } from '@sveltejs/kit';
export async function apiFetch(event: Pick<RequestEvent, 'platform' | 'url'>, request: Request) {
  const binding = API;
  if (binding) {
    // SvelteKit types requests against the DOM library. In workerd this is the
    // native Request, including its streaming body and default redirect policy.
    type WorkerRequest = Parameters<typeof binding.fetch>[0];
    return binding.fetch(
      new Request(request, { redirect: 'manual' }) as unknown as WorkerRequest,
    ) as unknown as Promise<Response>;
  }
  const privateFetch = event.platform?.req?.bluaApiFetch;
  if (privateFetch) return privateFetch(request);
  const target = new URL(request.url);
  const origin = new URL(
    BLUA_INTERNAL_ORIGIN ??
      (BLUA_TARGET === 'node' ? 'http://127.0.0.1:' + (PORT ?? '8080') : 'http://127.0.0.1:8787'),
  );
  target.protocol = origin.protocol;
  target.host = origin.host;
  return fetch(new Request(target, request));
}
export const forward = (event: RequestEvent) => apiFetch(event, event.request);
