import { controlSchema, createControlDatabase, createDataDatabase, dataSchema } from '@blua/db';
import { and, eq } from 'drizzle-orm';

import { uuidv7 } from './ids.js';

export type ControlDatabase = ReturnType<typeof createControlDatabase>;
export type DataDatabase = ReturnType<typeof createDataDatabase>;
export type SiteRow = typeof controlSchema.sites.$inferSelect;
export type PageRow = typeof dataSchema.pages.$inferSelect;

export interface SiteContext {
  readonly controlDb: ControlDatabase;
  readonly dataDb: DataDatabase;
  readonly site: SiteRow;
}

// Resolves a site by public key and binds its data shard. Phase B runs a
// single data shard: any shard assignment resolves to DATA_00, and a missing
// assignment falls back to DATA_00 as well.
export async function resolveSiteContext(env: Env, siteKey: string): Promise<SiteContext | null> {
  const controlDb = createControlDatabase(env.CONTROL);
  const [site] = await controlDb
    .select()
    .from(controlSchema.sites)
    .where(eq(controlSchema.sites.siteKey, siteKey))
    .limit(1);
  if (!site) {
    return null;
  }
  return { controlDb, dataDb: createDataDatabase(env.DATA_00), site };
}

export async function isActiveOrigin(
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
    id: uuidv7(),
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
  await dataDb.insert(dataSchema.pages).values(row);
  return row;
}
