import { healthResponseSchema, problemSchema } from '@blua/contracts';
import { env, exports as workerExports } from 'cloudflare:workers';

describe('assets worker', () => {
  it('reports liveness without touching R2', async () => {
    const response = await workerExports.default.fetch('https://assets.blua.test/health/live');
    const body = healthResponseSchema.parse(await response.json());

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      status: 'ok',
      service: 'assets',
      environment: 'development',
      version: '0.0.0',
    });
    expect(body.checks).toBeUndefined();
  });

  it('checks the R2 binding without creating a probe object', async () => {
    const response = await workerExports.default.fetch(
      'https://assets.blua.test/v1/health/storage',
    );
    const body = healthResponseSchema.parse(await response.json());
    const probeObject = await env.ASSETS_BUCKET.head('__blua_internal/health-probe');

    expect(response.status).toBe(200);
    expect(body.checks).toEqual([{ name: 'assets-r2', status: 'ok' }]);
    expect(probeObject).toBeNull();
  });

  it('does not expose an object while the asset gateway is disabled', async () => {
    await env.ASSETS_BUCKET.put('private/secret-key', 'private-content');

    const response = await workerExports.default.fetch(
      'https://assets.blua.test/a/private/secret-key?signature=secret',
    );
    const body = problemSchema.parse(await response.json());

    expect(response.status).toBe(404);
    expect(body.code).toBe('asset_access_disabled');
    expect(body.instance).toBe('/a/*');
    expect(JSON.stringify(body)).not.toContain('secret-key');
    expect(JSON.stringify(body)).not.toContain('private-content');
  });

  it('returns an empty fail-closed HEAD response', async () => {
    const response = await workerExports.default.fetch(
      'https://assets.blua.test/a/private/secret-key',
      { method: 'HEAD' },
    );

    expect(response.status).toBe(404);
    expect(await response.text()).toBe('');
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
  });
});
