import { type HealthResponse, type Problem } from '@blua/contracts';
import { applyApiSecurityHeaders, REQUEST_ID_HEADER, resolveRequestId } from '@blua/security';

function withSecurityHeaders(response: Response, requestId: string): Response {
  response.headers.set(REQUEST_ID_HEADER, requestId);
  response.headers.set('Cache-Control', 'no-store');
  applyApiSecurityHeaders(response.headers);
  return response;
}

function jsonResponse(body: HealthResponse, requestId: string): Response {
  return withSecurityHeaders(
    Response.json(body, {
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    }),
    requestId,
  );
}

function notFoundResponse(path: string, requestId: string): Response {
  const problem: Problem = {
    type: 'https://docs.blua.dev/problems/not-found',
    title: 'Resource not found',
    status: 404,
    code: 'route_not_found',
    detail: 'The requested endpoint does not exist.',
    instance: path,
    requestId,
    fields: [],
  };
  return withSecurityHeaders(
    new Response(JSON.stringify(problem), {
      status: 404,
      headers: { 'Content-Type': 'application/problem+json; charset=UTF-8' },
    }),
    requestId,
  );
}

export function handleHttpRequest(request: Request, env: Env): Response {
  const requestId = resolveRequestId(request.headers);
  const path = new URL(request.url).pathname;

  if (request.method === 'GET' && path === '/health/live') {
    return jsonResponse(
      {
        status: 'ok',
        service: 'jobs',
        version: env.APP_VERSION,
        environment: env.ENVIRONMENT,
        requestId,
        timestamp: new Date().toISOString(),
      },
      requestId,
    );
  }

  return notFoundResponse(path.slice(0, 500), requestId);
}
