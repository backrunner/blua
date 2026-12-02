import { read, type Site } from '#lib/server/management.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  // Without sites the page still works with sample data.
  const sites = await read<Site[]>(event, '/v1/admin/sites').catch((): Site[] => []);
  return {
    sites: sites.map((site) => ({ key: site.key, name: site.name, origins: site.origins })),
  };
};
