import {
  healthResponseSchema,
  problemSchema,
  type HealthResponse,
  type Problem,
} from '@blua/contracts';
import {
  applyApiSecurityHeaders,
  classifyError,
  logSafeError,
  REQUEST_ID_HEADER,
  resolveRequestId,
} from '@blua/security';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';

import { registerPublicReadRoutes } from './bootstrap.js';
import { registerCommentMutationRoutes, type CommentMutationDeps } from './comments.js';
import { createLivenessResponse, createStorageHealthResponse } from './health.js';
import { embedCorsMiddleware } from './lib/cors.js';
import { validationFailedJson } from './lib/problem.js';

interface AppVariables {
  requestId: string;
}

export interface AppEnvironment {
  Bindings: Env;
  Variables: AppVariables;
}

const livenessRoute = createRoute({
  method: 'get',
  path: '/health/live',
  tags: ['System'],
  summary: 'Check whether the API Worker can serve requests',
  responses: {
    200: {
      description: 'The Worker runtime is live',
      content: {
        'application/json': { schema: healthResponseSchema },
      },
    },
  },
});

const storageHealthRoute = createRoute({
  method: 'get',
  path: '/v1/health/storage',
  tags: ['System'],
  summary: 'Check the control and primary data stores',
  responses: {
    200: {
      description: 'All required storage bindings are ready',
      content: {
        'application/json': { schema: healthResponseSchema },
      },
    },
    503: {
      description: 'At least one required storage binding is unavailable',
      content: {
        'application/json': { schema: healthResponseSchema },
      },
    },
  },
});

function createProblem(requestId: string, instance: string, status: 404 | 500): Problem {
  const notFound = status === 404;
  return {
    type: `https://docs.blua.dev/problems/${notFound ? 'not-found' : 'internal-error'}`,
    title: notFound ? 'Resource not found' : 'Internal server error',
    status,
    code: notFound ? 'route_not_found' : 'internal_error',
    detail: notFound
      ? 'The requested endpoint does not exist.'
      : 'The request could not be completed.',
    instance,
    requestId,
    fields: [],
  };
}

function problemResponse(problem: Problem): Response {
  return new Response(JSON.stringify(problem), {
    status: problem.status,
    headers: { 'Content-Type': 'application/problem+json; charset=UTF-8' },
  });
}

function healthContext(context: {
  env: Pick<Env, 'APP_VERSION' | 'ENVIRONMENT'>;
  get(key: 'requestId'): string;
}) {
  return {
    version: context.env.APP_VERSION,
    environment: context.env.ENVIRONMENT,
    requestId: context.get('requestId'),
  };
}

export interface ApiAppOptions {
  readonly turnstileVerifier?: CommentMutationDeps['turnstileVerifier'];
}

export function createApiApp(options: ApiAppOptions = {}): OpenAPIHono<AppEnvironment> {
  const app = new OpenAPIHono<AppEnvironment>({
    defaultHook: (result, context) => {
      if (!result.success) {
        return validationFailedJson(context, result.error);
      }
      return undefined;
    },
  });

  app.use('*', async (context, next) => {
    const requestId = resolveRequestId(context.req.raw.headers);
    context.set('requestId', requestId);

    await next();

    context.res.headers.set(REQUEST_ID_HEADER, requestId);
    if (!context.res.headers.has('Cache-Control')) {
      context.res.headers.set('Cache-Control', 'no-store');
    }
    applyApiSecurityHeaders(context.res.headers);
  });

  app.use('/v1/sites/*', embedCorsMiddleware());

  app.openapi(livenessRoute, (context) => {
    const response: HealthResponse = createLivenessResponse(healthContext(context));
    return context.json(response, 200);
  });

  app.openapi(storageHealthRoute, async (context) => {
    const response = await createStorageHealthResponse(healthContext(context), context.env);
    if (response.status === 'ok') return context.json(response, 200);
    return context.json(response, 503);
  });

  registerPublicReadRoutes(app);
  registerCommentMutationRoutes(
    app,
    options.turnstileVerifier ? { turnstileVerifier: options.turnstileVerifier } : undefined,
  );

  app.doc('/openapi.json', {
    openapi: '3.1.0',
    info: {
      title: 'Blua API',
      version: '0.0.0',
      description: 'Cloudflare-native comment service API',
    },
  });

  app.notFound((context) => {
    const path = new URL(context.req.url).pathname;
    const problem = createProblem(context.get('requestId'), path, 404);
    problemSchema.parse(problem);
    return problemResponse(problem);
  });

  app.onError((error, context) => {
    const requestId = context.get('requestId');
    logSafeError({
      event: 'request_failed',
      requestId,
      errorClass: classifyError(error),
      method: context.req.method,
      route: context.req.routePath,
    });

    const path = new URL(context.req.url).pathname;
    const problem = createProblem(requestId, path, 500);
    return problemResponse(problem);
  });

  return app;
}
