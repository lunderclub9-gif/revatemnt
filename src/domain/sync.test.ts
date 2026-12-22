import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getOfflineBoundary,
  enqueueUniqueOperation,
  getConflictStrategy,
  buildNotificationDedupeKey,
} from './sync';

test('offline boundaries require server confirmation for approvals, finance, and stock', () => {
  assert.equal(getOfflineBoundary('TASK_STATUS'), 'QUEUE_ALLOWED');
  assert.equal(getOfflineBoundary('NOTE_CREATE'), 'QUEUE_ALLOWED');
  assert.equal(getOfflineBoundary('CALENDAR_EVENT_CREATE'), 'QUEUE_ALLOWED');
  assert.equal(getOfflineBoundary('APPROVAL_DECISION'), 'SERVER_REQUIRED');
  assert.equal(getOfflineBoundary('FINANCE_TRANSACTION'), 'SERVER_REQUIRED');
  assert.equal(getOfflineBoundary('STOCK_MOVEMENT'), 'SERVER_REQUIRED');
});

test('enqueueUniqueOperation prevents duplicate retry keys', () => {
  const op = {
    idempotencyKey: 'op_1',
    entityType: 'NOTE_CREATE' as const,
    method: 'POST' as const,
    endpoint: '/api/notes',
    payload: { title: 'Test' },
    label: 'Nouvelle note',
    state: 'PENDING' as const,
    attempts: 0,
    errorMessage: null,
    createdAt: '2026-12-22T00:00:00.000Z',
  };
  const q1 = enqueueUniqueOperation([], op);
  const q2 = enqueueUniqueOperation(q1, op);
  assert.equal(q2.length, 1);
});

test('conflict strategy and notification deduplication keys match spec', () => {
  assert.equal(getConflictStrategy('finance'), 'STRICT_TRANSACTION');
  assert.equal(getConflictStrategy('stock'), 'STRICT_TRANSACTION');
  assert.equal(getConflictStrategy('approval'), 'STRICT_TRANSACTION');
  assert.equal(getConflictStrategy('task'), 'SAFE_MERGE');
  assert.equal(
    buildNotificationDedupeKey('TASK_ASSIGNED', 't-42', 'u-7'),
    'TASK_ASSIGNED:t-42:u-7'
  );
});
