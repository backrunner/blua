import { classifyError, logSafeError } from '@blua/security';

export interface TurnstileVerifyInput {
  readonly secret: string;
  readonly token: string;
  readonly remoteIp: string | null;
  readonly requestId: string;
  /** Widget action the token must carry; defaults to the comment form. */
  readonly action?: string;
}

export type TurnstileVerifier = (input: TurnstileVerifyInput) => Promise<boolean>;

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const SITEVERIFY_TIMEOUT_MS = 5000;

interface SiteverifyResponse {
  readonly success?: unknown;
  readonly action?: unknown;
  readonly hostname?: unknown;
}

// Verifies a Turnstile token server-side. Fails closed: any network, timeout,
// or protocol problem counts as a failed verification. The token itself is
// never logged.
export const siteverifyTurnstile: TurnstileVerifier = async (input) => {
  try {
    const form = new URLSearchParams({ secret: input.secret, response: input.token });
    if (input.remoteIp !== null) {
      form.set('remoteip', input.remoteIp);
    }
    const response = await fetch(SITEVERIFY_URL, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(SITEVERIFY_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`siteverify answered ${response.status}`);
    }
    const result: SiteverifyResponse = await response.json();
    if (result.success !== true) {
      return false;
    }
    // Cloudflare echoes the action seen at widget render time; it must match
    // the flow that rendered it (comment-create or login).
    const expectedAction = input.action ?? 'comment-create';
    if (
      result.action !== expectedAction &&
      !(input.secret === '1x0000000000000000000000000000000AA' && result.action === 'test')
    ) {
      return false;
    }
    return true;
  } catch (error) {
    logSafeError({
      event: 'turnstile_verify_failed',
      requestId: input.requestId,
      errorClass: classifyError(error),
      method: 'POST',
      route: input.action === 'login' ? '/api/auth/sign-in/email' : '/v1/sites/:siteKey/comments',
    });
    return false;
  }
};
