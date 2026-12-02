import { controlSchema, createControlDatabase, createDataDatabase, dataSchema } from '@blua/db';
import { sitePolicySchema, type SitePolicy } from '@blua/services';
import { and, eq } from 'drizzle-orm';

import { sha256Hex } from './hash.js';

export type ControlDatabase = ReturnType<typeof createControlDatabase>;
export type DataDatabase = ReturnType<typeof createDataDatabase>;
export type SiteRow = typeof controlSchema.sites.$inferSelect;
export type PageRow = typeof dataSchema.pages.$inferSelect;

export interface SiteContext {
  readonly policy: SitePolicy;
  readonly controlDb: ControlDatabase;
  readonly dataDb: DataDatabase;
  readonly site: SiteRow;
}

// Resolves a site by public key and binds its data shard. Phase B runs a
// single data shard: any shard assignment resolves to DATA_00, and a missing
// assignment falls back to DATA_00 as well.
const requestSites = new WeakMap<
  Request,
  { siteKey: string; value: Promise<SiteContext | null> }
>();
export function resolveSiteContext(
  env: Env,
  siteKey: string,
  request?: Request,
): Promise<SiteContext | null> {
  const cached = request && requestSites.get(request);
  if (cached?.siteKey === siteKey) return cached.value;
  const value = readSite(env, siteKey);
  if (request) requestSites.set(request, { siteKey, value });
  return value;
}
async function readSite(env: Env, siteKey: string): Promise<SiteContext | null> {
  const controlDb = createControlDatabase(env.CONTROL);
  const [site] = await controlDb
    .select()
    .from(controlSchema.sites)
    .where(eq(controlSchema.sites.siteKey, siteKey))
    .limit(1);
  if (!site || !['active', 'probation'].includes(site.status)) {
    return null;
  }
  return {
    controlDb,
    dataDb: createDataDatabase(env.DATA_00),
    policy: sitePolicySchema.parse(JSON.parse(site.policyJson)),
    site,
  };
}

const requestOrigins = new WeakMap<
  ControlDatabase,
  { siteId: string; origin: string; allowed: Promise<boolean> }
>();
export function isActiveOrigin(
  db: ControlDatabase,
  siteId: string,
  origin: string,
): Promise<boolean> {
  const cached = requestOrigins.get(db);
  if (cached?.siteId === siteId && cached.origin === origin) return cached.allowed;
  const allowed = readOrigin(db, siteId, origin);
  requestOrigins.set(db, { siteId, origin, allowed });
  return allowed;
}
async function readOrigin(
  controlDb: ControlDatabase,
  siteId: string,
  origin: string,
): Promise<boolean> {
  const [row] = await controlDb
    .select({ id: controlSchema.siteOrigins.id })
    .from(controlSchema.siteOrigins)
    .where(
      and(
        eq(controlSchema.siteOrigins.siteId, siteId),
        eq(controlSchema.siteOrigins.origin, origin),
        eq(controlSchema.siteOrigins.status, 'active'),
      ),
    )
    .limit(1);
  return row !== undefined;
}

export interface PageSeed {
  readonly title?: string | undefined;
  readonly canonicalUrl?: string | undefined;
}

export async function resolveOrCreatePage(
  dataDb: DataDatabase,
  siteId: string,
  pageKey: string,
  seed: PageSeed = {},
  persist = true,
): Promise<PageRow> {
  const [existing] = await dataDb
    .select()
    .from(dataSchema.pages)
    .where(and(eq(dataSchema.pages.siteId, siteId), eq(dataSchema.pages.pageKey, pageKey)))
    .limit(1);
  if (existing) {
    return existing;
  }

  const now = new Date();
  const row: PageRow = {
    id: await sha256Hex(JSON.stringify([siteId, pageKey])),
    siteId,
    pageKey,
    canonicalUrl: seed.canonicalUrl ?? null,
    title: seed.title ?? null,
    status: 'active',
    contentVersion: 1,
    commentCount: 0,
    rootCount: 0,
    createdAt: now,
    updatedAt: now,
    lastCommentedAt: null,
  };
  if (!persist) return row;
  const inserted = await dataDb
    .insert(dataSchema.pages)
    .values(row)
    .onConflictDoNothing()
    .returning();
  if (inserted[0]) return inserted[0];
  const [winner] = await dataDb
    .select()
    .from(dataSchema.pages)
    .where(and(eq(dataSchema.pages.siteId, siteId), eq(dataSchema.pages.pageKey, pageKey)))
    .limit(1);
  if (!winner) throw new Error('Page allocation failed');
  return winner;
}
