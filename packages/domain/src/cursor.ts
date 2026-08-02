import { base64UrlToBytes, bytesToBase64Url } from './base64url.js';

export const CURSOR_TTL_MS = 24 * 60 * 60 * 1000;

export interface CursorPosition {
  readonly sort: string;
  readonly lastCreatedAt: number;
  readonly lastId: string;
}

export interface EncodeCursorOptions {
  readonly ttlMs?: number;
  readonly now?: number;
}

interface CursorEnvelope extends CursorPosition {
  readonly v: 1;
  readonly exp: number;
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

export async function encodeCursor(
  position: CursorPosition,
  secret: string,
  options: EncodeCursorOptions = {},
): Promise<string> {
  const now = options.now ?? Date.now();
  const ttlMs = options.ttlMs ?? CURSOR_TTL_MS;
  const envelope: CursorEnvelope = { v: 1, ...position, exp: now + ttlMs };
  const payload = bytesToBase64Url(new TextEncoder().encode(JSON.stringify(envelope)));
  const key = await hmacKey(secret);
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  return `${payload}.${bytesToBase64Url(new Uint8Array(signature))}`;
}

export async function decodeCursor(token: string, secret: string): Promise<CursorPosition | null> {
  const parts = token.split('.');
  if (parts.length !== 2) {
    return null;
  }
  const [payload, signaturePart] = parts as [string, string];

  const signature = base64UrlToBytes(signaturePart);
  if (signature === null) {
    return null;
  }
  const key = await hmacKey(secret);
  const valid = await crypto.subtle.verify(
    'HMAC',
    key,
    signature,
    new TextEncoder().encode(payload),
  );
  if (!valid) {
    return null;
  }

  const payloadBytes = base64UrlToBytes(payload);
  if (payloadBytes === null) {
    return null;
  }

  let envelope: unknown;
  try {
    envelope = JSON.parse(new TextDecoder().decode(payloadBytes));
  } catch {
    return null;
  }
  if (typeof envelope !== 'object' || envelope === null) {
    return null;
  }
  const candidate = envelope as Record<string, unknown>;
  if (
    candidate.v !== 1 ||
    typeof candidate.sort !== 'string' ||
    typeof candidate.lastCreatedAt !== 'number' ||
    !Number.isFinite(candidate.lastCreatedAt) ||
    typeof candidate.lastId !== 'string' ||
    typeof candidate.exp !== 'number'
  ) {
    return null;
  }
  if (candidate.exp <= Date.now()) {
    return null;
  }
  return {
    sort: candidate.sort,
    lastCreatedAt: candidate.lastCreatedAt,
    lastId: candidate.lastId,
  };
}
