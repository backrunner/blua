import { defineParams } from '@sveltejs/kit/params';

export const params = defineParams({
  embedScript: (value) => (value === 'embed.js' ? value : undefined),
});
