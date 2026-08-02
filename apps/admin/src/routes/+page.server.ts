import { readApiStatus } from '$lib/server/api-health.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ platform }) => {
  const api = await readApiStatus(platform?.env.API);

  return {
    api,
  };
};
