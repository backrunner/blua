import { error, redirect } from '@sveltejs/kit';
import {
  createSvedocsRouteEntries,
  loadSvedocsPage,
  resolveSvedocsPageRoute,
} from 'svedocs/routes';
import components from 'virtual:svedocs/component-loaders';
import config from 'virtual:svedocs/config';
import layouts from 'virtual:svedocs/layout-loaders';
import pages from 'virtual:svedocs/page-index';
import loaders from 'virtual:svedocs/page-loaders';
import tree from 'virtual:svedocs/tree';
import type { EntryGenerator, PageLoad } from './$types';

export const entries: EntryGenerator = () =>
  createSvedocsRouteEntries(pages, config).map((path) => ({ path: path.slice(1) }));

export const load: PageLoad = async ({ params }) => {
  const route = resolveSvedocsPageRoute('/' + (params.path ?? ''), pages, config);
  if (route.status === 'redirect') redirect(307, route.location);
  if (route.status === 'missing') error(404);
  const loaded = await loadSvedocsPage(route.page, { pages: loaders, components, layouts });
  return {
    ...loaded,
    pages: pages.map((page) => (page.id === loaded.page.id ? loaded.page : page)),
    tree,
    config,
  };
};
