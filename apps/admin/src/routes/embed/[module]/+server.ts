import lazy from '@blua/embed/browser/lazy?raw';
import account from '@blua/embed/browser/account?raw';
import frame from '@blua/embed/browser/frame?raw';
import host from '@blua/embed/browser/host?raw';
import callouts from '@blua/embed/browser/callouts?raw';
import { browserModule } from '#lib/server/browser-module.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params }) => {
  if (params.module === 'lazy.js') return browserModule(lazy);
  if (params.module === 'account.js') return browserModule(account);
  if (params.module === 'frame.js') return browserModule(frame);
  if (params.module === 'host.js') return browserModule(host);
  if (params.module === 'callouts.js') return browserModule(callouts);
  return new Response(null, { status: 404 });
};
