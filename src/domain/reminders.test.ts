import test from 'node:test';
import assert from 'node:assert/strict';
import { daysUntil, evaluateDeadline, evaluateReminderRules, type MonitoringSnapshot, type ReminderRuleConfig } from './reminders';

test('daysUntil calculates exact calendar day deltas', () => {
  assert.equal(daysUntil('2026-12-30', '2026-12-22'), 8);
  assert.equal(daysUntil('2026-12-22', '2026-12-22'), 0);
  assert.equal(daysUntil('2026-12-20', '2026-12-22'), -2);
  assert.equal(daysUntil('invalid', '2026-12-22'), null);
});

test('evaluateDeadline detects overdue, upcoming, and ok states', () => {
  assert.deepEqual(evaluateDeadline('2026-12-20', '2026-12-22', 14), { state: 'OVERDUE', daysRemaining: -2 });
  assert.deepEqual(evaluateDeadline('2026-12-28', '2026-12-22', 14), { state: 'UPCOMING', daysRemaining: 6 });
  assert.deepEqual(evaluateDeadline('2027-02-01', '2026-12-22', 14), { state: 'OK', daysRemaining: 41 });
  assert.deepEqual(evaluateDeadline(null, '2026-12-22', 14), { state: 'OK', daysRemaining: null });
});

test('evaluateReminderRules flags deadlines, stock shortages, and respects disabled rules', () => {
  const snapshot: MonitoringSnapshot = {
    assets: [
      {
        id: 'ast-1',
        code: 'VEH-001',
        name: 'Renault Master',
        nextMaintenanceDate: '2026-12-28',
        technicalInspectionDate: '2026-12-20',
        insuranceExpiry: '2027-06-30',
      },
    ],
    contracts: [
      { id: 'ctr-1', reference: 'CTR-001', title: 'Contrat LogiPort', status: 'ACTIVE', endDate: '2027-01-10', renewalNoticeDays: 30 },
    ],
    employees: [
      { id: 'emp-1', employeeCode: 'EMP-003', fullName: 'Rami Taleb', contractType: 'CDD', contractEndDate: '2027-01-05', status: 'ACTIVE' },
      { id: 'emp-2', employeeCode: 'EMP-001', fullName: 'Youssef Kaci', contractType: 'CDI', contractEndDate: null, status: 'ACTIVE' },
    ],
    documents: [
      { id: 'doc-1', title: 'Attestation assurance', linkedLabel: 'VEH-001', expiresAt: '2026-12-31', isTrashed: false, accessLevel: 'COMPANY' },
      { id: 'doc-2', title: 'Ancien doc', linkedLabel: 'Archive', expiresAt: '2026-12-01', isTrashed: true, accessLevel: 'COMPANY' },
    ],
    stockProducts: [
      { id: 'prd-1', sku: 'ABR-01', name: 'Corindon', availableQty: 20, minQty: 50, unit: 'sac' },
    ],
    invoices: [
      { id: 'inv-1', number: 'FAC-001', customerName: 'MétalEst', dueDate: '2026-12-10', status: 'OVERDUE', remainingMinor: 100000 },
    ],
    tasks: [
      { id: 'tsk-1', title: 'Relancer fournisseur', status: 'DONE', dueDate: '2026-12-01' },
    ],
  };

  const rules: ReminderRuleConfig[] = [
    { ruleKey: 'ASSET_MAINTENANCE', daysAhead: 15, priority: 'HIGH', enabled: true, repeatIntervalHours: 24 },
    { ruleKey: 'ASSET_INSPECTION', daysAhead: 30, priority: 'HIGH', enabled: true, repeatIntervalHours: 24 },
    { ruleKey: 'ASSET_INSURANCE', daysAhead: 30, priority: 'HIGH', enabled: false, repeatIntervalHours: 24 },
    { ruleKey: 'CONTRACT_EXPIRY', daysAhead: 15, priority: 'HIGH', enabled: true, repeatIntervalHours: 168 },
    { ruleKey: 'EMPLOYEE_CONTRACT_EXPIRY', daysAhead: 30, priority: 'HIGH', enabled: true, repeatIntervalHours: 168 },
    { ruleKey: 'DOCUMENT_EXPIRY', daysAhead: 30, priority: 'MEDIUM', enabled: true, repeatIntervalHours: 168 },
    { ruleKey: 'STOCK_LOW', daysAhead: 0, priority: 'HIGH', enabled: true, repeatIntervalHours: 24 },
    { ruleKey: 'INVOICE_DUE', daysAhead: 7, priority: 'URGENT', enabled: true, repeatIntervalHours: 24 },
    { ruleKey: 'TASK_OVERDUE', daysAhead: 0, priority: 'MEDIUM', enabled: true, repeatIntervalHours: 24 },
  ];

  const alerts = evaluateReminderRules(snapshot, rules, '2026-12-22');
  const keys = alerts.map((a) => a.dedupeKey);

  assert.equal(alerts.length, 7);
  assert.ok(keys.some((k) => k.startsWith('AUTO:ASSET_MAINT:ast-1:UPCOMING')));
  assert.ok(keys.some((k) => k.startsWith('AUTO:ASSET_INSP:ast-1:OVERDUE')));
  assert.ok(keys.some((k) => k.startsWith('AUTO:CONTRACT:ctr-1:UPCOMING')));
  assert.ok(keys.some((k) => k.startsWith('AUTO:EMP_CONTRACT:emp-1:UPCOMING')));
  assert.ok(keys.some((k) => k.startsWith('AUTO:DOC_EXPIRY:doc-1:UPCOMING')));
  assert.ok(keys.some((k) => k.startsWith('AUTO:STOCK_LOW:prd-1')));
  assert.ok(keys.some((k) => k.startsWith('AUTO:INV_DUE:inv-1:OVERDUE')));
  // Done task and trashed doc must not emit alerts
  assert.ok(!keys.some((k) => k.includes('tsk-1')));
  assert.ok(!keys.some((k) => k.includes('doc-2')));
  assert.ok(!keys.some((k) => k.startsWith('AUTO:ASSET_INS:')));
});
