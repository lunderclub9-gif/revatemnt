import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getDb, logAudit } from '../db';
import { getActiveCompanyId, requireAuth } from '../auth';

export const companiesRouter = Router();
companiesRouter.use(requireAuth);

function mapCompany(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    name: String(r.name || ''),
    taxRegime: String(r.tax_regime || 'REEL_TVA'),
    rcNumber: String(r.rc_number || ''),
    nif: String(r.nif || ''),
    nis: String(r.nis || ''),
    aiNumber: String(r.ai_number || ''),
    currency: String(r.currency || 'DZD'),
    defaultTvaBps: Number(r.default_tva_bps ?? 1900),
    isActive: Number(r.is_active) === 1,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

// Lists strictly the companies the authenticated user belongs to (or all active for OWNER)
companiesRouter.get('/companies', (req, res) => {
  const db = getDb();
  const user = req.auth!.user;
  const activeCompanyId = getActiveCompanyId(req);

  const rows =
    user.role === 'OWNER'
      ? (db.prepare('SELECT * FROM companies WHERE is_active = 1 ORDER BY created_at ASC').all() as Array<Record<string, unknown>>)
      : (db
          .prepare(
            `SELECT c.*
             FROM companies c
             JOIN company_memberships m ON m.company_id = c.id
             WHERE m.user_id = ? AND c.is_active = 1
             ORDER BY c.created_at ASC`
          )
          .all(user.id) as Array<Record<string, unknown>>);

  res.json({
    activeCompanyId,
    companies: rows.map(mapCompany),
  });
});

const createCompanySchema = z.object({
  name: z.string().trim().min(2, 'Nom de société requis (minimum 2 caractères).').max(140),
  taxRegime: z.enum(['REEL_TVA', 'IFU', 'EXEMPT']).default('REEL_TVA'),
  rcNumber: z.string().trim().max(64).optional().default(''),
  nif: z.string().trim().max(64).optional().default(''),
  nis: z.string().trim().max(64).optional().default(''),
  aiNumber: z.string().trim().max(64).optional().default(''),
  currency: z.string().trim().min(3).max(8).default('DZD'),
  defaultTvaBps: z.number().int().min(0).max(10000).default(1900),
});

companiesRouter.post('/companies', (req, res) => {
  const user = req.auth!.user;
  if (user.role !== 'OWNER') {
    res.status(403).json({ error: 'Seul le Propriétaire peut créer une nouvelle société.' });
    return;
  }
  const parsed = createCompanySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Données de société invalides.' });
    return;
  }
  const db = getDb();
  const id = `cmp-${crypto.randomUUID().slice(0, 10)}`;
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO companies (id, name, tax_regime, rc_number, nif, nis, ai_number, currency, default_tva_bps, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
  ).run(
    id,
    parsed.data.name,
    parsed.data.taxRegime,
    parsed.data.rcNumber,
    parsed.data.nif,
    parsed.data.nis,
    parsed.data.aiNumber,
    parsed.data.currency,
    parsed.data.defaultTvaBps,
    now,
    now
  );

  db.prepare(
    `INSERT OR IGNORE INTO company_memberships (user_id, company_id, role, created_at)
     VALUES (?, ?, ?, ?)`
  ).run(user.id, id, user.role, now);

  logAudit(
    user.fullName,
    user.role,
    'COMPANY_CREATED',
    'company',
    id,
    `Création de la société « ${parsed.data.name} » (${parsed.data.taxRegime})`,
    {
      companyId: id,
      sessionId: req.auth?.sessionId,
      newValue: { id, name: parsed.data.name, taxRegime: parsed.data.taxRegime },
    }
  );

  const row = db.prepare('SELECT * FROM companies WHERE id = ?').get(id) as Record<string, unknown>;
  res.status(201).json(mapCompany(row));
});

const switchSchema = z.object({
  companyId: z.string().trim().min(1).max(64),
});

companiesRouter.post('/companies/switch', (req, res) => {
  const parsed = switchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Identifiant de société requis.' });
    return;
  }
  const db = getDb();
  const user = req.auth!.user;
  const targetId = parsed.data.companyId;
  const prevCompanyId = getActiveCompanyId(req);

  const company = db
    .prepare('SELECT * FROM companies WHERE id = ? AND is_active = 1')
    .get(targetId) as Record<string, unknown> | undefined;
  if (!company) {
    res.status(404).json({ error: 'Société introuvable ou inactive.' });
    return;
  }

  if (user.role !== 'OWNER') {
    const member = db
      .prepare('SELECT 1 FROM company_memberships WHERE user_id = ? AND company_id = ?')
      .get(user.id, targetId);
    if (!member) {
      res.status(403).json({ error: 'Accès refusé : vous n’êtes pas membre de cette société.' });
      return;
    }
  }

  db.prepare('UPDATE sessions SET company_id = ? WHERE id = ?').run(targetId, req.auth!.sessionId);

  logAudit(
    user.fullName,
    user.role,
    'COMPANY_SWITCHED',
    'session',
    req.auth!.sessionId,
    `Changement de société active : ${prevCompanyId} → ${targetId}`,
    {
      companyId: targetId,
      sessionId: req.auth?.sessionId,
      prevValue: { companyId: prevCompanyId },
      newValue: { companyId: targetId },
    }
  );

  res.json({ activeCompanyId: targetId, company: mapCompany(company) });
});

const addMemberSchema = z.object({
  userId: z.string().trim().min(1),
  role: z.enum(['OWNER', 'ADMIN', 'MANAGER', 'SUPERVISOR', 'ACCOUNTANT', 'EMPLOYEE']).optional(),
});

companiesRouter.post('/companies/:id/members', (req, res) => {
  const actor = req.auth!.user;
  if (actor.role !== 'OWNER') {
    res.status(403).json({ error: 'Seul le Propriétaire peut gérer les appartenances multi-sociétés.' });
    return;
  }
  const parsed = addMemberSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Membre invalide.' });
    return;
  }
  const db = getDb();
  const companyId = String(req.params.id);
  const company = db.prepare('SELECT id FROM companies WHERE id = ?').get(companyId);
  if (!company) {
    res.status(404).json({ error: 'Société introuvable.' });
    return;
  }
  const targetUser = db.prepare('SELECT id, role, full_name FROM users WHERE id = ?').get(parsed.data.userId) as
    | { id: string; role: string; full_name: string }
    | undefined;
  if (!targetUser) {
    res.status(404).json({ error: 'Utilisateur introuvable.' });
    return;
  }
  const assignedRole = parsed.data.role || targetUser.role;
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO company_memberships (user_id, company_id, role, created_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, company_id) DO UPDATE SET role = excluded.role`
  ).run(targetUser.id, companyId, assignedRole, now);

  logAudit(
    actor.fullName,
    actor.role,
    'COMPANY_MEMBER_ASSIGNED',
    'company_membership',
    `${companyId}:${targetUser.id}`,
    `Affectation de ${targetUser.full_name} à la société ${companyId} (${assignedRole})`,
    { companyId, sessionId: req.auth?.sessionId, newValue: { userId: targetUser.id, role: assignedRole } }
  );

  res.status(201).json({ companyId, userId: targetUser.id, role: assignedRole });
});
