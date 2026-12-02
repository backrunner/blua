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

import { ZodError } from 'zod';
import { HTTPException } from 'hono/http-exception';
import { readLimitedBody } from './lib/request-body.js';
import { readCommentUpload, type CommentAttachment } from './lib/image-upload.js';
import { registerManagementContracts } from './management-contracts.js';
import { registerAdmin } from './admin.js';
import { registerAccounts } from './accounts.js';
import { registerCommentImages } from './lib/comment-image.js';
import { registerReplyInbox } from './replies.js';
import { authService } from './auth.js';
import { guardedSignIn } from './lib/login-guard.js';
import { siteverifyTurnstile } from './lib/turnstile.js';
import { guardCommentWrite } from './lib/abuse.js';
import type { GuestIdentity } from './lib/guest.js';
import { registerPublicReadRoutes } from './bootstrap.js';
import { registerCommentMutationRoutes, type CommentMutationDeps } from './comments.js';
import { createLivenessResponse, createStorageHealthResponse } from './health.js';
import { embedCorsMiddleware } from './lib/cors.js';
import { validationFailedJson } from './lib/problem.js';

interface AppVariables {
  requestId: string;
  guestIdentity?: GuestIdentity;
  commentAttachment?: CommentAttachment;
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
  readonly openCommentImage?: CommentMutationDeps['openCommentImage'];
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

  app.use('*', async (c, next) => {
    if (
      c.env.MAINTENANCE_MODE === '1' &&
      !(
        c.req.path.startsWith('/v1/admin/backups') ||
        c.req.path === '/v1/admin/restore' ||
        ['/api/auth/sign-in/email', '/api/auth/sign-out', '/api/auth/get-session'].includes(
          c.req.path,
        ) ||
        c.req.path === '/v1/me' ||
        c.req.path.startsWith('/health/') ||
        (c.req.method === 'GET' && c.req.path.startsWith('/v1/admin/'))
      )
    )
      return c.json({ code: 'maintenance' }, 503);
    return next();
  });
  app.use('/v1/sites/*', embedCorsMiddleware());
  app.use('/v1/sites/:siteKey/comments', guardCommentWrite);
  app.use('/v1/sites/:siteKey/comments/*', guardCommentWrite);
  app.use('*', async (c, next) => {
    const request = c.req.raw;
    // Binary readers apply their own larger limits after verifying ownership.
    if (request.body && c.req.path !== '/v1/admin/restore' && !c.req.path.endsWith('/avatar')) {
      const create = c.req.method === 'POST' && /^\/v1\/sites\/[^/]+\/comments$/.test(c.req.path);
      const contentType = request.headers.get('Content-Type') ?? '';
      if (create && /^multipart\/mixed\s*;/i.test(contentType)) {
        const upload = await readCommentUpload(request, contentType);
        c.set('commentAttachment', upload.attachment);
        c.req.raw = upload.request;
      } else {
        const limit = 64 * 1024 + (create ? 4 * Math.ceil((256 * 1024) / 3) : 0);
        c.req.raw = new Request(request, { body: await readLimitedBody(request, limit) });
      }
    }
    await next();
  });
  const loginRoutes = new Set([
    'POST /api/auth/sign-in/email',
    'POST /api/auth/sign-in/social',
    'POST /api/auth/sign-out',
    'GET /api/auth/callback/github',
    'GET /api/auth/error',
    'GET /api/auth/get-session',
    'POST /api/auth/change-password',
  ]);
  app.on(['GET', 'POST'], '/api/auth/*', (c) => {
    // Blua owns profile changes, provisioning and erasure, including their
    // storage, moderation and retention checks.
    if (!loginRoutes.has(c.req.method + ' ' + c.req.path)) return c.notFound();
    const auth = authService(c.env);
    if (!auth) return c.json({ code: 'auth_unconfigured' }, 503);
    if (c.req.method === 'POST' && c.req.path === '/api/auth/sign-in/email')
      return guardedSignIn(c, auth.handler, options.turnstileVerifier ?? siteverifyTurnstile);
    return auth.handler(c.req.raw);
  });

  app.openapi(livenessRoute, (context) => {
    const response: HealthResponse = createLivenessResponse(healthContext(context));
    return context.json(response, 200);
  });

  app.openapi(storageHealthRoute, async (context) => {
    const response = await createStorageHealthResponse(healthContext(context), context.env);
    if (response.status === 'ok') return context.json(response, 200);
    return context.json(response, 503);
  });

  registerAccounts(app);
  registerReplyInbox(app);
  registerAdmin(app);
  registerCommentImages(app);
  registerPublicReadRoutes(app);
  registerCommentMutationRoutes(app, {
    turnstileVerifier: options.turnstileVerifier ?? siteverifyTurnstile,
    ...(options.openCommentImage ? { openCommentImage: options.openCommentImage } : {}),
  });

  registerManagementContracts(app);
  app.doc('/openapi.json', {
    openapi: '3.1.0',
    info: {
      title: 'Blua API',
      version: '0.0.0',
      description: 'Cloudflare-native comment service API',
    },
  });

  app.notFound((context) => {
    const path = new URL(context.req.url).pathname.slice(0, 500);
    const problem = createProblem(context.get('requestId'), path, 404);
    problemSchema.parse(problem);
    return problemResponse(problem);
  });

  app.onError((error, context) => {
    const requestId = context.get('requestId');
    if (error instanceof HTTPException) return error.getResponse();
    if (error instanceof ZodError || error instanceof SyntaxError)
      return context.json({ code: 'invalid_request' }, 400);
    logSafeError({
      event: 'request_failed',
      requestId,
      errorClass: classifyError(error),
      method: context.req.method,
      route: context.req.routePath,
    });

    const path = new URL(context.req.url).pathname.slice(0, 500);
    const problem = createProblem(requestId, path, 500);
    return problemResponse(problem);
  });

  return app;
}
