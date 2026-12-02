import { translate } from '@blua/embed';

// Display labels for moderation codes. Codes stay lowercase in the API; the
// UI shows sentence-case, translated text instead of CSS-capitalized codes.
const statusLabels: Record<string, string> = {
  '': 'All statuses',
  pending: 'Pending',
  published: 'Published',
  spam: 'Spam',
  rejected: 'Rejected',
  deleted: 'Deleted',
};

const reasonLabels: Record<string, string> = {
  rules: 'Automatic rules',
  operator: 'Moderator',
  manual: 'Manual review',
  links: 'Too many links',
  term: 'Blocked term',
  image_review: 'Image review',
};

export function statusLabel(locale: string, status: string): string {
  return translate(locale, statusLabels[status] ?? status);
}

export function reasonLabel(locale: string, reason: string): string {
  return translate(locale, reasonLabels[reason] ?? reason);
}

export function originCount(locale: string, count: number): string {
  return translate(locale, count === 1 ? '1 origin' : '{n} origins', { n: count });
}
