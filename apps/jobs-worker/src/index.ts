import { enqueueScheduledHealthProbe, processQueueBatch } from './events.js';
import { handleHttpRequest } from './http.js';

export default {
  fetch(request, env) {
    return handleHttpRequest(request, env);
  },
  queue(batch) {
    processQueueBatch(batch);
  },
  scheduled(_controller, env) {
    return enqueueScheduledHealthProbe(env);
  },
} satisfies ExportedHandler<Env, unknown>;
