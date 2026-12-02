import { defineEnvVars } from '@sveltejs/kit/env';

const optional = { schema: (value: string | undefined) => value };

function apiBinding(value: unknown): Env['API'] | undefined {
  if (value === undefined) return undefined;
  if (
    typeof value === 'object' &&
    value !== null &&
    'fetch' in value &&
    typeof value.fetch === 'function'
  )
    return value as Env['API'];
  throw new Error('API must be a Workers service binding');
}

export const variables = defineEnvVars({
  API: { schema: apiBinding },
  APP_VERSION: optional,
  ENVIRONMENT: optional,
  BLUA_INTERNAL_ORIGIN: optional,
  BLUA_TARGET: optional,
  BLUA_FRAME_PLUGINS: optional,
  PORT: optional,
});
