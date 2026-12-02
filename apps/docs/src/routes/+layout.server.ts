import pages from 'virtual:svedocs/pages';

// Language links need heading IDs across translations, without loading their articles.
const sectionIds = Object.fromEntries(
  pages
    .filter((page) => !page.hidden && page.headings.length)
    .map((page) => [page.routePath, page.headings.map((heading) => heading.id)]),
);

export const load = () => ({ sectionIds });
