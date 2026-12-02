import { read, type Site } from '#lib/server/management.js';
import type { PageServerLoad } from './$types';
export const load: PageServerLoad = async (event) => {
  const [sites, backups, erasure] = await Promise.all([
    read<Site[]>(event, '/v1/admin/sites'),
    read<{ items: { id: string; created: string; size: number }[]; cursor: string | null }>(
      event,
      '/v1/admin/backups?cursor=' + encodeURIComponent(event.url.searchParams.get('cursor') ?? ''),
    ),
    read<{ id: string; kind: string; created_at: number }[]>(event, '/v1/admin/erasure'),
  ]);
  return { sites, backups, erasure };
};
