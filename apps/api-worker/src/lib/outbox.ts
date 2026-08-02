import { type dataSchema } from '@blua/db';

import { uuidv7 } from './ids.js';

export type OutboxEventRow = typeof dataSchema.outboxEvents.$inferInsert;

// Queue messages only carry the envelope and locator IDs; consumers re-read
// authorized data from the correct shard (spec §12.1).
export function buildOutboxEventRow(
  siteId: string,
  requestId: string,
  eventType: 'comment.created.v1' | 'comment.edited.v1' | 'comment.deleted.v1' | 'comment.voted.v1',
  commentId: string,
  data: Record<string, string | null>,
): OutboxEventRow {
  const now = new Date();
  const id = uuidv7();
  const envelope = {
    id,
    type: eventType,
    version: 1,
    siteId,
    aggregate: { type: 'comment', id: commentId },
    occurredAt: now.toISOString(),
    trace: { requestId, correlationId: requestId },
    data,
  };
  return {
    id,
    siteId,
    aggregateType: 'comment',
    aggregateId: commentId,
    eventType,
    eventVersion: 1,
    payloadJson: JSON.stringify(envelope),
    status: 'pending',
    attemptCount: 0,
    availableAt: now,
    createdAt: now,
    dispatchedAt: null,
  };
}
