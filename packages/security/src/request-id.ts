const REQUEST_ID_PATTERN = /^req_[A-Za-z0-9_-]{16,80}$/;
const REQUEST_ID_HEADER = 'X-Request-ID';

export function isTrustedRequestId(value: string | null): value is string {
  return value !== null && REQUEST_ID_PATTERN.test(value);
}

export function createRequestId(): string {
  return `req_${crypto.randomUUID().replaceAll('-', '')}`;
}

export function resolveRequestId(headers: Headers): string {
  const provided = headers.get(REQUEST_ID_HEADER);
  if (isTrustedRequestId(provided)) return provided;

  return createRequestId();
}

export { REQUEST_ID_HEADER };
