import { z } from 'zod';

export const problemFieldSchema = z.strictObject({
  path: z.array(z.union([z.string(), z.number().int().nonnegative()])).max(20),
  reason: z.string().min(1).max(80),
});

export const problemSchema = z
  .strictObject({
    type: z.url(),
    title: z.string().min(1).max(160),
    status: z.number().int().min(400).max(599),
    code: z.string().regex(/^[a-z][a-z0-9_]{2,79}$/),
    detail: z.string().min(1).max(500),
    instance: z.string().startsWith('/').max(500),
    requestId: z.string().regex(/^req_[A-Za-z0-9_-]{16,80}$/),
    retryAfter: z.number().int().nonnegative().optional(),
    fields: z.array(problemFieldSchema).max(100).default([]),
  })
  .meta({ id: 'Problem' });

export type Problem = z.infer<typeof problemSchema>;
