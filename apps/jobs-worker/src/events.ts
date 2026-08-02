import { systemHealthProbeEventSchema, type SystemHealthProbeEvent } from '@blua/contracts';
import { createRequestId, logSafeError } from '@blua/security';

export interface QueueMessagePort {
  readonly body: unknown;
  ack(): void;
  retry(): void;
}

export function processQueueMessage(message: QueueMessagePort): void {
  const event = systemHealthProbeEventSchema.safeParse(message.body);
  if (!event.success) {
    logSafeError({
      event: 'queue_event_rejected',
      requestId: createRequestId(),
      errorClass: 'EventValidationError',
      route: 'system.health-probe.v1',
    });
    message.retry();
    return;
  }

  message.ack();
}

export function processQueueBatch(batch: MessageBatch<unknown>): void {
  for (const message of batch.messages) processQueueMessage(message);
}

export function createHealthProbeEvent(now = new Date()): SystemHealthProbeEvent {
  const id = crypto.randomUUID();
  return {
    id,
    type: 'system.health-probe.v1',
    version: 1,
    occurredAt: now.toISOString(),
    trace: { correlationId: id },
    data: {},
  };
}

export async function enqueueScheduledHealthProbe(env: Pick<Env, 'EVENTS_QUEUE'>): Promise<void> {
  await env.EVENTS_QUEUE.send(createHealthProbeEvent(), { contentType: 'json' });
}
