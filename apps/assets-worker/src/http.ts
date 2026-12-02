import { type HealthResponse, type Problem } from '@blua/contracts';
import { applyApiSecurityHeaders, REQUEST_ID_HEADER, resolveRequestId } from '@blua/security';

import { createLivenessResponse, createStorageHealthResponse } from './health.js';

function applyResponseHeaders(response: Response, requestId: string): Response {
  response.headers.set(REQUEST_ID_HEADER, requestId);
  response.headers.set('Cache-Control', 'no-store');
  response.headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  applyApiSecurityHeaders(response.headers);
  return response;
}

function healthResponse(body: HealthResponse, requestId: string): Response {
  return applyResponseHeaders(
    Response.json(body, {
      status: body.status === 'ok' ? 200 : 503,
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    }),
    requestId,
  );
}

function problemResponse(
  requestId: string,
  instance: string,
  code: 'asset_access_disabled' | 'route_not_found',
  headOnly: boolean,
): Response {
  const problem: Problem = {
    type: `https://docs.blua.dev/problems/${code.replaceAll('_', '-')}`,
    title: 'Resource not found',
    status: 404,
    code,
    detail: 'The requested resource does not exist.',
    instance,
    requestId,
    fields: [],
  };
  return applyResponseHeaders(
    new Response(headOnly ? null : JSON.stringify(problem), {
      status: 404,
      headers: { 'Content-Type': 'application/problem+json; charset=UTF-8' },
    }),
    requestId,
  );
}

function context(env: Env, requestId: string) {
  return {
    version: env.APP_VERSION,
    environment: env.ENVIRONMENT,
    requestId,
  };
}

export async function handleHttpRequest(request: Request, env: Env): Promise<Response> {
  const requestId = resolveRequestId(request.headers);
  const path = new URL(request.url).pathname;

  if (request.method === 'GET' && path === '/health/live') {
    return healthResponse(createLivenessResponse(context(env, requestId)), requestId);
  }

  if (request.method === 'GET' && path === '/v1/health/storage') {
    const health = await createStorageHealthResponse(context(env, requestId), env.ASSETS_BUCKET);
    return healthResponse(health, requestId);
  }

  if ((request.method === 'GET' || request.method === 'HEAD') && path.startsWith('/a/')) {
    return problemResponse(requestId, '/a/*', 'asset_access_disabled', request.method === 'HEAD');
  }

  return problemResponse(
    requestId,
    path.slice(0, 500),
    'route_not_found',
    request.method === 'HEAD',
  );
}
