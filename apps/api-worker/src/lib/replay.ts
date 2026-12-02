import type { CreateCommentResponse } from '@blua/contracts';

async function replayKey(secret: string) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode('blua/create-replay/v1\0' + secret),
  );
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function sealReplay(body: CreateCommentResponse, secret: string, scope: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(scope) },
    await replayKey(secret),
    new TextEncoder().encode(JSON.stringify(body)),
  );
  const packed = new Uint8Array(12 + ciphertext.byteLength);
  packed.set(iv);
  packed.set(new Uint8Array(ciphertext), 12);
  return 'v1.' + btoa(Array.from(packed, (b) => String.fromCharCode(b)).join(''));
}
export async function openReplay(
  value: string,
  secret: string,
  scope: string,
): Promise<CreateCommentResponse> {
  // Earlier deployments retained plaintext creation responses for a single replay window.
  if (!value.startsWith('v1.')) return JSON.parse(value) as CreateCommentResponse;
  const bytes = Uint8Array.from(atob(value.slice(3)), (ch) => ch.charCodeAt(0));
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: new TextEncoder().encode(scope) },
    await replayKey(secret),
    bytes.slice(12),
  );
  return JSON.parse(new TextDecoder().decode(plaintext)) as CreateCommentResponse;
}
