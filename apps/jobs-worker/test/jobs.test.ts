import { healthResponseSchema, systemHealthProbeEventSchema } from '@blua/contracts';
import { exports as workerExports } from 'cloudflare:workers';

import {
  createHealthProbeEvent,
  processQueueMessage,
  type QueueMessagePort,
} from '../src/events.js';

function trackedMessage(body: unknown) {
  let acknowledgements = 0;
  let retries = 0;
  const message: QueueMessagePort = {
    body,
    ack() {
      acknowledgements += 1;
    },
    retry() {
      retries += 1;
    },
  };

  return {
    message,
    result: () => ({ acknowledgements, retries }),
  };
}

describe('jobs worker', () => {
  it('serves a side-effect-free liveness response', async () => {
    const response = await workerExports.default.fetch('https://jobs.blua.test/health/live');
    const body = healthResponseSchema.parse(await response.json());

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      status: 'ok',
      service: 'jobs',
      environment: 'development',
      version: '0.0.0',
    });
    expect(body.checks).toBeUndefined();
  });

  it('acknowledges a valid versioned health probe', () => {
    const tracked = trackedMessage(createHealthProbeEvent(new Date('2026-08-01T00:00:00Z')));

    processQueueMessage(tracked.message);

    expect(tracked.result()).toEqual({ acknowledgements: 1, retries: 0 });
  });

  it('retries unknown event types instead of acknowledging them', () => {
    const tracked = trackedMessage({
      ...createHealthProbeEvent(),
      type: 'comment.created.v1',
    });

    processQueueMessage(tracked.message);

    expect(tracked.result()).toEqual({ acknowledgements: 0, retries: 1 });
  });

  it('retries events with unexpected fields', () => {
    const tracked = trackedMessage({
      ...createHealthProbeEvent(),
      recipient: 'must-not-cross-the-queue-boundary',
    });

    processQueueMessage(tracked.message);

    expect(tracked.result()).toEqual({ acknowledgements: 0, retries: 1 });
  });

  it('creates a strict event accepted by the shared contract', () => {
    expect(() => systemHealthProbeEventSchema.parse(createHealthProbeEvent())).not.toThrow();
  });
});
