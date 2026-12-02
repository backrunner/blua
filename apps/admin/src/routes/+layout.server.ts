import { APP_VERSION, ENVIRONMENT } from '$app/env/private';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals, url }) => ({
  locale: locals.locale,
  publicOrigin: url.origin,
  runtime: {
    environment: ENVIRONMENT ?? 'local',
    version: APP_VERSION ?? '0.0.0',
  },
});
