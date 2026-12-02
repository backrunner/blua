import type { PagePublic, SitePublic } from '@blua/contracts';
import type { SiteRow, PageRow } from './site.js';

// The public projection contains only site settings that an embed may disclose.
export function toSitePublic(
  site: SiteRow,
  challengeSiteKey?: string,
  privacyUrl?: string,
  commentImages = false,
): SitePublic {
  return {
    key: site.siteKey,
    name: site.name,
    locale: 'en',
    configVersion: site.updatedAt.getTime(),
    ...(privacyUrl ? { privacyUrl } : {}),
    features: { guestCommenting: true, voting: true, commentImages },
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
