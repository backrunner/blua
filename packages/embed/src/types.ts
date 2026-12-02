export const BLUA_COMMENTS_TAG = 'blua-comments';

export type BluaAvatarTone =
  'pink' | 'mint' | 'sky' | 'lilac' | 'butter' | 'peach' | 'rose' | 'aqua';

export const BLUA_AVATAR_TONES: readonly BluaAvatarTone[] = [
  'pink',
  'mint',
  'sky',
  'lilac',
  'butter',
  'peach',
  'rose',
  'aqua',
];

export type BluaCommentStatus = 'published' | 'pending' | 'deleted';
export type BluaVoteValue = 'up' | 'down';

// Shared rendering model for API and preview/local modes. `html` is always
// server- or domain-sanitized SafeCommentHtml, never raw user input.
export interface BluaCommentView {
  readonly id: string;
  readonly parentId: string | null;
  readonly rootId: string;
  readonly replyToId: string | null;
  readonly depth: number;
  readonly authorName: string;
  readonly avatarKey?: string;
  readonly imageDescription?: string;
  readonly imageWidth?: number;
  readonly imageHeight?: number;
  readonly authorUrl?: string | undefined;
  readonly authorBadge?: string | undefined;
  readonly initials: string;
  readonly avatarTone: BluaAvatarTone;
  readonly html: string;
  readonly plainText: string;
  readonly createdAt: string;
  readonly status: BluaCommentStatus;
  readonly upVotes: number;
  readonly downVotes: number;
  readonly replyCount: number;
  readonly viewerVote: BluaVoteValue | null;
  readonly own: boolean;
  replies: BluaCommentView[];
}

// Backwards-compatible alias for the old preview comment shape.
export type BluaCommentData = BluaCommentView;

export interface BluaCommentCreateDetail {
  readonly content: string;
  readonly parentId: string | null;
}

export interface BluaCommentUpdateDetail {
  readonly commentId: string;
  readonly content: string;
}

export interface BluaCommentDeleteDetail {
  readonly commentId: string;
}

export interface BluaVoteDetail {
  readonly commentId: string;
  readonly value: BluaVoteValue | null;
}

export interface BluaReadyDetail {
  readonly mode: 'api' | 'local';
}

export interface BluaErrorDetail {
  readonly code: string;
  readonly message: string;
}

export interface BluaReplyTarget {
  readonly commentId: string;
  readonly rootId: string;
  readonly authorName: string;
}

export function initialsForName(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.charAt(0) ?? 'G';
  const second = words.length > 1 ? (words[1]?.charAt(0) ?? '') : '';
  return `${first}${second}`.toUpperCase();
}

export function avatarToneForName(name: string): BluaAvatarTone {
  let hash = 0;
  for (let index = 0; index < name.length; index += 1) {
    hash = (hash * 31 + name.charCodeAt(index)) >>> 0;
  }
  return BLUA_AVATAR_TONES[hash % BLUA_AVATAR_TONES.length] ?? 'pink';
}
