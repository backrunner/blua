import { handleHttpRequest } from './http.js';

export default {
  fetch(request, env) {
    return handleHttpRequest(request, env);
  },
} satisfies ExportedHandler<Env>;
