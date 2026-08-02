import { healthResponseSchema, type DependencyCheck } from '@blua/contracts';
import { classifyError, createRequestId, logSafeError } from '@blua/security';

export type ApiOperationalState = 'degraded' | 'operational' | 'unavailable';

export interface ApiStatusView {
  readonly checkedAt: string;
  readonly checks: readonly DependencyCheck[];
  readonly environment: string;
  readonly latencyMs: number | null;
  readonly requestId: string;
  readonly state: ApiOperationalState;
  readonly version: string;
}

interface HealthResponseLike {
  readonly ok: boolean;
  json(): Promise<unknown>;
}

interface ApiServiceBinding {
  fetch(
    input: string,
    init: { readonly headers: Readonly<Record<string, string>> },
  ): Promise<HealthResponseLike>;
}

function unavailableStatus(requestId: string, checkedAt: string): ApiStatusView {
  return {
    checkedAt,
    checks: [],
    environment: 'unknown',
    latencyMs: null,
    requestId,
    state: 'unavailable',
    version: 'unknown',
  };
}

export async function readApiStatus(
  binding: ApiServiceBinding | undefined,
): Promise<ApiStatusView> {
  const requestId = createRequestId();
  const checkedAt = new Date().toISOString();
  if (binding === undefined) return unavailableStatus(requestId, checkedAt);

  const startedAt = performance.now();
  try {
    const response = await binding.fetch('https://blua-api.internal/v1/health/storage', {
      headers: {
        Accept: 'application/json',
        'X-Request-ID': requestId,
      },
    });
    const payload: unknown = await response.json();
    const parsed = healthResponseSchema.safeParse(payload);
    if (!parsed.success) {
      logSafeError({
        event: 'admin_health_protocol_error',
        requestId,
        errorClass: 'HealthContractError',
        method: 'GET',
        route: '/v1/health/storage',
      });
      return unavailableStatus(requestId, checkedAt);
    }

    return {
      checkedAt,
      checks: parsed.data.checks ?? [],
      environment: parsed.data.environment,
      latencyMs: Math.max(0, Math.round(performance.now() - startedAt)),
      requestId: parsed.data.requestId,
      state: response.ok && parsed.data.status === 'ok' ? 'operational' : 'degraded',
      version: parsed.data.version,
    };
  } catch (error) {
    logSafeError({
      event: 'admin_health_request_failed',
      requestId,
      errorClass: classifyError(error),
      method: 'GET',
      route: '/v1/health/storage',
    });
    return unavailableStatus(requestId, checkedAt);
  }
}
