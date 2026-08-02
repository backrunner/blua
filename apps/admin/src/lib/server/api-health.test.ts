import { describe, expect, it } from 'vitest';

import { readApiStatus } from './api-health.js';

const baseHealth = {
  service: 'api' as const,
  version: '0.0.0',
  environment: 'test',
  requestId: 'req_0123456789abcdef',
  timestamp: '2026-08-01T00:00:00.000Z',
};

describe('admin API health projection', () => {
  it('maps a validated response to an operational view', async () => {
    const status = await readApiStatus({
      fetch: () =>
        Promise.resolve(
          Response.json({
            ...baseHealth,
            status: 'ok',
            checks: [
              { name: 'control-d1', status: 'ok' },
              { name: 'data-00-d1', status: 'ok' },
            ],
          }),
        ),
    });

    expect(status.state).toBe('operational');
    expect(status.checks).toHaveLength(2);
    expect(status.requestId).toBe(baseHealth.requestId);
  });

  it('keeps a valid degraded response distinct from transport failure', async () => {
    const status = await readApiStatus({
      fetch: () =>
        Promise.resolve(
          Response.json(
            {
              ...baseHealth,
              status: 'degraded',
              checks: [{ name: 'data-00-d1', status: 'failed' }],
            },
            { status: 503 },
          ),
        ),
    });

    expect(status.state).toBe('degraded');
    expect(status.checks).toEqual([{ name: 'data-00-d1', status: 'failed' }]);
  });

  it('fails closed when the service binding is absent', async () => {
    const status = await readApiStatus(undefined);

    expect(status.state).toBe('unavailable');
    expect(status.checks).toEqual([]);
    expect(status.latencyMs).toBeNull();
  });
});
