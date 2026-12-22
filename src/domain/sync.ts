import type { OutboxOperation } from '../types/domain';

export type OfflinePolicy = 'QUEUE_ALLOWED' | 'SERVER_REQUIRED';

export type SyncEntityAction =
  | 'TASK_STATUS'
  | 'NOTE_CREATE'
  | 'CALENDAR_EVENT_CREATE'
  | 'TASK_COMMENT'
  | 'APPROVAL_DECISION'
  | 'FINANCE_TRANSACTION'
  | 'STOCK_MOVEMENT';

/**
 * Offline boundary matrix per Spec Section 8.3:
 * Approvals, financial transactions, and stock movements require authoritative server confirmation.
 */
export function getOfflineBoundary(action: SyncEntityAction): OfflinePolicy {
  switch (action) {
    case 'TASK_STATUS':
    case 'NOTE_CREATE':
    case 'CALENDAR_EVENT_CREATE':
    case 'TASK_COMMENT':
      return 'QUEUE_ALLOWED';
    case 'APPROVAL_DECISION':
    case 'FINANCE_TRANSACTION':
    case 'STOCK_MOVEMENT':
      return 'SERVER_REQUIRED';
  }
}

export function generateIdempotencyKey(prefix = 'op'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`;
}

export function enqueueUniqueOperation(
  queue: OutboxOperation[],
  op: OutboxOperation
): OutboxOperation[] {
  if (queue.some((existing) => existing.idempotencyKey === op.idempotencyKey)) {
    return queue;
  }
  return [...queue, op];
}

export type ConflictStrategy = 'SAFE_MERGE' | 'REJECT_AND_REFRESH' | 'STRICT_TRANSACTION';

export function getConflictStrategy(entityType: string): ConflictStrategy {
  if (entityType === 'finance' || entityType === 'stock' || entityType === 'approval') {
    return 'STRICT_TRANSACTION';
  }
  if (entityType === 'task' || entityType === 'calendar_event') {
    return 'SAFE_MERGE';
  }
  return 'REJECT_AND_REFRESH';
}

export function buildNotificationDedupeKey(
  eventType: string,
  entityId: string,
  recipientId: string
): string {
  return `${eventType}:${entityId}:${recipientId}`;
}
