import bundle from '@blua/embed/browser?raw';
import { browserModule } from '#lib/server/browser-module.js';

// Keep the public /embed.js URL on the same origin as the account portal.
export function GET() {
  return browserModule(bundle);
}
