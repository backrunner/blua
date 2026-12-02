import type { dataSchema } from '@blua/db';
import { generateGuestToken, hashGuestToken } from '@blua/domain';

import { sha256Hex } from './hash.js';
import { uuidv7 } from './ids.js';

export const GUEST_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const GUEST_TOKEN_HEADER = 'Blua-Guest-Token';

export interface GuestIdentity {
  readonly actorId: string;
  readonly sessionId: string;
}

export type ActorRow = typeof dataSchema.siteActors.$inferSelect;
export type GuestSessionRow = typeof dataSchema.guestSessions.$inferSelect;

export interface NewGuestIdentity {
  readonly actorRow: ActorRow;
  readonly sessionRow: GuestSessionRow;
  readonly token: string;
}

// Builds (but does not insert) the actor + session rows for a fresh guest so
// the caller can persist them inside the same D1 batch as the comment write.
export async function buildNewGuestIdentity(
  siteId: string,
  displayName: string,
  websiteUrl: string | null,
  origin: string | null,
): Promise<NewGuestIdentity> {
  const now = new Date();
  const token = generateGuestToken();
  const tokenHash = await hashGuestToken(token);
  const originHash = origin === null ? null : await sha256Hex(origin);

  const actorRow: ActorRow = {
    id: uuidv7(),
    siteId,
    kind: 'guest',
    avatarKey: null,
    userId: null,
    notify: false,
    displayName,
    websiteUrl,
    status: 'active',
    createdAt: now,
    updatedAt: now,
  };
  const sessionRow: GuestSessionRow = {
    id: uuidv7(),
    siteId,
    actorId: actorRow.id,
    tokenHash,
    originHash,
    authSessionId: null,
    expiresAt: new Date(now.getTime() + GUEST_SESSION_TTL_MS),
    revokedAt: null,
    createdAt: now,
  };
  return { actorRow, sessionRow, token };
}
