import type { OpenAPIHono } from '@hono/zod-openapi';
import { z } from 'zod';
import { sitePolicySchema } from '@blua/services';
import type { AppEnvironment } from './app.js';

interface Operation {
  method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  path: string;
  summary: string;
  status?: number;
  body?: z.ZodType;
  query?: z.ZodObject;
  output?: z.ZodType;
  binaryIn?: boolean;
  binaryOut?: boolean;
  public?: boolean;
}
const site = '/v1/sites/{siteKey}',
  account = site + '/account',
  admin = '/v1/admin';
const origins = z.array(z.url()).min(1).max(50),
  name = z.string().trim().min(1).max(80);
const operations: Operation[] = [
  {
    method: 'get',
    path: site + '/comments/{id}/image',
    summary: 'Read a publicly visible comment image (WebP or legacy PNG)',
    binaryOut: true,
    public: true,
  },
  {
    method: 'get',
    path: admin + '/comments/{id}/image',
    summary: 'Review a quarantined comment image',
    binaryOut: true,
  },
  {
    method: 'delete',
    path: '/v1/me/avatar',
    summary: 'Remove the default account avatar',
    status: 204,
  },
  {
    method: 'delete',
    path: account + '/avatar',
    summary: 'Remove the site avatar and its comment snapshots',
    status: 204,
  },
  {
    method: 'patch',
    path: '/v1/me/profile',
    summary: 'Set the default display name for new sites',
    body: z.strictObject({ name }),
  },
  {
    method: 'put',
    path: '/v1/me/avatar',
    summary: 'Set a default private PNG avatar for new sites',
    binaryIn: true,
  },
  {
    method: 'get',
    path: '/v1/me/avatar',
    summary: 'Read the account default avatar',
    binaryOut: true,
  },
  {
    method: 'get',
    path: '/v1/me',
    summary: 'Get account availability, the signed-in user and connected sites',
    public: true,
  },
  {
    method: 'get',
    path: '/v1/me/export',
    summary: 'Download the signed-in account and its site data',
  },
  {
    method: 'post',
    path: '/v1/me/erasure',
    summary: 'Request erasure across this installation',
    status: 202,
  },
  {
    method: 'post',
    path: '/v1/me/connect',
    summary: 'Authorize one site origin and issue an embed capability',
    body: z.strictObject({ siteKey: z.string(), origin: z.url() }),
  },
  { method: 'get', path: account, summary: 'Read a site profile' },
  {
    method: 'get',
    path: account + '/replies',
    summary: 'Read the current actor’s visible replies',
    output: z.strictObject({
      items: z
        .array(
          z.strictObject({
            id: z.string(),
            name: z.string(),
            excerpt: z.string(),
            page: z.string(),
            url: z.url({ protocol: /^https?$/ }).nullable(),
            publishedAt: z.iso.datetime(),
            read: z.boolean(),
          }),
        )
        .max(20),
      nextCursor: z.string().nullable(),
    }),
    query: z.object({ cursor: z.string().optional() }),
  },
  {
    method: 'put',
    path: account + '/replies/{id}/read',
    summary: 'Mark one received reply as read',
    status: 204,
  },
  {
    method: 'post',
    path: account + '/comment-state',
    summary: 'Read personal authorship and votes for displayed comments',
    body: z.strictObject({ ids: z.array(z.string().min(1).max(64)).min(1).max(80) }),
    output: z.strictObject({
      items: z
        .array(
          z.strictObject({
            id: z.string(),
            own: z.boolean(),
            vote: z.enum(['up', 'down']).nullable(),
          }),
        )
        .max(80),
    }),
  },
  {
    method: 'patch',
    path: account,
    summary: 'Change a nickname and reply notification preference',
    body: z.strictObject({ name, notify: z.boolean() }),
  },
  {
    method: 'put',
    path: account + '/avatar',
    summary: 'Upload a static PNG up to 512 × 512 pixels and 256 KiB',
    binaryIn: true,
  },
  {
    method: 'get',
    path: account + '/export',
    summary: 'Export the site profile, avatar, comments and votes',
  },
  {
    method: 'post',
    path: account + '/erasure',
    summary: 'Request site-scoped erasure',
    status: 202,
  },
  {
    method: 'delete',
    path: account + '/session',
    summary: 'Revoke the current embed capability',
    status: 204,
  },
  {
    method: 'get',
    path: site + '/comments/{id}/source',
    summary: 'Read original Markdown and its edit version as the author',
  },
  {
    method: 'get',
    path: '/v1/avatars/{key}',
    summary: 'Read a current public avatar',
    binaryOut: true,
    public: true,
  },
  {
    method: 'get',
    path: admin + '/sites',
    summary: 'List sites, active origins and configured policies',
  },
  {
    method: 'post',
    path: admin + '/sites',
    summary: 'Create a site',
    status: 201,
    body: z.strictObject({ key: z.string(), name: z.string(), origins }),
  },
  {
    method: 'put',
    path: admin + '/sites/{key}/policy',
    summary: 'Replace a site moderation and abuse policy',
    body: sitePolicySchema,
  },
  {
    method: 'put',
    path: admin + '/sites/{key}/origins',
    summary: 'Replace the set of allowed embedding origins',
    body: z.strictObject({ origins }),
  },
  {
    method: 'get',
    path: admin + '/comments',
    summary: 'Search comments by site, text, author, page and status',
    query: z.object({
      site: z.string(),
      q: z.string().optional(),
      status: z.string().optional(),
      before: z.string().optional(),
    }),
  },
  {
    method: 'patch',
    path: admin + '/comments/{id}',
    summary: 'Moderate a comment using its observed version',
    body: z.strictObject({
      status: z.enum(['published', 'pending', 'spam', 'rejected']),
      version: z.number().int().positive(),
    }),
  },
  {
    method: 'put',
    path: admin + '/actors/{id}/status',
    summary: 'Block or unblock a site identity',
    body: z.strictObject({ status: z.enum(['active', 'blocked']) }),
  },
  {
    method: 'get',
    path: admin + '/accounts',
    summary: 'Find a provisioned account by exact email',
    query: z.object({ email: z.string() }),
  },
  {
    method: 'put',
    path: admin + '/accounts/{id}/ban',
    summary: 'Change the account-wide posting restriction',
    body: z.strictObject({ blocked: z.boolean() }),
  },
  { method: 'get', path: admin + '/blocks', summary: 'List active network cooldowns' },
  {
    method: 'delete',
    path: admin + '/blocks/{scope}',
    summary: 'Release a network cooldown',
    status: 204,
  },
  { method: 'get', path: admin + '/erasure', summary: 'List open erasure requests' },
  {
    method: 'post',
    path: admin + '/erasure/{id}/complete',
    summary: 'Complete or resume a verified erasure request',
  },
  {
    method: 'get',
    path: admin + '/backups',
    summary: 'List encrypted archives',
    query: z.object({ cursor: z.string().optional() }),
  },
  {
    method: 'post',
    path: admin + '/backups',
    summary: 'Create an encrypted installation archive in maintenance mode',
    status: 201,
  },
  {
    method: 'get',
    path: admin + '/backups/{id}',
    summary: 'Download an encrypted installation archive',
    binaryOut: true,
  },
  {
    method: 'post',
    path: admin + '/restore',
    summary: 'Import an archive into an isolated maintenance installation',
    binaryIn: true,
  },
];

export function registerManagementContracts(app: OpenAPIHono<AppEnvironment>) {
  const registry = app.openAPIRegistry;
  registry.registerComponent('securitySchemes', 'session', {
    type: 'apiKey',
    in: 'cookie',
    name: 'better-auth.session_token',
    description: 'First-party Better Auth session. HTTPS uses the secure cookie prefix.',
  });
  registry.registerComponent('securitySchemes', 'embed', {
    type: 'apiKey',
    in: 'header',
    name: 'Blua-Guest-Token',
  });
  for (const op of operations) {
    const isAdmin = op.path.startsWith(admin);
    const binary = { type: 'string' as const, format: 'binary' };
    const params: Record<string, z.ZodString> = {};
    for (const match of op.path.matchAll(/{(\w+)}/g)) {
      if (match[1]) params[match[1]] = z.string();
    }
    const input = op.binaryIn
      ? {
          content: {
            [op.path.endsWith('/avatar') ? 'image/png' : 'application/octet-stream']: {
              schema: binary,
            },
          },
        }
      : op.body
        ? { content: { 'application/json': { schema: op.body } } }
        : undefined;
    registry.registerPath({
      method: op.method,
      path: op.path,
      summary: op.summary,
      tags: [isAdmin ? 'Administration' : 'Accounts'],
      security: op.public
        ? []
        : !isAdmin && op.path.startsWith('/v1/sites/')
          ? [{ embed: [] }, { session: [] }]
          : [{ session: [] }],
      request: {
        params: z.object(params),
        ...(op.query ? { query: op.query } : {}),
        ...(input ? { body: { ...input, required: true } } : {}),
      },
      responses: {
        [op.status ?? 200]: {
          description: op.summary,
          ...(op.binaryOut
            ? {
                content: {
                  ...(op.path.endsWith('/image') ? { 'image/webp': { schema: binary } } : {}),
                  [op.path.includes('avatars') ||
                  op.path.endsWith('/avatar') ||
                  op.path.endsWith('/image')
                    ? 'image/png'
                    : 'application/octet-stream']: { schema: binary },
                },
              }
            : op.output
              ? { content: { 'application/json': { schema: op.output } } }
              : {}),
        },
        ...(op.binaryIn || op.body
          ? { 413: { description: 'Request exceeds the byte limit' } }
          : {}),
        ...(op.binaryIn && op.path.endsWith('/avatar')
          ? {
              400: { description: 'Invalid PNG structure, dimensions or raster' },
              415: { description: 'Use image/png for the avatar body' },
            }
          : {}),
        ...(op.path === account + '/replies' ||
        op.path === account + '/replies/{id}/read' ||
        op.path === account + '/comment-state'
          ? { 401: { description: 'An active first-party session or site credential is required' } }
          : {}),
        ...(op.path === account + '/replies/{id}/read'
          ? { 404: { description: 'The reply is absent from this inbox' } }
          : {}),
        ...(op.public ? {} : { 403: { description: 'Authorization or origin check failed' } }),
      },
    });
  }
}
