export const DEFAULT_RATE_WINDOW_SECONDS = 60;

export interface FixedWindowInput {
  /** Count for the current window INCLUDING this request. */
  readonly count: number;
  readonly limit: number;
  readonly nowMs?: number;
  readonly windowSeconds?: number;
}

export interface FixedWindowDecision {
  readonly allowed: boolean;
  readonly retryAfterSeconds: number;
}

// Pure fixed-window decision: a request is allowed while the window count
// stays at or below the limit; rejected callers learn when the window resets.
export function fixedWindowDecision(input: FixedWindowInput): FixedWindowDecision {
  const nowMs = input.nowMs ?? Date.now();
  const windowSeconds = input.windowSeconds ?? DEFAULT_RATE_WINDOW_SECONDS;
  const elapsedSeconds = Math.floor(nowMs / 1000) % windowSeconds;
  const retryAfterSeconds = Math.max(1, windowSeconds - elapsedSeconds);
  return { allowed: input.count <= input.limit, retryAfterSeconds };
}
