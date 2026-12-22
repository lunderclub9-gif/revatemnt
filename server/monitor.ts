import { createDatabaseBackup, createNotification, getDb, logAudit } from './db';
import { evaluateReminderRules, type MonitoringSnapshot, type ReminderRuleConfig } from '../src/domain/reminders';
import type { PriorityLevel } from '../src/types/domain';

let monitorTimer: NodeJS.Timeout | null = null;
let lastAutoBackupCheckAt = 0;

export function runMonitoringChecks(): { checkedAt: string; alertsEvaluated: number; inserted: number } {
  const db = getDb();
  const now = new Date().toISOString();
  const todayIso = now.slice(0, 10);

  const ruleRows = db.prepare('SELECT * FROM notification_rules').all();
  const rules: ReminderRuleConfig[] = ruleRows.map((r) => ({
    ruleKey: String(r.rule_key) as ReminderRuleConfig['ruleKey'],
    daysAhead: Number(r.days_ahead),
    priority: String(r.priority) as PriorityLevel,
    enabled: Number(r.enabled) === 1,
    repeatIntervalHours: Number(r.repeat_interval_hours),
  }));

  const snapshot: MonitoringSnapshot = {
    assets: db.prepare('SELECT id, code, name, next_maintenance_date, technical_inspection_date, insurance_expiry FROM assets').all().map((a) => ({
      id: String(a.id),
      code: String(a.code),
      name: String(a.name),
      nextMaintenanceDate: a.next_maintenance_date ? String(a.next_maintenance_date) : null,
      technicalInspectionDate: a.technical_inspection_date ? String(a.technical_inspection_date) : null,
      insuranceExpiry: a.insurance_expiry ? String(a.insurance_expiry) : null,
    })),
    contracts: db.prepare('SELECT id, reference, title, status, end_date, renewal_notice_days FROM contracts').all().map((c) => ({
      id: String(c.id),
      reference: String(c.reference),
      title: String(c.title),
      status: String(c.status),
      endDate: String(c.end_date),
      renewalNoticeDays: Number(c.renewal_notice_days),
    })),
    employees: db.prepare('SELECT id, employee_code, full_name, contract_type, contract_end_date, status FROM employees').all().map((e) => ({
      id: String(e.id),
      employeeCode: String(e.employee_code),
      fullName: String(e.full_name),
      contractType: String(e.contract_type),
      contractEndDate: e.contract_end_date ? String(e.contract_end_date) : null,
      status: String(e.status),
    })),
    documents: db.prepare('SELECT id, title, linked_label, expires_at, is_trashed, access_level FROM documents').all().map((d) => ({
      id: String(d.id),
      title: String(d.title),
      linkedLabel: d.linked_label ? String(d.linked_label) : null,
      expiresAt: d.expires_at ? String(d.expires_at) : null,
      isTrashed: Number(d.is_trashed) === 1,
      accessLevel: String(d.access_level),
    })),
    stockProducts: db.prepare('SELECT id, sku, name, available_qty, min_qty, unit FROM stock_products').all().map((p) => ({
      id: String(p.id),
      sku: String(p.sku),
      name: String(p.name),
      availableQty: Number(p.available_qty),
      minQty: Number(p.min_qty),
      unit: String(p.unit),
    })),
    invoices: db
      .prepare(
        `SELECT i.id, i.number, i.due_date, i.status, i.total_ttc_minor, i.paid_minor, c.name AS customer_name
         FROM invoices i JOIN partners c ON c.id = i.customer_id
         WHERE i.type = 'INVOICE'`
      )
      .all()
      .map((i) => ({
        id: String(i.id),
        number: String(i.number),
        customerName: String(i.customer_name),
        dueDate: String(i.due_date),
        status: String(i.status),
        remainingMinor: Math.max(0, Number(i.total_ttc_minor) - Number(i.paid_minor)),
      })),
    tasks: db.prepare('SELECT id, title, status, due_date FROM tasks').all().map((t) => ({
      id: String(t.id),
      title: String(t.title),
      status: String(t.status),
      dueDate: String(t.due_date),
    })),
  };

  // Update overdue contracts status automatically (deterministic lifecycle)
  db.prepare(
    "UPDATE contracts SET status = 'EXPIRED', updated_at = ? WHERE status = 'ACTIVE' AND end_date < ?"
  ).run(now, todayIso);

  const beforeCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM notifications').get() as { cnt: number }).cnt);
  const alerts = evaluateReminderRules(snapshot, rules, todayIso);

  for (const alert of alerts) {
    createNotification({
      dedupeKey: alert.dedupeKey,
      recipientRole: alert.recipientRole,
      title: alert.title,
      summary: alert.summary,
      priority: alert.priority,
      sensitive: alert.sensitive,
      linkedModule: alert.linkedModule,
      linkedId: alert.linkedId,
    });
  }

  db.prepare('UPDATE notification_rules SET last_run_at = ? WHERE enabled = 1').run(now);
  const afterCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM notifications').get() as { cnt: number }).cnt);

  return {
    checkedAt: now,
    alertsEvaluated: alerts.length,
    inserted: Math.max(0, afterCount - beforeCount),
  };
}

async function maybeRunAutoBackup(): Promise<void> {
  try {
    const db = getDb();
    const settings = db
      .prepare('SELECT auto_backup_enabled, auto_backup_interval_hours FROM company_settings WHERE id = ?')
      .get('default') as { auto_backup_enabled?: number; auto_backup_interval_hours?: number } | undefined;
    if (!settings || Number(settings.auto_backup_enabled) !== 1) return;

    const intervalMs = Math.max(1, Number(settings.auto_backup_interval_hours || 24)) * 3_600_000;
    const last = db.prepare('SELECT created_at FROM backup_records ORDER BY created_at DESC LIMIT 1').get() as
      | { created_at: string }
      | undefined;
    const lastMs = last ? Date.parse(last.created_at) : 0;
    const nowMs = Date.now();
    if (nowMs - lastMs >= intervalMs && nowMs - lastAutoBackupCheckAt >= 3_600_000) {
      lastAutoBackupCheckAt = nowMs;
      const entry = await createDatabaseBackup('auto');
      logAudit('Système', 'SYSTEM', 'AUTO_BACKUP_CREATED', 'backup', entry.fileName, `Sauvegarde automatique vérifiée (${entry.sizeBytes} octets).`);
    }
  } catch (err) {
    console.error('Échec sauvegarde automatique :', err);
  }
}

export function startMonitoringScheduler(): void {
  if (monitorTimer) return;
  // Immediate first evaluation on server boot
  try {
    runMonitoringChecks();
  } catch (err) {
    console.error('Erreur initiale moteur de rappels :', err);
  }
  monitorTimer = setInterval(() => {
    try {
      runMonitoringChecks();
      void maybeRunAutoBackup();
    } catch (err) {
      console.error('Erreur cycle moteur de rappels :', err);
    }
  }, 15 * 60_000);
  if (typeof monitorTimer.unref === 'function') {
    monitorTimer.unref();
  }
}
