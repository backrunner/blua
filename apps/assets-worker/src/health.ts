import { type HealthResponse } from '@blua/contracts';
import { classifyError, logSafeError } from '@blua/security';

interface HealthContext {
  readonly environment: string;
  readonly requestId: string;
  readonly version: string;
}

function createBaseHealth(context: HealthContext): Omit<HealthResponse, 'checks' | 'status'> {
  return {
    service: 'assets',
    version: context.version,
    environment: context.environment,
    requestId: context.requestId,
    timestamp: new Date().toISOString(),
  };
}

export function createLivenessResponse(context: HealthContext): HealthResponse {
  return { ...createBaseHealth(context), status: 'ok' };
}

export async function createStorageHealthResponse(
  context: HealthContext,
  bucket: R2Bucket,
): Promise<HealthResponse> {
  let available = false;
  try {
    await bucket.head('__blua_internal/health-probe');
    available = true;
  } catch (error) {
    logSafeError({
      event: 'storage_probe_failed',
      requestId: context.requestId,
      errorClass: classifyError(error),
      method: 'GET',
      route: '/v1/health/storage',
    });
  }

  return {
    ...createBaseHealth(context),
    status: available ? 'ok' : 'degraded',
    checks: [{ name: 'assets-r2', status: available ? 'ok' : 'failed' }],
  };
}
