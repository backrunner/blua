import { z } from 'zod';

export const systemHealthProbeEventSchema = z.strictObject({
  id: z.uuid(),
  type: z.literal('system.health-probe.v1'),
  version: z.literal(1),
  occurredAt: z.iso.datetime({ offset: true }),
  trace: z.strictObject({
    correlationId: z.string().min(1).max(100),
  }),
  data: z.strictObject({}),
});

export type SystemHealthProbeEvent = z.infer<typeof systemHealthProbeEventSchema>;
