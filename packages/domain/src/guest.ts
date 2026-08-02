import { bytesToBase64Url, bytesToHex } from './base64url.js';

export const GUEST_TOKEN_BYTES = 32;

export function generateGuestToken(): string {
  const bytes = new Uint8Array(GUEST_TOKEN_BYTES);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export async function hashGuestToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return bytesToHex(new Uint8Array(digest));
}

// Guest actor fingerprints stay deliberately simple: site_actors rows are
// already site-scoped, so the fingerprint only namespaces the actor ID and the
// site ID is accepted to document (and preserve) that scoping at call sites.
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- siteId documents the scoping contract at call sites.
export function guestActorFingerprint(actorId: string, _siteId: string): string {
  return `guest:${actorId}`;
}
