import { dataSchema } from '@blua/db';
import { eq, sql } from 'drizzle-orm';
import type { DataDatabase } from './site.js';

const { comments, pages } = dataSchema;
// Moderation and erasure can change thread visibility independently of insertion.
export function recountPage(db: DataDatabase, pageId: string) {
  const visible = sql`status in ('published','deleted')`;
  const threadVisible = sql`exists (select 1 from comments root where root.id=coalesce(comments.root_id,comments.id) and root.site_id=comments.site_id and root.page_id=comments.page_id and root.status in ('published','deleted'))`;
  return [
    db
      .update(pages)
      .set({
        commentCount: sql`(select count(*) from comments where page_id=${pageId} and ${visible} and ${threadVisible})`,
        rootCount: sql`(select count(*) from comments where page_id=${pageId} and parent_id is null and ${visible})`,
        contentVersion: sql`${pages.contentVersion}+1`,
        updatedAt: new Date(),
      })
      .where(eq(pages.id, pageId)),
    db
      .update(comments)
      .set({
        replyCount: sql`(select count(*) from comments child where child.page_id=${pageId} and child.status in ('published','deleted') and child.id<>comments.id and (child.parent_id=comments.id or child.root_id=comments.id))`,
      })
      .where(eq(comments.pageId, pageId)),
  ] as const;
}
