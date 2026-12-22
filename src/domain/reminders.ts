import type { ModuleResource, PriorityLevel } from '../types/domain';

export type DeadlineState = 'OVERDUE' | 'UPCOMING' | 'OK';

export interface ReminderRuleConfig {
  ruleKey:
    | 'ASSET_MAINTENANCE'
    | 'ASSET_INSPECTION'
    | 'ASSET_INSURANCE'
    | 'CONTRACT_EXPIRY'
    | 'EMPLOYEE_CONTRACT_EXPIRY'
    | 'DOCUMENT_EXPIRY'
    | 'STOCK_LOW'
    | 'INVOICE_DUE'
    | 'TASK_OVERDUE';
  daysAhead: number;
  priority: PriorityLevel;
  enabled: boolean;
  repeatIntervalHours: number;
}

export interface GeneratedAlert {
  dedupeKey: string;
  recipientRole: string;
  title: string;
  summary: string;
  priority: PriorityLevel;
  sensitive: boolean;
  linkedModule: ModuleResource;
  linkedId: string;
}

export interface MonitoringSnapshot {
  assets: Array<{
    id: string;
    code: string;
    name: string;
    nextMaintenanceDate: string | null;
    technicalInspectionDate: string | null;
    insuranceExpiry: string | null;
  }>;
  contracts: Array<{
    id: string;
    reference: string;
    title: string;
    status: string;
    endDate: string;
    renewalNoticeDays: number;
  }>;
  employees: Array<{
    id: string;
    employeeCode: string;
    fullName: string;
    contractType: string;
    contractEndDate: string | null;
    status: string;
  }>;
  documents: Array<{
    id: string;
    title: string;
    linkedLabel: string | null;
    expiresAt: string | null;
    isTrashed: boolean;
    accessLevel: string;
  }>;
  stockProducts: Array<{
    id: string;
    sku: string;
    name: string;
    availableQty: number;
    minQty: number;
    unit: string;
  }>;
  invoices: Array<{
    id: string;
    number: string;
    customerName: string;
    dueDate: string;
    status: string;
    remainingMinor: number;
  }>;
  tasks: Array<{
    id: string;
    title: string;
    status: string;
    dueDate: string;
  }>;
}

/**
 * Pure calendar-day delta between YYYY-MM-DD strings without timezone drift.
 */
export function daysUntil(targetDateIso: string, todayIso: string): number | null {
  const cleanTarget = targetDateIso.slice(0, 10);
  const cleanToday = todayIso.slice(0, 10);
  const t = Date.parse(`${cleanTarget}T00:00:00Z`);
  const b = Date.parse(`${cleanToday}T00:00:00Z`);
  if (Number.isNaN(t) || Number.isNaN(b)) return null;
  return Math.round((t - b) / 86_400_000);
}

export function evaluateDeadline(
  targetDateIso: string | null | undefined,
  todayIso: string,
  daysAhead: number
): { state: DeadlineState; daysRemaining: number | null } {
  if (!targetDateIso) return { state: 'OK', daysRemaining: null };
  const diff = daysUntil(targetDateIso, todayIso);
  if (diff === null) return { state: 'OK', daysRemaining: null };
  if (diff < 0) return { state: 'OVERDUE', daysRemaining: diff };
  if (diff <= Math.max(0, daysAhead)) return { state: 'UPCOMING', daysRemaining: diff };
  return { state: 'OK', daysRemaining: diff };
}

function formatDayBucket(todayIso: string, repeatIntervalHours: number): string {
  const clean = todayIso.slice(0, 10);
  if (repeatIntervalHours >= 168) {
    // Weekly bucket (YYYY-MM-W#)
    const d = new Date(`${clean}T00:00:00Z`);
    const week = Math.ceil(d.getUTCDate() / 7);
    return `${clean.slice(0, 7)}-W${week}`;
  }
  return clean;
}

/**
 * Deterministic, rule-based business monitoring engine (zero AI).
 * Scans real company entities against configurable thresholds and produces
 * deduplicated notifications for both Windows and Android clients.
 */
export function evaluateReminderRules(
  snapshot: MonitoringSnapshot,
  rules: ReminderRuleConfig[],
  todayIso: string
): GeneratedAlert[] {
  const ruleMap = new Map(rules.map((r) => [r.ruleKey, r]));
  const alerts: GeneratedAlert[] = [];

  const maintRule = ruleMap.get('ASSET_MAINTENANCE');
  if (maintRule?.enabled) {
    const bucket = formatDayBucket(todayIso, maintRule.repeatIntervalHours);
    for (const a of snapshot.assets) {
      const check = evaluateDeadline(a.nextMaintenanceDate, todayIso, maintRule.daysAhead);
      if (check.state !== 'OK' && check.daysRemaining !== null) {
        alerts.push({
          dedupeKey: `AUTO:ASSET_MAINT:${a.id}:${check.state}:${bucket}`,
          recipientRole: 'MANAGER',
          title:
            check.state === 'OVERDUE'
              ? `Maintenance dépassée : ${a.code}`
              : `Maintenance proche : ${a.code}`,
          summary:
            check.state === 'OVERDUE'
              ? `${a.name} — retard de ${Math.abs(check.daysRemaining)} jour(s) (échéance ${a.nextMaintenanceDate}).`
              : `${a.name} — prévue dans ${check.daysRemaining} jour(s) (${a.nextMaintenanceDate}).`,
          priority: check.state === 'OVERDUE' ? 'URGENT' : maintRule.priority,
          sensitive: false,
          linkedModule: 'assets',
          linkedId: a.id,
        });
      }
    }
  }

  const inspRule = ruleMap.get('ASSET_INSPECTION');
  if (inspRule?.enabled) {
    const bucket = formatDayBucket(todayIso, inspRule.repeatIntervalHours);
    for (const a of snapshot.assets) {
      const check = evaluateDeadline(a.technicalInspectionDate, todayIso, inspRule.daysAhead);
      if (check.state !== 'OK' && check.daysRemaining !== null) {
        alerts.push({
          dedupeKey: `AUTO:ASSET_INSP:${a.id}:${check.state}:${bucket}`,
          recipientRole: 'MANAGER',
          title:
            check.state === 'OVERDUE'
              ? `Contrôle technique expiré : ${a.code}`
              : `Contrôle technique à planifier : ${a.code}`,
          summary:
            check.state === 'OVERDUE'
              ? `${a.name} — contrôle dépassé depuis ${Math.abs(check.daysRemaining)} jour(s).`
              : `${a.name} — échéance dans ${check.daysRemaining} jour(s) (${a.technicalInspectionDate}).`,
          priority: check.state === 'OVERDUE' ? 'URGENT' : inspRule.priority,
          sensitive: false,
          linkedModule: 'assets',
          linkedId: a.id,
        });
      }
    }
  }

  const insRule = ruleMap.get('ASSET_INSURANCE');
  if (insRule?.enabled) {
    const bucket = formatDayBucket(todayIso, insRule.repeatIntervalHours);
    for (const a of snapshot.assets) {
      const check = evaluateDeadline(a.insuranceExpiry, todayIso, insRule.daysAhead);
      if (check.state !== 'OK' && check.daysRemaining !== null) {
        alerts.push({
          dedupeKey: `AUTO:ASSET_INS:${a.id}:${check.state}:${bucket}`,
          recipientRole: 'MANAGER',
          title:
            check.state === 'OVERDUE'
              ? `Assurance expirée : ${a.code}`
              : `Renouvellement assurance : ${a.code}`,
          summary:
            check.state === 'OVERDUE'
              ? `${a.name} — assurance expirée depuis ${Math.abs(check.daysRemaining)} jour(s).`
              : `${a.name} — expire dans ${check.daysRemaining} jour(s) (${a.insuranceExpiry}).`,
          priority: check.state === 'OVERDUE' ? 'URGENT' : insRule.priority,
          sensitive: true,
          linkedModule: 'assets',
          linkedId: a.id,
        });
      }
    }
  }

  const contractRule = ruleMap.get('CONTRACT_EXPIRY');
  if (contractRule?.enabled) {
    const bucket = formatDayBucket(todayIso, contractRule.repeatIntervalHours);
    for (const c of snapshot.contracts) {
      if (c.status === 'TERMINATED' || c.status === 'RENEWED') continue;
      const windowDays = Math.max(contractRule.daysAhead, c.renewalNoticeDays || 0);
      const check = evaluateDeadline(c.endDate, todayIso, windowDays);
      if (check.state !== 'OK' && check.daysRemaining !== null) {
        alerts.push({
          dedupeKey: `AUTO:CONTRACT:${c.id}:${check.state}:${bucket}`,
          recipientRole: 'MANAGER',
          title:
            check.state === 'OVERDUE'
              ? `Contrat expiré : ${c.reference}`
              : `Contrat à échéance : ${c.reference}`,
          summary:
            check.state === 'OVERDUE'
              ? `${c.title} — expiré depuis ${Math.abs(check.daysRemaining)} jour(s).`
              : `${c.title} — expire dans ${check.daysRemaining} jour(s) (${c.endDate}).`,
          priority: check.state === 'OVERDUE' ? 'URGENT' : contractRule.priority,
          sensitive: true,
          linkedModule: 'contracts',
          linkedId: c.id,
        });
      }
    }
  }

  const empRule = ruleMap.get('EMPLOYEE_CONTRACT_EXPIRY');
  if (empRule?.enabled) {
    const bucket = formatDayBucket(todayIso, empRule.repeatIntervalHours);
    for (const e of snapshot.employees) {
      if (e.status === 'INACTIVE' || e.contractType === 'CDI' || !e.contractEndDate) continue;
      const check = evaluateDeadline(e.contractEndDate, todayIso, empRule.daysAhead);
      if (check.state !== 'OK' && check.daysRemaining !== null) {
        alerts.push({
          dedupeKey: `AUTO:EMP_CONTRACT:${e.id}:${check.state}:${bucket}`,
          recipientRole: 'ADMIN',
          title:
            check.state === 'OVERDUE'
              ? `Contrat ${e.contractType} échu : ${e.fullName}`
              : `Fin de contrat ${e.contractType} proche : ${e.fullName}`,
          summary: `${e.employeeCode} — échéance le ${e.contractEndDate} (${check.daysRemaining} j).`,
          priority: check.state === 'OVERDUE' ? 'URGENT' : empRule.priority,
          sensitive: true,
          linkedModule: 'hr',
          linkedId: e.id,
        });
      }
    }
  }

  const docRule = ruleMap.get('DOCUMENT_EXPIRY');
  if (docRule?.enabled) {
    const bucket = formatDayBucket(todayIso, docRule.repeatIntervalHours);
    for (const d of snapshot.documents) {
      if (d.isTrashed || !d.expiresAt) continue;
      const check = evaluateDeadline(d.expiresAt, todayIso, docRule.daysAhead);
      if (check.state !== 'OK' && check.daysRemaining !== null) {
        alerts.push({
          dedupeKey: `AUTO:DOC_EXPIRY:${d.id}:${check.state}:${bucket}`,
          recipientRole: d.accessLevel === 'RESTRICTED_HR' ? 'ADMIN' : 'MANAGER',
          title:
            check.state === 'OVERDUE'
              ? `Document expiré : ${d.title}`
              : `Document à renouveler : ${d.title}`,
          summary: `${d.linkedLabel || 'Archive'} — expiration le ${d.expiresAt} (${check.daysRemaining} j).`,
          priority: check.state === 'OVERDUE' ? 'HIGH' : docRule.priority,
          sensitive: d.accessLevel !== 'COMPANY',
          linkedModule: 'documents',
          linkedId: d.id,
        });
      }
    }
  }

  const stockRule = ruleMap.get('STOCK_LOW');
  if (stockRule?.enabled) {
    const bucket = formatDayBucket(todayIso, stockRule.repeatIntervalHours);
    for (const p of snapshot.stockProducts) {
      if (p.availableQty <= p.minQty) {
        alerts.push({
          dedupeKey: `AUTO:STOCK_LOW:${p.id}:${bucket}`,
          recipientRole: 'ALL',
          title: `Stock bas : ${p.name}`,
          summary: `${p.sku} — ${p.availableQty} ${p.unit} disponibles (seuil : ${p.minQty} ${p.unit}).`,
          priority: p.availableQty <= p.minQty * 0.5 ? 'URGENT' : stockRule.priority,
          sensitive: false,
          linkedModule: 'stock',
          linkedId: p.id,
        });
      }
    }
  }

  const invRule = ruleMap.get('INVOICE_DUE');
  if (invRule?.enabled) {
    const bucket = formatDayBucket(todayIso, invRule.repeatIntervalHours);
    for (const inv of snapshot.invoices) {
      if (inv.status === 'CANCELLED' || inv.status === 'PAID' || inv.remainingMinor <= 0) continue;
      const check = evaluateDeadline(inv.dueDate, todayIso, invRule.daysAhead);
      if (check.state !== 'OK' && check.daysRemaining !== null) {
        alerts.push({
          dedupeKey: `AUTO:INV_DUE:${inv.id}:${check.state}:${bucket}`,
          recipientRole: 'ACCOUNTANT',
          title:
            check.state === 'OVERDUE'
              ? `Facture échue : ${inv.number}`
              : `Échéance facture proche : ${inv.number}`,
          summary:
            check.state === 'OVERDUE'
              ? `${inv.customerName} — retard de ${Math.abs(check.daysRemaining)} jour(s).`
              : `${inv.customerName} — due le ${inv.dueDate} (${check.daysRemaining} j).`,
          priority: check.state === 'OVERDUE' ? 'URGENT' : invRule.priority,
          sensitive: true,
          linkedModule: 'finance',
          linkedId: inv.id,
        });
      }
    }
  }

  const taskRule = ruleMap.get('TASK_OVERDUE');
  if (taskRule?.enabled) {
    const bucket = formatDayBucket(todayIso, taskRule.repeatIntervalHours);
    for (const t of snapshot.tasks) {
      if (t.status === 'DONE') continue;
      const check = evaluateDeadline(t.dueDate, todayIso, taskRule.daysAhead);
      if (check.state !== 'OK' && check.daysRemaining !== null) {
        alerts.push({
          dedupeKey: `AUTO:TASK_DUE:${t.id}:${check.state}:${bucket}`,
          recipientRole: 'ALL',
          title:
            check.state === 'OVERDUE'
              ? `Tâche en retard : ${t.title}`
              : `Tâche bientôt due : ${t.title}`,
          summary: `Échéance le ${t.dueDate} (${check.daysRemaining} j).`,
          priority: check.state === 'OVERDUE' ? 'HIGH' : taskRule.priority,
          sensitive: false,
          linkedModule: 'planning',
          linkedId: t.id,
        });
      }
    }
  }

  return alerts;
}
