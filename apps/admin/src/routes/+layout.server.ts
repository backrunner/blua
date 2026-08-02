import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ platform }) => ({
  runtime: {
    environment: platform?.env.ENVIRONMENT ?? 'local',
    version: platform?.env.APP_VERSION ?? '0.0.0',
  },
});
