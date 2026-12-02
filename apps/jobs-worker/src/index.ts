import { processOutbox, type DeliverySettings } from '@blua/services';
import { WorkerMailer } from 'worker-mailer';

import { processQueueBatch } from './events.js';
import { handleHttpRequest } from './http.js';

export default {
  fetch(request, env) {
    return handleHttpRequest(request, env);
  },
  queue(batch) {
    processQueueBatch(batch);
  },
  scheduled(_controller, bindings) {
    const env: Env & DeliverySettings = bindings;
    return processOutbox(env, async (message) => {
      const smtpHost = env.SMTP_HOST?.trim();
      if (!smtpHost) throw new Error('Missing SMTP_HOST');
      const rawPort = env.SMTP_PORT?.trim() ?? '';
      const port = Number(rawPort.length > 0 ? rawPort : 465);
      const client = await WorkerMailer.connect({
        host: smtpHost,
        port,
        secure: port === 465,
        startTls: port !== 465,
        ...(env.SMTP_USER && env.SMTP_PASSWORD
          ? { credentials: { username: env.SMTP_USER, password: env.SMTP_PASSWORD } }
          : {}),
      });
      try {
        await client.send(message);
      } finally {
        await client.close();
      }
    });
  },
} satisfies ExportedHandler<Env, unknown>;
