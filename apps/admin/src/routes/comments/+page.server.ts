import { readAdminComments } from '$lib/server/comments.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ platform }) => {
  const comments = await readAdminComments(platform?.env.API);

  return {
    comments,
  };
};
