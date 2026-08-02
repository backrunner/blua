import { healthResponseSchema, problemSchema } from '@blua/contracts';
import { exports as workerExports } from 'cloudflare:workers';

const api = workerExports.default;

describe('api worker', () => {
  it('reports liveness without dependency checks', async () => {
    const response = await api.fetch('https://api.blua.test/health/live');
    const body = healthResponseSchema.parse(await response.json());

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(body).toMatchObject({
      status: 'ok',
      service: 'api',
      environment: 'development',
      version: '0.0.0',
    });
    expect(body.checks).toBeUndefined();
    expect(response.headers.get('x-request-id')).toBe(body.requestId);
  });

  it('probes both D1 bindings for storage readiness', async () => {
    const response = await api.fetch('https://api.blua.test/v1/health/storage');
    const body = healthResponseSchema.parse(await response.json());

    expect(response.status).toBe(200);
    expect(body.status).toBe('ok');
    expect(body.checks).toEqual([
      { name: 'control-d1', status: 'ok' },
      { name: 'data-00-d1', status: 'ok' },
    ]);
  });

  it('only trusts request IDs in the supported format', async () => {
    const trusted = 'req_0123456789abcdef';
    const trustedResponse = await api.fetch('https://api.blua.test/health/live', {
      headers: { 'X-Request-ID': trusted },
    });
    const untrustedResponse = await api.fetch('https://api.blua.test/health/live', {
      headers: { 'X-Request-ID': 'trace-0123456789abcdef' },
    });

    expect(trustedResponse.headers.get('x-request-id')).toBe(trusted);
    expect(untrustedResponse.headers.get('x-request-id')).toMatch(/^req_[a-f0-9]{32}$/);
  });

  it('serves an OpenAPI 3.1 document', async () => {
    const response = await api.fetch('https://api.blua.test/openapi.json');
    const body = await response.json<{
      openapi?: unknown;
      paths?: Record<string, unknown>;
    }>();

    expect(response.status).toBe(200);
    expect(body.openapi).toBe('3.1.0');
    expect(body.paths).toHaveProperty('/health/live');
    expect(body.paths).toHaveProperty('/v1/health/storage');
  });

  it('returns a bounded RFC problem for unknown routes', async () => {
    const response = await api.fetch('https://api.blua.test/not-a-route?secret=not-echoed');
    const body = problemSchema.parse(await response.json());

    expect(response.status).toBe(404);
    expect(response.headers.get('content-type')).toContain('application/problem+json');
    expect(body.instance).toBe('/not-a-route');
    expect(JSON.stringify(body)).not.toContain('not-echoed');
  });
});
