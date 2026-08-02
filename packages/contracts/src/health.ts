import { z } from 'zod';

export const serviceNameSchema = z.enum(['api', 'assets', 'jobs']);
export const healthStatusSchema = z.enum(['ok', 'degraded']);
export const dependencyStatusSchema = z.enum(['ok', 'failed']);

export const dependencyCheckSchema = z.strictObject({
  name: z.string().min(1).max(40),
  status: dependencyStatusSchema,
});

export const healthResponseSchema = z
  .strictObject({
    status: healthStatusSchema,
    service: serviceNameSchema,
    version: z.string().min(1).max(40),
    environment: z.string().min(1).max(40),
    requestId: z.string().regex(/^req_[A-Za-z0-9_-]{16,80}$/),
    timestamp: z.iso.datetime({ offset: true }),
    checks: z.array(dependencyCheckSchema).max(10).optional(),
  })
  .meta({ id: 'HealthResponse' });

export type DependencyCheck = z.infer<typeof dependencyCheckSchema>;
export type HealthResponse = z.infer<typeof healthResponseSchema>;
