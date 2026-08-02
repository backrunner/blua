import type { PagePublic, SitePublic } from '@blua/contracts';
import type { SiteRow, PageRow } from './site.js';

// Phase B exposes a single fixed public config version and feature set until
// site configuration lands in a later phase.
export function toSitePublic(site: SiteRow, challengeSiteKey?: string): SitePublic {
  return {
    key: site.siteKey,
    name: site.name,
    locale: 'en',
    configVersion: 1,
    features: { guestCommenting: true, voting: true },
    ...(challengeSiteKey
      ? {
          challenge: {
            provider: 'turnstile' as const,
            siteKey: challengeSiteKey,
            mode: 'managed' as const,
          },
        }
      : {}),
  };
}

export function toPagePublic(page: PageRow): PagePublic {
  return {
    id: page.id,
    key: page.pageKey,
    title: page.title,
    canonicalUrl: page.canonicalUrl,
    status: page.status,
    commentCount: page.commentCount,
    rootCount: page.rootCount,
    lastCommentedAt: page.lastCommentedAt?.toISOString() ?? null,
  };
}
