import type { RequestEvent } from '@sveltejs/kit';
import { apiFetch } from './gateway.js';
import { error } from '@sveltejs/kit';
export async function read<T>(event: RequestEvent, path: string): Promise<T> {
  const res = await apiFetch(
    event,
    new Request(new URL(path, event.url), {
      headers: { Cookie: event.request.headers.get('Cookie') ?? '' },
    }),
  );
  if (!res.ok) error(res.status, 'Request failed');
  return (await res.json()) as T;
}
export interface Site {
  origins: string[];
  key: string;
  name: string;
  policy: {
    moderation: string;
    privacyUrl?: string;
    reviewProbability: number;
    spamProbability: number;
    blockedTerms: string[];
    postsPerMinute: number;
    ipPostsPerMinute: number;
    votesPerMinute: number;
    imagesPerSite: number;
    cooldownMinutes: number;
  };
}
export interface ModerationRow {
  id: string;
  actor_id: string;
  author_name: string;
  plain_text: string;
  status: string;
  status_reason: string | null;
  created_at: number;
  version: number;
  page_key: string;
  actor_status: string | null;
  image_description: string | null;
}
