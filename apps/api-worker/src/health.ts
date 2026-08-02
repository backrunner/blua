import { type HealthResponse } from '@blua/contracts';
import { summarizeReadiness, type DependencyProbeResult } from '@blua/domain';
import { classifyError, logSafeError } from '@blua/security';

interface HealthContext {
  readonly environment: string;
  readonly requestId: string;
  readonly version: string;
}

function createBaseHealth(context: HealthContext): Omit<HealthResponse, 'checks' | 'status'> {
  return {
    service: 'api',
    version: context.version,
    environment: context.environment,
    requestId: context.requestId,
    timestamp: new Date().toISOString(),
  };
}

export function createLivenessResponse(context: HealthContext): HealthResponse {
  return {
    ...createBaseHealth(context),
    status: 'ok',
  };
}

async function probeD1(
  name: string,
  binding: D1Database,
  requestId: string,
): Promise<DependencyProbeResult> {
  try {
    const result = await binding.prepare('SELECT 1 AS ok').first<{ ok: number }>();
    return { name, ok: result?.ok === 1 };
  } catch (error) {
    logSafeError({
      event: 'storage_probe_failed',
      requestId,
      errorClass: classifyError(error),
      method: 'GET',
      route: '/v1/health/storage',
    });
    return { name, ok: false };
  }
}

export async function createStorageHealthResponse(
  context: HealthContext,
  bindings: Pick<Env, 'CONTROL' | 'DATA_00'>,
): Promise<HealthResponse> {
  const checks = await Promise.all([
    probeD1('control-d1', bindings.CONTROL, context.requestId),
    probeD1('data-00-d1', bindings.DATA_00, context.requestId),
  ]);
  const summary = summarizeReadiness(checks);

  return {
    ...createBaseHealth(context),
    status: summary.status,
    checks: summary.checks.map((check) => ({
      name: check.name,
      status: check.ok ? 'ok' : 'failed',
    })),
  };
}
