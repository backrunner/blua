import { problemSchema, type Problem } from '@blua/contracts';
import type { ZodError } from 'zod';

export interface ProblemField {
  path: (string | number)[];
  reason: string;
}

interface ProblemContext {
  get(key: 'requestId'): string;
  req: { url: string };
}

export interface ProblemInit {
  readonly status: 400 | 403 | 404 | 409 | 429;
  readonly code: string;
  readonly title: string;
  readonly detail: string;
  readonly fields?: readonly ProblemField[];
  readonly retryAfter?: number;
}

export function createApiProblem(context: ProblemContext, init: ProblemInit): Problem {
  const problem: Problem = {
    type: `https://docs.blua.dev/problems/${init.code.replace(/_/g, '-')}`,
    title: init.title,
    status: init.status,
    code: init.code,
    detail: init.detail,
    instance: new URL(context.req.url).pathname.slice(0, 500),
    requestId: context.get('requestId'),
    fields: [...(init.fields ?? [])],
    ...(init.retryAfter !== undefined ? { retryAfter: init.retryAfter } : {}),
  };
  return problemSchema.parse(problem);
}

export function problemResponse(problem: Problem): Response {
  return new Response(JSON.stringify(problem), {
    status: problem.status,
    headers: { 'Content-Type': 'application/problem+json; charset=UTF-8' },
  });
}

export function problemJson(context: ProblemContext, init: ProblemInit): Response {
  return problemResponse(createApiProblem(context, init));
}

export function zodProblemFields(error: ZodError): ProblemField[] {
  return error.issues.slice(0, 100).map((issue) => ({
    path: issue.path.filter((key): key is string | number => typeof key !== 'symbol').slice(0, 20),
    reason: issue.code.slice(0, 80),
  }));
}

export function validationFailedJson(context: ProblemContext, error: ZodError): Response {
  return problemJson(context, {
    status: 400,
    code: 'validation_failed',
    title: 'Validation failed',
    detail: 'The request did not match the API contract.',
    fields: zodProblemFields(error),
  });
}

export type ProblemStatus = 400 | 403 | 404 | 409 | 429;

interface ProblemResponseDefinition {
  description: string;
  content: { 'application/problem+json': { schema: typeof problemSchema } };
}

// Declares RFC problem responses on OpenAPI routes with literal status keys
// so handler return types stay precise.
export function problemResponses<S extends ProblemStatus>(
  ...statuses: S[]
): Record<S, ProblemResponseDefinition> {
  return Object.fromEntries(
    statuses.map((status) => [
      status,
      {
        description: 'RFC 9457 problem response',
        content: { 'application/problem+json': { schema: problemSchema } },
      },
    ]),
  ) as Record<S, ProblemResponseDefinition>;
}
