import React, { useEffect, useState } from 'react';
import {
  Plus,
  ShieldCheck,
  DatabaseBackup,
  CheckCircle2,
  XCircle,
  Smartphone,
  FileText,
  Power,
  Trash2,
  Download,
  RotateCcw,
  Building2,
  Save,
  KeyRound,
  Activity as ActivityIcon,
  RefreshCw,
} from 'lucide-react';
import { apiRequest, downloadAuthorizedFile } from '../../api/client';
import { ROLE_LABELS, APPROVAL_STATUS_LABELS } from '../../i18n/strings';
import { hasPermission } from '../../domain/rbac';
import type {
  Activity,
  ApprovalItem,
  AuditEvent,
  BackupEntry,
  DeviceSession,
  LanguageCode,
  RoleKey,
  UserProfile,
} from '../../types/domain';
import {
  Button,
  ConfirmDeleteModal,
  CurrencyText,
  Field,
  LoadingRows,
  Modal,
  Panel,
  SectionHeader,
  StatusText,
  inputCls,
} from '../ui/Primitives';

interface AdminOverview {
  company: {
    companyName: string;
    legalForm: string;
    taxId: string;
    address: string;
    phone: string;
    email: string;
    currency: string;
    defaultTvaBps: number;
    autoBackupEnabled?: boolean;
    autoBackupIntervalHours?: number;
  };
  users: UserProfile[];
  auditEvents: AuditEvent[];
  backups: BackupEntry[];
}

interface AdminDiagnostics {
  service: string;
  environment: string;
  nodeVersion: string;
  platform: string;
  uptimeSeconds: number;
  memoryRssMb: number;
  databaseMode: string;
  dbSizeBytes: number;
  uploadCount: number;
  uploadSizeBytes: number;
  backupCount: number;
  latestBackup: { fileName: string; sizeBytes: number; createdAt: string } | null;
  autoBackupEnabled: boolean;
  autoBackupIntervalHours: number;
  activeSessionsCount: number;
  trustProxyMode: string;
  supabaseEnvConfigured: boolean;
  timestamp: string;
}

type AdminTab = 'company' | 'approvals' | 'activities' | 'users' | 'devices' | 'backups' | 'audit' | 'docs' | 'diagnostics';

export function AdminModule({
  role,
  lang,
  initialTab,
}: {
  role: RoleKey;
  lang: LanguageCode;
  initialTab?: AdminTab;
}) {
  const [tab, setTab] = useState<AdminTab>(initialTab || 'activities');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [diagnostics, setDiagnostics] = useState<AdminDiagnostics | null>(null);
  const [diagLoading, setDiagLoading] = useState(false);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [approvals, setApprovals] = useState<ApprovalItem[]>([]);
  const [sessions, setSessions] = useState<DeviceSession[]>([]);
  const [docsList, setDocsList] = useState<Array<{ id: string; title: string }>>([]);
  const [activeDoc, setActiveDoc] = useState<{ title: string; content: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Activity form
  const [actOpen, setActOpen] = useState(false);
  const [actName, setActName] = useState('');
  const [actDesc, setActDesc] = useState('');
  const [actColor, setActColor] = useState('#8F1D35');

  // User form
  const [userOpen, setUserOpen] = useState(false);
  const [uName, setUName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uRole, setURole] = useState<'MANAGER' | 'SUPERVISOR' | 'ACCOUNTANT' | 'EMPLOYEE' | 'ADMIN'>('EMPLOYEE');
  const [uTitle, setUTitle] = useState('');
  const [uPassword, setUPassword] = useState('');
  const [resetTarget, setResetTarget] = useState<UserProfile | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetting, setResetting] = useState(false);

  // Reject reason modal
  const [rejectTarget, setRejectTarget] = useState<ApprovalItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Delete activity modal
  const [deleteActTarget, setDeleteActTarget] = useState<Activity | null>(null);
  const [deleteActError, setDeleteActError] = useState('');
  const [deletingAct, setDeletingAct] = useState(false);

  // Company settings form & restore backup modal
  const [companyForm, setCompanyForm] = useState({
    companyName: '',
    legalForm: '',
    taxId: '',
    address: '',
    phone: '',
    email: '',
    defaultTvaPct: '19',
    autoBackupEnabled: true,
    autoBackupIntervalHours: '24',
  });
  const [savingCompany, setSavingCompany] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<BackupEntry | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [deleteUserTarget, setDeleteUserTarget] = useState<UserProfile | null>(null);
  const [deleteBackupTarget, setDeleteBackupTarget] = useState<BackupEntry | null>(null);
  const [deleteAdminError, setDeleteAdminError] = useState('');
  const [deletingAdmin, setDeletingAdmin] = useState(false);

  const canManage = hasPermission(role, 'admin', 'manage');
  const canViewAdmin = hasPermission(role, 'admin', 'view');

  async function load() {
    setLoading(true);
    try {
      const [acts, apprs, sess] = await Promise.all([
        apiRequest<Activity[]>('/api/activities'),
        hasPermission(role, 'approvals', 'view') ? apiRequest<ApprovalItem[]>('/api/approvals') : Promise.resolve([]),
        apiRequest<DeviceSession[]>('/api/auth/sessions'),
      ]);
      setActivities(acts);
      setApprovals(apprs);
      setSessions(sess);
      if (canViewAdmin) {
        const [ov, dl] = await Promise.all([
          apiRequest<AdminOverview>('/api/admin/overview'),
          apiRequest<Array<{ id: string; title: string }>>('/api/admin/docs'),
        ]);
        setOverview(ov);
        setDocsList(dl);
        setCompanyForm({
          companyName: ov.company.companyName,
          legalForm: ov.company.legalForm,
          taxId: ov.company.taxId,
          address: ov.company.address,
          phone: ov.company.phone,
          email: ov.company.email,
          defaultTvaPct: String((ov.company.defaultTvaBps || 1900) / 100),
          autoBackupEnabled: ov.company.autoBackupEnabled !== false,
          autoBackupIntervalHours: String(ov.company.autoBackupIntervalHours || 24),
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement administration.');
    } finally {
      setLoading(false);
    }
  }

  async function loadDiagnostics() {
    if (!canViewAdmin) return;
    setDiagLoading(true);
    try {
      const diag = await apiRequest<AdminDiagnostics>('/api/admin/diagnostics');
      setDiagnostics(diag);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement diagnostics.');
    } finally {
      setDiagLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (tab === 'diagnostics' && canViewAdmin && !diagnostics && !diagLoading) {
      void loadDiagnostics();
    }
  }, [tab, canViewAdmin]);

  async function handleCreateActivity(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      await apiRequest('/api/activities', {
        method: 'POST',
        body: JSON.stringify({ displayName: actName, description: actDesc, colorHex: actColor }),
      });
      setActOpen(false);
      setActName('');
      setActDesc('');
      setMessage('Nouvelle activité ajoutée et disponible immédiatement dans les projets.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur création activité.');
    }
  }

  async function handleToggleActivity(act: Activity) {
    await apiRequest(`/api/activities/${act.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: !act.isActive }),
    });
    setMessage(
      act.isActive
        ? `Activité « ${act.displayName} » désactivée (les projets historiques restent intacts).`
        : `Activité « ${act.displayName} » réactivée.`
    );
    await load();
  }

  async function handleDeleteActivity() {
    if (!deleteActTarget) return;
    setDeletingAct(true);
    setDeleteActError('');
    try {
      await apiRequest(`/api/activities/${deleteActTarget.id}`, { method: 'DELETE' });
      setDeleteActTarget(null);
      setMessage(`Activité « ${deleteActTarget.displayName} » supprimée.`);
      await load();
    } catch (err) {
      setDeleteActError(err instanceof Error ? err.message : 'Suppression impossible.');
    } finally {
      setDeletingAct(false);
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!resetTarget) return;
    setResetting(true);
    setError(null);
    setMessage(null);
    try {
      await apiRequest(`/api/admin/users/${resetTarget.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ newPassword: resetPassword }),
      });
      setMessage(`Mot de passe de « ${resetTarget.fullName} » réinitialisé et sessions précédentes révoquées.`);
      setResetTarget(null);
      setResetPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur réinitialisation mot de passe.');
    } finally {
      setResetting(false);
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          fullName: uName,
          email: uEmail,
          role: uRole,
          title: uTitle,
          password: uPassword,
        }),
      });
      setUserOpen(false);
      setUName('');
      setUEmail('');
      setUTitle('');
      setUPassword('');
      setMessage('Compte collaborateur créé avec succès.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur création compte.');
    }
  }

  async function handleToggleUser(id: string) {
    setError(null);
    try {
      await apiRequest(`/api/admin/users/${id}/toggle`, { method: 'PATCH' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de modifier le statut de ce compte.');
    }
  }

  async function handleRevokeSession(id: string) {
    setError(null);
    try {
      await apiRequest(`/api/auth/sessions/${id}/revoke`, { method: 'POST' });
      setMessage('Appareil révoqué immédiatement.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de révoquer cette session.');
    }
  }

  async function handleDecide(item: ApprovalItem, decision: 'APPROVED' | 'REJECTED' | 'MORE_INFO', reason?: string) {
    setError(null);
    try {
      await apiRequest(`/api/approvals/${item.id}/decide`, {
        method: 'POST',
        body: JSON.stringify({ decision, reason }),
      });
      setRejectTarget(null);
      setRejectReason('');
      setMessage(`Décision enregistrée pour ${item.reference}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Décision refusée.');
    }
  }

  async function handleBackup() {
    setError(null);
    try {
      const entry = await apiRequest<BackupEntry>('/api/admin/backups', { method: 'POST' });
      setMessage(`Sauvegarde créée : ${entry.fileName} (${(entry.sizeBytes / 1024).toFixed(1)} Ko).`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur sauvegarde.');
    }
  }

  async function handleDeleteUser() {
    if (!deleteUserTarget) return;
    setDeletingAdmin(true);
    setDeleteAdminError('');
    try {
      await apiRequest(`/api/admin/users/${deleteUserTarget.id}`, { method: 'DELETE' });
      setDeleteUserTarget(null);
      setMessage(`Compte « ${deleteUserTarget.fullName} » supprimé.`);
      await load();
    } catch (err) {
      setDeleteAdminError(err instanceof Error ? err.message : 'Suppression impossible.');
    } finally {
      setDeletingAdmin(false);
    }
  }

  async function handleDeleteBackup() {
    if (!deleteBackupTarget) return;
    setDeletingAdmin(true);
    setDeleteAdminError('');
    try {
      await apiRequest(`/api/admin/backups/${encodeURIComponent(deleteBackupTarget.fileName)}`, { method: 'DELETE' });
      setDeleteBackupTarget(null);
      setMessage(`Sauvegarde « ${deleteBackupTarget.fileName} » supprimée.`);
      await load();
    } catch (err) {
      setDeleteAdminError(err instanceof Error ? err.message : 'Suppression impossible.');
    } finally {
      setDeletingAdmin(false);
    }
  }

  async function handleVerifyBackup(fileName: string) {
    setError(null);
    const res = await apiRequest<{
      valid: boolean;
      tableCount: number;
      projectCount: number;
      uploadedFilesChecked?: number;
      missingOrCorruptFiles?: string[];
    }>(`/api/admin/backups/${encodeURIComponent(fileName)}/verify`, { method: 'POST' });
    const filesInfo =
      typeof res.uploadedFilesChecked === 'number' ? `, ${res.uploadedFilesChecked} document(s) vérifié(s)` : '';
    setMessage(
      res.valid
        ? `Intégrité confirmée (${res.tableCount} tables, ${res.projectCount} chantiers${filesInfo}).`
        : `Alerte : vérification d’intégrité échouée${res.missingOrCorruptFiles?.length ? ` (${res.missingOrCorruptFiles.length} fichier(s) manquant(s) ou altéré(s))` : ''}.`
    );
  }

  async function handleSaveCompany(e: React.FormEvent) {
    e.preventDefault();
    setSavingCompany(true);
    setError(null);
    setMessage(null);
    try {
      await apiRequest('/api/admin/company', {
        method: 'PATCH',
        body: JSON.stringify({
          companyName: companyForm.companyName.trim(),
          legalForm: companyForm.legalForm.trim(),
          taxId: companyForm.taxId.trim(),
          address: companyForm.address.trim(),
          phone: companyForm.phone.trim(),
          email: companyForm.email.trim(),
          defaultTvaBps: Math.round((Number(companyForm.defaultTvaPct) || 0) * 100),
          autoBackupEnabled: companyForm.autoBackupEnabled,
          autoBackupIntervalHours: Math.max(1, Math.min(168, Number(companyForm.autoBackupIntervalHours) || 24)),
        }),
      });
      setMessage('Paramètres de l’entreprise et planification de sauvegarde mis à jour.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur sauvegarde paramètres.');
    } finally {
      setSavingCompany(false);
    }
  }

  async function handleRestoreBackup() {
    if (!restoreTarget) return;
    setRestoring(true);
    setError(null);
    try {
      const res = await apiRequest<{ restoredFrom: string; tableCount: number; restoredFiles?: number; safetyBackup?: string }>(
        `/api/admin/backups/${encodeURIComponent(restoreTarget.fileName)}/restore`,
        { method: 'POST' }
      );
      setRestoreTarget(null);
      setMessage(
        `Base restaurée depuis ${res.restoredFrom} (${res.tableCount} tables, ${res.restoredFiles ?? 0} document(s) restauré(s)). Instantané de sécurité : ${res.safetyBackup || 'créé'}.`
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec de la restauration.');
    } finally {
      setRestoring(false);
    }
  }

  async function handleOpenDoc(id: string) {
    const res = await apiRequest<{ title: string; content: string }>(`/api/admin/docs/${id}`);
    setActiveDoc(res);
  }

  if (loading) return <LoadingRows count={5} />;

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Administration"
        subtitle="Activités de l’entreprise, approbations, comptes, appareils autorisés, sauvegardes et documentation."
      />

      {message && (
        <div role="status" className="rounded-xl border border-[var(--success)]/40 bg-[var(--success-soft)] px-4 py-3 text-xs text-[var(--success)]">
          {message}
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-xl border border-[var(--danger)]/40 bg-[var(--danger-soft)] px-4 py-3 text-xs text-[var(--danger)]">
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-nav)] p-1 w-fit">
        {[
          { k: 'activities', l: 'Activités' },
          { k: 'approvals', l: `Approbations (${approvals.filter((a) => a.status === 'PENDING').length})` },
          { k: 'devices', l: 'Appareils' },
          ...(canViewAdmin
            ? [
                { k: 'company', l: 'Entreprise' },
                { k: 'users', l: 'Utilisateurs' },
                { k: 'backups', l: 'Sauvegardes' },
                { k: 'audit', l: 'Journal d’audit' },
                { k: 'diagnostics', l: 'Diagnostics' },
                { k: 'docs', l: 'Documentation' },
              ]
            : []),
        ].map((t) => (
          <button
            key={t.k}
            type="button"
            onClick={() => setTab(t.k as typeof tab)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
              tab === t.k ? 'bg-[var(--bg-panel-elevated)] text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'
            }`}
          >
            {t.l}
          </button>
        ))}
      </div>

      {/* Company Settings & Auto-backup */}
      {tab === 'company' && overview && (
        <Panel className="p-6 space-y-5">
          <div className="flex items-center gap-2.5">
            <Building2 className="h-5 w-5 text-[var(--accent-text)]" />
            <div>
              <h3 className="font-display text-base font-semibold">Identité de l’entreprise & sauvegardes</h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Coordonnées officielles utilisées sur les factures, rapports et exports Excel, ainsi que la fréquence de sauvegarde automatique.
              </p>
            </div>
          </div>
          <form onSubmit={handleSaveCompany} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Raison sociale">
                <input required disabled={!canManage} className={inputCls} value={companyForm.companyName} onChange={(e) => setCompanyForm({ ...companyForm, companyName: e.target.value })} />
              </Field>
              <Field label="Forme juridique">
                <input disabled={!canManage} className={inputCls} value={companyForm.legalForm} onChange={(e) => setCompanyForm({ ...companyForm, legalForm: e.target.value })} placeholder="Ex: SARL, SPA, EURL" />
              </Field>
              <Field label="NIF / Identifiant fiscal">
                <input disabled={!canManage} className={inputCls} value={companyForm.taxId} onChange={(e) => setCompanyForm({ ...companyForm, taxId: e.target.value })} />
              </Field>
              <Field label="TVA par défaut (%)">
                <input type="number" min="0" max="50" step="0.5" disabled={!canManage} className={inputCls} value={companyForm.defaultTvaPct} onChange={(e) => setCompanyForm({ ...companyForm, defaultTvaPct: e.target.value })} />
              </Field>
              <Field label="Téléphone">
                <input disabled={!canManage} className={inputCls} value={companyForm.phone} onChange={(e) => setCompanyForm({ ...companyForm, phone: e.target.value })} />
              </Field>
              <Field label="E-mail officiel">
                <input type="email" disabled={!canManage} className={inputCls} value={companyForm.email} onChange={(e) => setCompanyForm({ ...companyForm, email: e.target.value })} />
              </Field>
            </div>
            <Field label="Adresse du siège">
              <input disabled={!canManage} className={inputCls} value={companyForm.address} onChange={(e) => setCompanyForm({ ...companyForm, address: e.target.value })} />
            </Field>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)]/60 p-4 flex flex-wrap items-center justify-between gap-4">
              <label className="flex items-center gap-2.5 text-sm text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={companyForm.autoBackupEnabled}
                  onChange={(e) => setCompanyForm({ ...companyForm, autoBackupEnabled: e.target.checked })}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                <span>Activer les sauvegardes automatiques en arrière-plan</span>
              </label>
              <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                <span>Fréquence (heures) :</span>
                <input
                  type="number"
                  min="1"
                  max="168"
                  disabled={!canManage || !companyForm.autoBackupEnabled}
                  value={companyForm.autoBackupIntervalHours}
                  onChange={(e) => setCompanyForm({ ...companyForm, autoBackupIntervalHours: e.target.value })}
                  className="w-20 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-sm text-[var(--text-primary)] font-mono-tabular"
                />
              </div>
            </div>
            {canManage && (
              <div className="flex justify-end">
                <Button variant="primary" type="submit" disabled={savingCompany}>
                  <Save className="h-4 w-4" />
                  <span>{savingCompany ? 'Sauvegarde…' : 'Enregistrer les paramètres'}</span>
                </Button>
              </div>
            )}
          </form>
        </Panel>
      )}

      {/* Dynamic Activities CRUD (Spec 5.2) */}
      {tab === 'activities' && (
        <Panel className="p-6 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="font-display text-base font-semibold">Activités de l’entreprise</h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Ajoutez, désactivez ou renommez des activités sans modification logicielle. Les chantiers historiques conservent toujours leur référence.
              </p>
            </div>
            {hasPermission(role, 'activities', 'create') && (
              <Button variant="primary" size="sm" onClick={() => setActOpen(true)}>
                <Plus className="h-3.5 w-3.5" />
                <span>Nouvelle activité</span>
              </Button>
            )}
          </div>
          <div className="divide-y divide-[var(--border-subtle)]">
            {activities.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center justify-between gap-4 py-3">
                <div className="min-w-0">
                  <p className="font-medium text-sm text-[var(--text-primary)]">
                    {a.displayName} <span className="font-mono-tabular text-xs text-[var(--text-muted)]">· {a.activityKey}</span>
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">{a.description}</p>
                </div>
                <div className="flex items-center gap-3">
                  <StatusText label={a.isActive ? 'Active' : 'Désactivée'} tone={a.isActive ? 'success' : 'neutral'} />
                  {hasPermission(role, 'activities', 'edit') && (
                    <Button size="sm" variant="secondary" onClick={() => handleToggleActivity(a)}>
                      <Power className="h-3.5 w-3.5" />
                      <span>{a.isActive ? 'Désactiver' : 'Réactiver'}</span>
                    </Button>
                  )}
                  {hasPermission(role, 'activities', 'delete') && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                      aria-label={`Supprimer ${a.displayName}`}
                      onClick={() => {
                        setDeleteActError('');
                        setDeleteActTarget(a);
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Supprimer</span>
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Panel>
      )}

      {/* Approvals */}
      {tab === 'approvals' && (
        <div className="space-y-4">
          {approvals.map((a) => (
            <Panel key={a.id} className="p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <p className="text-xs font-mono-tabular text-[var(--text-secondary)]">
                  {a.reference} · Demandé par {a.requestedBy}
                </p>
                <p className="font-medium text-sm text-[var(--text-primary)]">{a.title}</p>
                <p className="text-xs text-[var(--text-secondary)]">{a.context}</p>
                {a.decisionBy && (
                  <p className="text-xs text-[var(--accent-text)]">
                    Décision : {APPROVAL_STATUS_LABELS[lang][a.status]} par {a.decisionBy} {a.decisionReason ? `— « ${a.decisionReason} »` : ''}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <CurrencyText minorUnits={a.amountMinor} className="text-sm font-semibold" />
                {a.status === 'PENDING' && hasPermission(role, 'approvals', 'approve') ? (
                  <>
                    <Button size="sm" variant="primary" onClick={() => handleDecide(a, 'APPROVED')}>
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Approuver</span>
                    </Button>
                    <Button size="sm" variant="danger" onClick={() => setRejectTarget(a)}>
                      <XCircle className="h-3.5 w-3.5" />
                      <span>Rejeter</span>
                    </Button>
                  </>
                ) : (
                  <StatusText
                    label={APPROVAL_STATUS_LABELS[lang][a.status]}
                    tone={a.status === 'APPROVED' ? 'success' : a.status === 'REJECTED' ? 'danger' : 'warning'}
                  />
                )}
              </div>
            </Panel>
          ))}
        </div>
      )}

      {/* Devices & Sessions Revocation */}
      {tab === 'devices' && (
        <Panel className="p-6 space-y-4">
          <h3 className="font-display text-base font-semibold">Appareils et sessions actives</h3>
          <div className="divide-y divide-[var(--border-subtle)]">
            {sessions.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-4 py-3 text-sm">
                <div className="flex items-center gap-3">
                  <Smartphone className="h-4 w-4 text-[var(--accent-text)]" />
                  <div>
                    <p className="font-medium">
                      {s.deviceName} {s.isCurrent ? '(session actuelle)' : ''}
                    </p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {s.userName} · {s.platform} · Actif le {new Date(s.lastActiveAt).toLocaleString('fr-FR')}
                    </p>
                  </div>
                </div>
                {s.revokedAt ? (
                  <StatusText label="Révoqué" tone="danger" />
                ) : (
                  <Button size="sm" variant="danger" onClick={() => handleRevokeSession(s.id)}>
                    Révoquer l’accès
                  </Button>
                )}
              </div>
            ))}
          </div>
        </Panel>
      )}

      {/* Users */}
      {tab === 'users' && overview && (
        <Panel className="p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold">Comptes utilisateurs &amp; rôles</h3>
            {canManage && (
              <Button variant="primary" size="sm" onClick={() => setUserOpen(true)}>
                <Plus className="h-3.5 w-3.5" />
                <span>Nouveau compte</span>
              </Button>
            )}
          </div>
          <div className="divide-y divide-[var(--border-subtle)]">
            {overview.users.map((u) => (
              <div key={u.id} className="flex flex-wrap items-center justify-between gap-4 py-3 text-sm">
                <div>
                  <p className="font-medium">{u.fullName} <span className="text-xs text-[var(--text-secondary)]">· {u.title}</span></p>
                  <p className="text-xs text-[var(--text-secondary)]">{u.email} · {ROLE_LABELS[lang][u.role]}</p>
                </div>
                <div className="flex items-center gap-3">
                  <StatusText label={u.isActive ? 'Actif' : 'Suspendu'} tone={u.isActive ? 'success' : 'danger'} />
                  {canManage && u.role !== 'OWNER' && (
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="ghost"
                        title="Réinitialiser le mot de passe"
                        onClick={() => {
                          setResetPassword('');
                          setResetTarget(u);
                        }}
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => handleToggleUser(u.id)}>
                        {u.isActive ? 'Suspendre' : 'Réactiver'}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                        title="Supprimer le compte"
                        onClick={() => {
                          setDeleteAdminError('');
                          setDeleteUserTarget(u);
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Panel>
      )}

      {/* Backups */}
      {tab === 'backups' && overview && (
        <Panel className="p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="font-display text-base font-semibold">Sauvegardes &amp; intégrité</h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Sauvegardes cohérentes avec empreinte SHA-256 et vérification d’intégrité en lecture seule.
              </p>
            </div>
            {canManage && (
              <Button variant="primary" size="sm" onClick={handleBackup}>
                <DatabaseBackup className="h-3.5 w-3.5" />
                <span>Créer une sauvegarde</span>
              </Button>
            )}
          </div>
          <div className="divide-y divide-[var(--border-subtle)]">
            {overview.backups.length === 0 ? (
              <p className="py-6 text-sm text-[var(--text-secondary)]">Aucune sauvegarde créée pour le moment.</p>
            ) : (
              overview.backups.map((b) => (
                <div key={b.fileName} className="flex flex-wrap items-center justify-between gap-4 py-3 text-sm">
                  <div>
                    <p className="font-mono-tabular text-xs font-medium">{b.fileName}</p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {(b.sizeBytes / 1024).toFixed(1)} Ko · SHA-256 {b.sha256.slice(0, 12)}… · {new Date(b.createdAt).toLocaleString('fr-FR')}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" variant="secondary" onClick={() => handleVerifyBackup(b.fileName)}>
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>Vérifier</span>
                    </Button>
                    {canManage && (
                      <>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => void downloadAuthorizedFile(`/api/admin/backups/${encodeURIComponent(b.fileName)}/download`, b.fileName)}
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>Télécharger</span>
                        </Button>
                        <Button size="sm" variant="danger" onClick={() => setRestoreTarget(b)}>
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Restaurer</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                          title="Supprimer la sauvegarde"
                          onClick={() => {
                            setDeleteAdminError('');
                            setDeleteBackupTarget(b);
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </Panel>
      )}

      {/* Audit Log */}
      {tab === 'audit' && overview && (
        <Panel className="p-6 divide-y divide-[var(--border-subtle)]">
          {overview.auditEvents.map((ev) => (
            <div key={ev.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <p className="text-[var(--text-primary)]">{ev.summary}</p>
                <p className="text-[var(--text-secondary)]">{ev.actorName} ({ev.actorRole}) · {ev.action}</p>
              </div>
              <span className="font-mono-tabular text-[var(--text-muted)]">
                {new Date(ev.createdAt).toLocaleString('fr-FR')}
              </span>
            </div>
          ))}
        </Panel>
      )}

      {/* Diagnostics (non-secret runtime status) */}
      {tab === 'diagnostics' && canViewAdmin && (
        <Panel className="p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <ActivityIcon className="h-5 w-5 text-[var(--accent-text)]" />
              <div>
                <h3 className="font-display text-base font-semibold">Diagnostics serveur &amp; stockage</h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Indicateurs techniques non sensibles vérifiés en temps réel auprès du serveur actif.
                </p>
              </div>
            </div>
            <Button variant="secondary" size="sm" onClick={() => void loadDiagnostics()} disabled={diagLoading}>
              <RefreshCw className={`h-3.5 w-3.5 ${diagLoading ? 'animate-spin' : ''}`} />
              <span>Actualiser</span>
            </Button>
          </div>

          {diagLoading && !diagnostics ? (
            <LoadingRows count={4} />
          ) : diagnostics ? (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)]/50 p-4">
                  <p className="text-xs text-[var(--text-secondary)]">Base de données active</p>
                  <p className="mt-1 font-mono-tabular text-sm font-semibold text-[var(--text-primary)]">{diagnostics.databaseMode}</p>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    {(diagnostics.dbSizeBytes / 1024).toFixed(1)} Ko
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)]/50 p-4">
                  <p className="text-xs text-[var(--text-secondary)]">Disponibilité processus</p>
                  <p className="mt-1 font-mono-tabular text-sm font-semibold text-[var(--text-primary)]">
                    {Math.floor(diagnostics.uptimeSeconds / 3600)} h {Math.floor((diagnostics.uptimeSeconds % 3600) / 60)} min
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    Mémoire RSS : {diagnostics.memoryRssMb} Mo
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)]/50 p-4">
                  <p className="text-xs text-[var(--text-secondary)]">Documents stockés</p>
                  <p className="mt-1 font-mono-tabular text-sm font-semibold text-[var(--text-primary)]">{diagnostics.uploadCount} fichier(s)</p>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    {(diagnostics.uploadSizeBytes / (1024 * 1024)).toFixed(2)} Mo
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)]/50 p-4">
                  <p className="text-xs text-[var(--text-secondary)]">Sessions actives</p>
                  <p className="mt-1 font-mono-tabular text-sm font-semibold text-[var(--text-primary)]">{diagnostics.activeSessionsCount}</p>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    Mode : {diagnostics.environment}
                  </p>
                </div>
              </div>

              <div className="grid gap-3 md:grid-cols-2 text-xs">
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)]/40 p-4 space-y-2">
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--text-secondary)]">Service</span>
                    <span className="font-mono-tabular text-[var(--text-primary)]">{diagnostics.service}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--text-secondary)]">Runtime Node.js</span>
                    <span className="font-mono-tabular text-[var(--text-primary)]">{diagnostics.nodeVersion} ({diagnostics.platform})</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--text-secondary)]">Mode proxy inverse</span>
                    <span className="font-mono-tabular text-[var(--text-primary)]">{diagnostics.trustProxyMode}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--text-secondary)]">Stockage principal</span>
                    <StatusText label="SQLite local" tone="success" />
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)]/40 p-4 space-y-2">
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--text-secondary)]">Sauvegardes enregistrées</span>
                    <span className="font-mono-tabular text-[var(--text-primary)]">{diagnostics.backupCount}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--text-secondary)]">Sauvegarde automatique</span>
                    <StatusText
                      label={diagnostics.autoBackupEnabled ? `Active (toutes les ${diagnostics.autoBackupIntervalHours} h)` : 'Désactivée'}
                      tone={diagnostics.autoBackupEnabled ? 'success' : 'warning'}
                    />
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--text-secondary)]">Dernière sauvegarde</span>
                    <span className="font-mono-tabular text-[var(--text-primary)] truncate">
                      {diagnostics.latestBackup ? new Date(diagnostics.latestBackup.createdAt).toLocaleString('fr-FR') : 'Aucune'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--text-secondary)]">Horodatage relevé</span>
                    <span className="font-mono-tabular text-[var(--text-primary)]">{new Date(diagnostics.timestamp).toLocaleTimeString('fr-FR')}</span>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <p className="text-sm text-[var(--text-secondary)]">Aucune donnée de diagnostic disponible.</p>
          )}
        </Panel>
      )}

      {/* Documentation & Architecture Pack */}
      {tab === 'docs' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <Panel className="lg:col-span-4 p-4 space-y-2">
            {docsList.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => handleOpenDoc(d.id)}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm hover:bg-[var(--bg-panel-elevated)] cursor-pointer"
              >
                <FileText className="h-4 w-4 text-[var(--accent-text)] shrink-0" />
                <span>{d.title}</span>
              </button>
            ))}
          </Panel>
          <Panel className="lg:col-span-8 p-6">
            {activeDoc ? (
              <div className="space-y-3">
                <h3 className="font-display text-base font-semibold">{activeDoc.title}</h3>
                <pre className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-[var(--text-secondary)] max-h-[60vh] overflow-y-auto">
                  {activeDoc.content}
                </pre>
              </div>
            ) : (
              <p className="text-sm text-[var(--text-secondary)]">
                Sélectionnez un document à gauche pour consulter les guides utilisateur, administrateur ou la procédure de sauvegarde et restauration.
              </p>
            )}
          </Panel>
        </div>
      )}

      {/* Modals */}
      <Modal open={actOpen} title="Nouvelle activité industrielle" onClose={() => setActOpen(false)}>
        <form onSubmit={handleCreateActivity} className="space-y-4">
          <Field label="Nom affiché"><input required value={actName} onChange={(e) => setActName(e.target.value)} className={inputCls} placeholder="Ex. Métallisation" /></Field>
          <Field label="Description opérationnelle"><textarea rows={2} value={actDesc} onChange={(e) => setActDesc(e.target.value)} className={inputCls} /></Field>
          <Field label="Couleur d’identification"><input type="color" value={actColor} onChange={(e) => setActColor(e.target.value)} className="h-10 w-24 rounded-lg border border-[var(--border-strong)] bg-transparent cursor-pointer" /></Field>
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="ghost" onClick={() => setActOpen(false)}>Annuler</Button>
            <Button type="submit" variant="primary">Ajouter l’activité</Button>
          </div>
        </form>
      </Modal>

      <Modal open={userOpen} title="Créer un compte collaborateur" onClose={() => setUserOpen(false)}>
        <form onSubmit={handleCreateUser} className="space-y-4">
          <Field label="Nom complet"><input required value={uName} onChange={(e) => setUName(e.target.value)} className={inputCls} /></Field>
          <Field label="E-mail"><input type="email" required value={uEmail} onChange={(e) => setUEmail(e.target.value)} className={inputCls} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Rôle">
              <select value={uRole} onChange={(e) => setURole(e.target.value as typeof uRole)} className={inputCls}>
                <option value="ADMIN">Administrateur</option>
                <option value="MANAGER">Responsable</option>
                <option value="SUPERVISOR">Chef de chantier</option>
                <option value="ACCOUNTANT">Comptable</option>
                <option value="EMPLOYEE">Collaborateur</option>
              </select>
            </Field>
            <Field label="Fonction"><input required value={uTitle} onChange={(e) => setUTitle(e.target.value)} className={inputCls} /></Field>
          </div>
          <Field label="Mot de passe initial (8 caractères min.)"><input type="password" minLength={8} required value={uPassword} onChange={(e) => setUPassword(e.target.value)} className={inputCls} /></Field>
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="ghost" onClick={() => setUserOpen(false)}>Annuler</Button>
            <Button type="submit" variant="primary">Créer le compte</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(resetTarget)} title={`Réinitialiser le mot de passe — ${resetTarget?.fullName || ''}`} onClose={() => setResetTarget(null)}>
        <form onSubmit={handleResetPassword} className="space-y-4">
          <p className="text-xs text-[var(--text-secondary)]">
            Toutes les sessions actives de cet utilisateur seront immédiatement révoquées après la réinitialisation.
          </p>
          <Field label="Nouveau mot de passe (8 caractères min.)">
            <input type="password" minLength={8} required value={resetPassword} onChange={(e) => setResetPassword(e.target.value)} className={inputCls} />
          </Field>
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="ghost" onClick={() => setResetTarget(null)}>Annuler</Button>
            <Button type="submit" variant="primary" disabled={resetting}>{resetting ? 'Réinitialisation…' : 'Réinitialiser'}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(rejectTarget)} title={`Rejeter ${rejectTarget?.reference || ''}`} onClose={() => setRejectTarget(null)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (rejectTarget) handleDecide(rejectTarget, 'REJECTED', rejectReason);
          }}
          className="space-y-4"
        >
          <Field label="Motif obligatoire du rejet">
            <textarea required rows={3} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} className={inputCls} />
          </Field>
          <div className="flex justify-end gap-3">
            <Button variant="ghost" onClick={() => setRejectTarget(null)}>Annuler</Button>
            <Button type="submit" variant="danger">Confirmer le rejet</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteActTarget)}
        title="Supprimer l’activité"
        itemLabel={deleteActTarget?.displayName || ''}
        warning="Les activités déjà utilisées dans des chantiers historiques ne peuvent pas être supprimées — désactivez-les plutôt pour préserver l’historique."
        error={deleteActError}
        loading={deletingAct}
        onCancel={() => setDeleteActTarget(null)}
        onConfirm={handleDeleteActivity}
      />

      <Modal open={Boolean(restoreTarget)} title="Restaurer une sauvegarde" onClose={() => setRestoreTarget(null)}>
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-primary)]">
            Voulez-vous restaurer la base de données depuis <span className="font-mono-tabular font-semibold">{restoreTarget?.fileName}</span> ?
          </p>
          <p className="rounded-xl border border-[var(--warning)]/40 bg-[var(--warning-soft)] px-3.5 py-2.5 text-xs text-[var(--warning)]">
            Attention : les données enregistrées après cette sauvegarde seront remplacées après vérification d’intégrité SHA-256 et SQLite.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRestoreTarget(null)} disabled={restoring}>Annuler</Button>
            <Button variant="danger" onClick={() => void handleRestoreBackup()} disabled={restoring}>
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{restoring ? 'Restauration…' : 'Confirmer la restauration'}</span>
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteUserTarget)}
        title="Supprimer le compte"
        itemLabel={deleteUserTarget ? `${deleteUserTarget.fullName} (${deleteUserTarget.email})` : ''}
        warning="Les comptes liés à des chantiers ou tâches ne peuvent pas être supprimés — utilisez « Suspendre » pour préserver l’historique."
        error={deleteAdminError}
        loading={deletingAdmin}
        onCancel={() => setDeleteUserTarget(null)}
        onConfirm={handleDeleteUser}
      />

      <ConfirmDeleteModal
        open={Boolean(deleteBackupTarget)}
        title="Supprimer la sauvegarde"
        itemLabel={deleteBackupTarget?.fileName || ''}
        warning="La sauvegarde SQLite, son manifeste SHA-256 et les documents copiés associés seront supprimés. La dernière sauvegarde restante est protégée."
        error={deleteAdminError}
        loading={deletingAdmin}
        onCancel={() => setDeleteBackupTarget(null)}
        onConfirm={handleDeleteBackup}
      />
    </div>
  );
}
