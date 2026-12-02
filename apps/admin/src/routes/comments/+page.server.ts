import type { PageServerLoad } from './$types';
import { read, type Site, type ModerationRow } from '#lib/server/management.js';
export const load: PageServerLoad = async (event) => {
  const sites = await read<Site[]>(event, '/v1/admin/sites');
  const site = event.url.searchParams.get('site') ?? sites[0]?.key ?? '';
  const params = new URLSearchParams(event.url.searchParams);
  params.set('site', site);
  params.delete('lang');
  if (!params.get('status')) params.delete('status');
  if (!params.get('before')) params.delete('before');
  const list = site
    ? await read<{ items: ModerationRow[]; next: string | null }>(
        event,
        '/v1/admin/comments?' + params.toString(),
      )
    : { items: [], next: null };
  return { sites, site, q: params.get('q') ?? '', status: params.get('status') ?? '', ...list };
};
