import { apiFetch } from '#lib/server/gateway.js';
import { readApiStatus } from '#lib/server/api-health.js';
import { read, type Site } from '#lib/server/management.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const [api, sites] = await Promise.all([
    readApiStatus({
      fetch: (url, init) => apiFetch(event, new Request(url, init)),
    }),
    // The checklist is optional; a failed site read must not hide system status.
    read<Site[]>(event, '/v1/admin/sites').catch((): Site[] => []),
  ]);

  return {
    api,
    sites: sites.map((site) => ({ key: site.key, name: site.name, origins: site.origins.length })),
  };
};
