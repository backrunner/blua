import { dataSchema } from '@blua/db';
import { fixedWindowDecision } from '@blua/domain';
import { sql } from 'drizzle-orm';

import type { DataDatabase } from './site.js';

// Fixed-window limits for guest-facing mutations. Rejected requests consume
// budget too — that is deliberate, it makes bursts self-throttling. Bursts
// racing the same window can overshoot the limit by a small margin because
// the increment is not transactional with the guarded write; acceptable for
// this MVP (the persistent budget work comes later).
export const RATE_LIMITS = {
  commentCreateActor: { limit: 10, windowSeconds: 60 },
  commentCreateIp: { limit: 30, windowSeconds: 60 },
  voteActor: { limit: 30, windowSeconds: 60 },
} as const;

export interface RateLimitOutcome {
  readonly allowed: boolean;
  readonly retryAfterSeconds: number;
}

const rateLimitWindows = dataSchema.rateLimitWindows;

// Increments the caller's window counter (atomic upsert) and decides from the
// resulting count. Callers evaluate scopes BEFORE building the guarded write
// batch, so a rejected request never reaches the comment write.
export async function evaluateRateLimit(
  dataDb: DataDatabase,
  scope: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitOutcome> {
  const nowMs = Date.now();
  const windowStart = Math.floor(nowMs / 1000 / windowSeconds) * windowSeconds;

  const [row] = await dataDb
    .insert(rateLimitWindows)
    .values({ scope, windowStart, count: 1 })
    .onConflictDoUpdate({
      target: [rateLimitWindows.scope, rateLimitWindows.windowStart],
      set: { count: sql`${rateLimitWindows.count} + 1` },
    })
    .returning({ count: rateLimitWindows.count });

  const decision = fixedWindowDecision({
    count: row?.count ?? 1,
    limit,
    nowMs,
    windowSeconds,
  });
  return { allowed: decision.allowed, retryAfterSeconds: decision.retryAfterSeconds };
}
