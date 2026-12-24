import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity as ActivityIcon,
  BookOpen,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  DatabaseBackup,
  Download,
  FileText,
  KeyRound,
  Plus,
  Power,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Smartphone,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import { apiRequest, downloadAuthorizedFile } from '../../api/client';
import { APPROVAL_STATUS_LABELS, ROLE_LABELS } from '../../i18n/strings';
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
  EmptyState,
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

interface SystemHealth {
  status: string;
  uptimeSeconds: number;
  dbSizeBytes: number;
  uploadCount: number;
  uploadSizeBytes: number;
  backupCount: number;
  latestBackup: { fileName: string; sizeBytes: number; createdAt: string } | null;
  autoBackupEnabled: boolean;
  autoBackupIntervalHours: number;
  activeSessionsCount: number;
  timestamp: string;
}

interface GuideSummary {
  id: string;
  title: string;
  subtitle: string;
  audience: string;
  updatedAt: string;
}

interface GuideDetail extends GuideSummary {
  sections: Array<{
    heading: string;
    paragraphs?: string[];
    bullets?: string[];
  }>;
}

type AdminTab =
  | 'company'
  | 'approvals'
  | 'activities'
  | 'users'
  | 'devices'
  | 'backups'
  | 'audit'
  | 'docs'
  | 'diagnostics';

const PLATFORM_LABELS: Record<string, string> = {
  WINDOWS_ERP: 'Poste Windows',
  ANDROID_COMPANION: 'Application Android',
  WEB: 'Navigateur Web',
};

const AUDIT_ACTION_LABELS: Record<string, string> = {
  OWNER_CLAIMED: 'Activation du compte Propriétaire',
  LOGIN_SUCCESS: 'Connexion réussie',
  LOGOUT: 'Déconnexion',
  PASSWORD_CHANGED: 'Changement de mot de passe',
  PASSWORD_RESET: 'Réinitialisation de mot de passe',
  USER_CREATED: 'Création de compte',
  USER_TOGGLED: 'Modification du statut de compte',
  USER_DELETED: 'Suppression de compte',
  SESSION_REVOKED: 'Révocation d’appareil',
  COMPANY_UPDATED: 'Mise à jour société',
  ACTIVITY_CREATED: 'Nouvelle activité',
  ACTIVITY_UPDATED: 'Modification d’activité',
  ACTIVITY_DELETED: 'Suppression d’activité',
  APPROVAL_DECIDED: 'Décision d’approbation',
  PO_RECEIVED: 'Réception bon de commande',
  BACKUP_CREATED: 'Création de sauvegarde',
  BACKUP_RESTORED: 'Restauration de sauvegarde',
  BACKUP_DELETED: 'Suppression de sauvegarde',
};

function formatRoleFr(role: string): string {
  const key = role.toUpperCase() as RoleKey;
  return ROLE_LABELS.fr[key] || role;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
}

function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days} j ${hours} h`;
  if (hours > 0) return `${hours} h ${minutes} min`;
  return `${Math.max(1, minutes)} min`;
}

export function AdminModule({
  role,
  lang,
  initialTab,
}: {
  role: RoleKey;
  lang: LanguageCode;
  initialTab?: AdminTab;
}) {
  const canManage = hasPermission(role, 'admin', 'manage');
  const canViewAdmin = hasPermission(role, 'admin', 'view');
  const canViewApprovals = hasPermission(role, 'approvals', 'view');

  const defaultTab: AdminTab = initialTab || (canViewAdmin ? 'company' : 'activities');
  const [tab, setTab] = useState<AdminTab>(defaultTab);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [approvals, setApprovals] = useState<ApprovalItem[]>([]);
  const [sessions, setSessions] = useState<DeviceSession[]>([]);
  const [guides, setGuides] = useState<GuideSummary[]>([]);
  const [activeGuide, setActiveGuide] = useState<GuideDetail | null>(null);
  const [guideLoading, setGuideLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [approvalFilter, setApprovalFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'>('ALL');
  const [userSearch, setUserSearch] = useState('');
  const [auditSearch, setAuditSearch] = useState('');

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
  const [creatingUser, setCreatingUser] = useState(false);
  const [resetTarget, setResetTarget] = useState<UserProfile | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetting, setResetting] = useState(false);

  // Reject reason modal
  const [rejectTarget, setRejectTarget] = useState<ApprovalItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Delete modals
  const [deleteActTarget, setDeleteActTarget] = useState<Activity | null>(null);
  const [deleteActError, setDeleteActError] = useState('');
  const [deletingAct, setDeletingAct] = useState(false);
  const [deleteUserTarget, setDeleteUserTarget] = useState<UserProfile | null>(null);
  const [deleteBackupTarget, setDeleteBackupTarget] = useState<BackupEntry | null>(null);
  const [deleteAdminError, setDeleteAdminError] = useState('');
  const [deletingAdmin, setDeletingAdmin] = useState(false);

  // Company settings & restore backup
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
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<BackupEntry | null>(null);
  const [restoring, setRestoring] = useState(false);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const [acts, apprs, sess] = await Promise.all([
        apiRequest<Activity[]>('/api/activities'),
        canViewApprovals ? apiRequest<ApprovalItem[]>('/api/approvals') : Promise.resolve([]),
        apiRequest<DeviceSession[]>('/api/auth/sessions'),
      ]);
      setActivities(acts);
      setApprovals(apprs);
      setSessions(sess);
      if (canViewAdmin) {
        const [ov, guideList] = await Promise.all([
          apiRequest<AdminOverview>('/api/admin/overview'),
          apiRequest<GuideSummary[]>('/api/admin/docs'),
        ]);
        setOverview(ov);
        setGuides(guideList);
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
      setError(err instanceof Error ? err.message : 'Impossible de charger les données d’administration.');
    } finally {
      setLoading(false);
    }
  }

  async function loadHealth() {
    if (!canViewAdmin) return;
    setHealthLoading(true);
    setError(null);
    try {
      const data = await apiRequest<SystemHealth>('/api/admin/diagnostics');
      setHealth(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de vérifier l’état du système.');
    } finally {
      setHealthLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (initialTab) {
      if (!canViewAdmin && ['company', 'users', 'backups', 'audit', 'docs', 'diagnostics'].includes(initialTab)) {
        setTab('activities');
      } else {
        setTab(initialTab);
      }
    }
  }, [initialTab, canViewAdmin]);

  useEffect(() => {
    if (tab === 'diagnostics' && canViewAdmin && !health && !healthLoading) {
      void loadHealth();
    }
  }, [tab, canViewAdmin]);

  useEffect(() => {
    if (tab === 'docs' && canViewAdmin && !activeGuide && guides.length > 0 && !guideLoading) {
      void handleOpenGuide(guides[0].id);
    }
  }, [tab, canViewAdmin, guides]);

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
      setError(err instanceof Error ? err.message : 'Impossible de créer cette activité.');
    }
  }

  async function handleToggleActivity(act: Activity) {
    setError(null);
    setMessage(null);
    try {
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
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de modifier cette activité.');
    }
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
      setError(err instanceof Error ? err.message : 'Impossible de réinitialiser le mot de passe.');
    } finally {
      setResetting(false);
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setCreatingUser(true);
    setError(null);
    setMessage(null);
    try {
      await apiRequest('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          fullName: uName.trim(),
          email: uEmail.trim(),
          role: uRole,
          title: uTitle.trim(),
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
      setError(err instanceof Error ? err.message : 'Impossible de créer le compte.');
    } finally {
      setCreatingUser(false);
    }
  }

  async function handleToggleUser(id: string) {
    setError(null);
    setMessage(null);
    try {
      await apiRequest(`/api/admin/users/${id}/toggle`, { method: 'PATCH' });
      setMessage('Statut du compte mis à jour.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de modifier le statut de ce compte.');
    }
  }

  async function handleRevokeSession(id: string) {
    setError(null);
    setMessage(null);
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
    setMessage(null);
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
    setCreatingBackup(true);
    setError(null);
    setMessage(null);
    try {
      const entry = await apiRequest<BackupEntry>('/api/admin/backups', { method: 'POST' });
      setMessage(`Sauvegarde créée : ${entry.fileName} (${formatSize(entry.sizeBytes)}).`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de créer la sauvegarde.');
    } finally {
      setCreatingBackup(false);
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
    setMessage(null);
    try {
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
          ? `Intégrité confirmée (${res.projectCount} chantier(s)${filesInfo}).`
          : `Alerte : vérification d’intégrité échouée${res.missingOrCorruptFiles?.length ? ` (${res.missingOrCorruptFiles.length} fichier(s) manquant(s) ou altéré(s))` : ''}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de vérifier cette sauvegarde.');
    }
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
      setMessage('Informations de l’entreprise et fréquence de sauvegarde mises à jour.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible d’enregistrer les paramètres.');
    } finally {
      setSavingCompany(false);
    }
  }

  async function handleRestoreBackup() {
    if (!restoreTarget) return;
    setRestoring(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiRequest<{ restoredFrom: string; tableCount: number; restoredFiles?: number; safetyBackup?: string }>(
        `/api/admin/backups/${encodeURIComponent(restoreTarget.fileName)}/restore`,
        { method: 'POST' }
      );
      setRestoreTarget(null);
      setMessage(
        `Données restaurées depuis ${res.restoredFrom} (${res.restoredFiles ?? 0} document(s)). Instantané de sécurité : ${res.safetyBackup || 'créé'}.`
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec de la restauration.');
    } finally {
      setRestoring(false);
    }
  }

  async function handleOpenGuide(id: string) {
    setGuideLoading(true);
    setError(null);
    try {
      const res = await apiRequest<GuideDetail>(`/api/admin/docs/${id}`);
      setActiveGuide(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible d’ouvrir ce guide.');
    } finally {
      setGuideLoading(false);
    }
  }

  const pendingApprovalsCount = useMemo(
    () => approvals.filter((a) => a.status === 'PENDING').length,
    [approvals]
  );

  const filteredApprovals = useMemo(() => {
    if (approvalFilter === 'ALL') return approvals;
    return approvals.filter((a) => a.status === approvalFilter);
  }, [approvals, approvalFilter]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    const list = overview?.users || [];
    if (!q) return list;
    return list.filter((u) => {
      const roleFr = formatRoleFr(u.role).toLowerCase();
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.title.toLowerCase().includes(q) ||
        roleFr.includes(q)
      );
    });
  }, [overview?.users, userSearch]);

  const filteredAudit = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    const list = overview?.auditEvents || [];
    if (!q) return list;
    return list.filter((ev) => {
      const actionFr = (AUDIT_ACTION_LABELS[ev.action] || ev.action).toLowerCase();
      return (
        ev.summary.toLowerCase().includes(q) ||
        ev.actorName.toLowerCase().includes(q) ||
        formatRoleFr(ev.actorRole).toLowerCase().includes(q) ||
        actionFr.includes(q)
      );
    });
  }, [overview?.auditEvents, auditSearch]);

  const navGroups = useMemo(
    () =>
      [
        {
          label: 'Organisation',
          items: [
            ...(canViewAdmin ? [{ key: 'company' as AdminTab, label: 'Entreprise', Icon: Building2 }] : []),
            { key: 'activities' as AdminTab, label: 'Activités', Icon: Power },
            ...(canViewApprovals
              ? [{ key: 'approvals' as AdminTab, label: 'Approbations', Icon: ClipboardCheck, badge: pendingApprovalsCount }]
              : []),
          ],
        },
        {
          label: 'Sécurité & accès',
          items: [
            ...(canViewAdmin ? [{ key: 'users' as AdminTab, label: 'Utilisateurs & rôles', Icon: Users }] : []),
            { key: 'devices' as AdminTab, label: 'Appareils & sessions', Icon: Smartphone },
            ...(canViewAdmin ? [{ key: 'audit' as AdminTab, label: 'Journal d’audit', Icon: ShieldCheck }] : []),
          ],
        },
        ...(canViewAdmin
          ? [
              {
                label: 'Continuité & aide',
                items: [
                  { key: 'backups' as AdminTab, label: 'Sauvegardes', Icon: DatabaseBackup },
                  { key: 'docs' as AdminTab, label: 'Guides d’utilisation', Icon: BookOpen },
                  { key: 'diagnostics' as AdminTab, label: 'État du système', Icon: ActivityIcon },
                ],
              },
            ]
          : []),
      ].filter((g) => g.items.length > 0),
    [canViewAdmin, canViewApprovals, pendingApprovalsCount]
  );

  const flatNavItems = useMemo(() => navGroups.flatMap((g) => g.items), [navGroups]);

  if (loading) return <LoadingRows count={5} />;

  return (
    <div className="space-y-6">
      <SectionHeader
        title={canViewAdmin ? 'Administration' : 'Activités & approbations'}
        subtitle={
          canViewAdmin
            ? 'Pilotage de l’entreprise, gestion des accès, sécurité, sauvegardes et guides pratiques.'
            : 'Consultez les activités de l’entreprise, vos demandes d’approbation et vos appareils connectés.'
        }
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

      {/* Mobile horizontal sub-navigation */}
      <div className="lg:hidden flex gap-1.5 overflow-x-auto pb-1 no-print">
        {flatNavItems.map(({ key, label, badge }) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              setTab(key);
              setMessage(null);
              setError(null);
            }}
            className={`shrink-0 rounded-xl border px-3 py-2 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
              tab === key
                ? 'border-[var(--accent)]/50 bg-[var(--accent-soft)] text-[var(--accent-text)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-nav)] text-[var(--text-secondary)]'
            }`}
          >
            {label}
            {typeof badge === 'number' && badge > 0 ? ` (${badge})` : ''}
          </button>
        ))}
      </div>

      {/* Desktop Enterprise Control Center layout */}
      <div className="grid gap-6 lg:grid-cols-12 items-start">
        <aside className="hidden lg:block lg:col-span-3 space-y-5 no-print">
          <Panel className="p-3 space-y-5">
            {navGroups.map((group) => (
              <div key={group.label} className="space-y-1">
                <p className="px-3 pb-1 text-[11px] font-medium tracking-wide text-[var(--text-muted)]">
                  {group.label}
                </p>
                {group.items.map(({ key, label, Icon, badge }) => {
                  const active = tab === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setTab(key);
                        setMessage(null);
                        setError(null);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-panel-elevated)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{label}</span>
                      </span>
                      {typeof badge === 'number' && badge > 0 && (
                        <span className="rounded-full bg-[var(--accent)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent-on)]">
                          {badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </Panel>
        </aside>

        <div className="lg:col-span-9 min-w-0 space-y-5">
          {/* Company Settings */}
          {tab === 'company' && overview && canViewAdmin && (
            <Panel className="p-6 space-y-5">
              <div className="flex items-start gap-3">
                <Building2 className="h-5 w-5 text-[var(--accent-text)] mt-0.5 shrink-0" />
                <div>
                  <h3 className="font-display text-base font-semibold">Identité de l’entreprise &amp; sauvegardes</h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Coordonnées officielles reprises sur les factures, contrats et exports de gestion, ainsi que la cadence de sauvegarde automatique.
                  </p>
                </div>
              </div>
              <form onSubmit={handleSaveCompany} className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Raison sociale">
                    <input required disabled={!canManage} className={inputCls} value={companyForm.companyName} onChange={(e) => setCompanyForm({ ...companyForm, companyName: e.target.value })} />
                  </Field>
                  <Field label="Forme juridique">
                    <input disabled={!canManage} className={inputCls} value={companyForm.legalForm} onChange={(e) => setCompanyForm({ ...companyForm, legalForm: e.target.value })} placeholder="Ex. SARL, SPA, EURL" />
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
                    <span>Activer les sauvegardes automatiques quotidiennes</span>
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
                      <span>{savingCompany ? 'Enregistrement…' : 'Enregistrer les paramètres'}</span>
                    </Button>
                  </div>
                )}
              </form>
            </Panel>
          )}

          {/* Business Activities */}
          {tab === 'activities' && (
            <Panel className="p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h3 className="font-display text-base font-semibold">Activités de l’entreprise</h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Gérez vos métiers (peinture, sablage, résine, protection). Les chantiers passés conservent toujours leur référence.
                  </p>
                </div>
                {hasPermission(role, 'activities', 'create') && (
                  <Button variant="primary" size="sm" onClick={() => setActOpen(true)}>
                    <Plus className="h-3.5 w-3.5" />
                    <span>Nouvelle activité</span>
                  </Button>
                )}
              </div>
              {activities.length === 0 ? (
                <EmptyState
                  title="Aucune activité configurée"
                  description="Ajoutez vos premières activités pour structurer les devis et les chantiers."
                />
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {activities.map((a) => (
                    <div key={a.id} className="flex flex-wrap items-center justify-between gap-4 py-3.5">
                      <div className="flex items-start gap-3 min-w-0">
                        <span
                          className="mt-1.5 h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: a.colorHex || '#8F1D35' }}
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <p className="font-medium text-sm text-[var(--text-primary)]">{a.displayName}</p>
                          <p className="text-xs text-[var(--text-secondary)]">{a.description || 'Aucune description renseignée.'}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <StatusText label={a.isActive ? 'Active' : 'Désactivée'} tone={a.isActive ? 'success' : 'neutral'} />
                        {hasPermission(role, 'activities', 'edit') && (
                          <Button size="sm" variant="secondary" onClick={() => void handleToggleActivity(a)}>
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
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          )}

          {/* Approvals */}
          {tab === 'approvals' && (
            <div className="space-y-4">
              <Panel className="p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-semibold">Circuit d’approbation</h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Validez ou rejetez les demandes soumises par les équipes. Chaque décision est tracée.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {([
                    { k: 'ALL', l: `Toutes (${approvals.length})` },
                    { k: 'PENDING', l: `En attente (${pendingApprovalsCount})` },
                    { k: 'APPROVED', l: 'Approuvées' },
                    { k: 'REJECTED', l: 'Rejetées' },
                  ] as const).map((f) => (
                    <button
                      key={f.k}
                      type="button"
                      onClick={() => setApprovalFilter(f.k)}
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                        approvalFilter === f.k
                          ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-panel-elevated)]'
                      }`}
                    >
                      {f.l}
                    </button>
                  ))}
                </div>
              </Panel>
              {filteredApprovals.length === 0 ? (
                <Panel className="p-6">
                  <EmptyState
                    title="Aucune demande d’approbation"
                    description="Les demandes nécessitant une validation de la direction apparaîtront ici."
                  />
                </Panel>
              ) : (
                filteredApprovals.map((a) => (
                  <Panel key={a.id} className="p-5 flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <p className="text-xs font-mono-tabular text-[var(--text-secondary)]">
                        {a.reference} · Demandé par {a.requestedBy}
                      </p>
                      <p className="font-medium text-sm text-[var(--text-primary)]">{a.title}</p>
                      <p className="text-xs text-[var(--text-secondary)]">{a.context}</p>
                      {a.decisionBy && (
                        <p className="text-xs text-[var(--accent-text)]">
                          Décision : {APPROVAL_STATUS_LABELS[lang][a.status]} par {a.decisionBy}
                          {a.decisionReason ? ` — « ${a.decisionReason} »` : ''}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 shrink-0">
                      <CurrencyText minorUnits={a.amountMinor} className="text-sm font-semibold" />
                      {a.status === 'PENDING' && hasPermission(role, 'approvals', 'approve') ? (
                        <>
                          <Button size="sm" variant="primary" onClick={() => void handleDecide(a, 'APPROVED')}>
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
                ))
              )}
            </div>
          )}

          {/* Users & Roles */}
          {tab === 'users' && overview && canViewAdmin && (
            <Panel className="p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h3 className="font-display text-base font-semibold">Comptes utilisateurs &amp; rôles</h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {overview.users.length} compte(s) enregistré(s) · {overview.users.filter((u) => u.isActive).length} actif(s).
                  </p>
                </div>
                {canManage && (
                  <Button variant="primary" size="sm" onClick={() => setUserOpen(true)}>
                    <Plus className="h-3.5 w-3.5" />
                    <span>Nouveau compte</span>
                  </Button>
                )}
              </div>
              <div className="relative">
                <Search className="h-4 w-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Rechercher par nom, e-mail, fonction ou rôle…"
                  className={`${inputCls} pl-9`}
                />
              </div>
              {filteredUsers.length === 0 ? (
                <EmptyState
                  title="Aucun utilisateur trouvé"
                  description="Modifiez votre recherche ou créez un nouveau compte collaborateur."
                />
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {filteredUsers.map((u) => (
                    <div key={u.id} className="flex flex-wrap items-center justify-between gap-4 py-3.5 text-sm">
                      <div className="min-w-0">
                        <p className="font-medium text-[var(--text-primary)]">
                          {u.fullName}
                          {u.title ? <span className="text-xs text-[var(--text-secondary)]"> · {u.title}</span> : null}
                        </p>
                        <p className="text-xs text-[var(--text-secondary)] truncate">
                          {u.email} · {formatRoleFr(u.role)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <StatusText label={u.isActive ? 'Actif' : 'Suspendu'} tone={u.isActive ? 'success' : 'danger'} />
                        {canManage && u.role !== 'OWNER' && (
                          <div className="flex items-center gap-1.5">
                            <Button
                              size="sm"
                              variant="ghost"
                              title="Réinitialiser le mot de passe"
                              aria-label={`Réinitialiser le mot de passe de ${u.fullName}`}
                              onClick={() => {
                                setResetPassword('');
                                setResetTarget(u);
                              }}
                            >
                              <KeyRound className="h-3.5 w-3.5" />
                            </Button>
                            <Button size="sm" variant="secondary" onClick={() => void handleToggleUser(u.id)}>
                              {u.isActive ? 'Suspendre' : 'Réactiver'}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                              title="Supprimer le compte"
                              aria-label={`Supprimer le compte ${u.fullName}`}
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
              )}
            </Panel>
          )}

          {/* Devices & Sessions */}
          {tab === 'devices' && (
            <Panel className="p-6 space-y-4">
              <div>
                <h3 className="font-display text-base font-semibold">Appareils et sessions connectées</h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Surveillez les postes Windows, téléphones Android et navigateurs autorisés. La révocation coupe l’accès immédiatement.
                </p>
              </div>
              {sessions.length === 0 ? (
                <EmptyState
                  title="Aucune session active"
                  description="Les appareils connectés apparaîtront ici."
                />
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {sessions.map((s) => (
                    <div key={s.id} className="flex flex-wrap items-center justify-between gap-4 py-3.5 text-sm">
                      <div className="flex items-center gap-3 min-w-0">
                        <Smartphone className="h-4 w-4 text-[var(--accent-text)] shrink-0" />
                        <div className="min-w-0">
                          <p className="font-medium text-[var(--text-primary)]">
                            {s.deviceName}
                            {s.isCurrent ? <span className="ml-2 text-xs text-[var(--accent-text)]">(session actuelle)</span> : null}
                          </p>
                          <p className="text-xs text-[var(--text-secondary)]">
                            {s.userName} · {PLATFORM_LABELS[s.platform] || s.platform} · Actif le{' '}
                            {new Date(s.lastActiveAt).toLocaleString('fr-FR')}
                          </p>
                        </div>
                      </div>
                      {s.revokedAt ? (
                        <StatusText label="Révoqué" tone="danger" />
                      ) : (
                        <Button size="sm" variant="danger" onClick={() => void handleRevokeSession(s.id)}>
                          Révoquer l’accès
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          )}

          {/* Backups */}
          {tab === 'backups' && overview && canViewAdmin && (
            <Panel className="p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h3 className="font-display text-base font-semibold">Sauvegardes &amp; continuité</h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Sauvegardes complètes de la base de données et des documents joints, avec contrôle d’intégrité vérifiable.
                  </p>
                </div>
                {canManage && (
                  <Button variant="primary" size="sm" disabled={creatingBackup} onClick={() => void handleBackup()}>
                    <DatabaseBackup className="h-3.5 w-3.5" />
                    <span>{creatingBackup ? 'Création…' : 'Créer une sauvegarde'}</span>
                  </Button>
                )}
              </div>
              {overview.backups.length === 0 ? (
                <EmptyState
                  title="Aucune sauvegarde enregistrée"
                  description="Créez votre première sauvegarde complète pour protéger durablement les données de l’entreprise."
                />
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {overview.backups.map((b) => (
                    <div key={b.fileName} className="flex flex-wrap items-center justify-between gap-4 py-3.5 text-sm">
                      <div className="min-w-0">
                        <p className="font-mono-tabular text-xs font-medium text-[var(--text-primary)] truncate">{b.fileName}</p>
                        <p className="text-xs text-[var(--text-secondary)]">
                          {formatSize(b.sizeBytes)} · Empreinte {b.sha256.slice(0, 12)}… ·{' '}
                          {new Date(b.createdAt).toLocaleString('fr-FR')}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button size="sm" variant="secondary" onClick={() => void handleVerifyBackup(b.fileName)}>
                          <ShieldCheck className="h-3.5 w-3.5" />
                          <span>Vérifier</span>
                        </Button>
                        {canManage && (
                          <>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() =>
                                void downloadAuthorizedFile(
                                  `/api/admin/backups/${encodeURIComponent(b.fileName)}/download`,
                                  b.fileName
                                )
                              }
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
                              aria-label={`Supprimer la sauvegarde ${b.fileName}`}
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
                  ))}
                </div>
              )}
            </Panel>
          )}

          {/* Audit Log */}
          {tab === 'audit' && overview && canViewAdmin && (
            <Panel className="p-6 space-y-4">
              <div>
                <h3 className="font-display text-base font-semibold">Journal d’audit</h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Historique horodaté des opérations sensibles effectuées sur l’application.
                </p>
              </div>
              <div className="relative">
                <Search className="h-4 w-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Filtrer par collaborateur, action ou résumé…"
                  className={`${inputCls} pl-9`}
                />
              </div>
              {filteredAudit.length === 0 ? (
                <EmptyState
                  title="Aucun événement correspondant"
                  description="Modifiez votre filtre de recherche pour consulter d’autres opérations enregistrées."
                />
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {filteredAudit.map((ev) => (
                    <div key={ev.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="text-[var(--text-primary)] font-medium">{ev.summary}</p>
                        <p className="text-[var(--text-secondary)] mt-0.5">
                          {ev.actorName} ({formatRoleFr(ev.actorRole)}) · {AUDIT_ACTION_LABELS[ev.action] || ev.action}
                        </p>
                      </div>
                      <span className="font-mono-tabular text-[var(--text-muted)] shrink-0">
                        {new Date(ev.createdAt).toLocaleString('fr-FR')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          )}

          {/* Clean Business Health Status (Maintenance) */}
          {tab === 'diagnostics' && canViewAdmin && (
            <Panel className="p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <ActivityIcon className="h-5 w-5 text-[var(--accent-text)] mt-0.5 shrink-0" />
                  <div>
                    <h3 className="font-display text-base font-semibold">État du système</h3>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Vérification rapide de la disponibilité du service, de la volumétrie et de la protection des données.
                    </p>
                  </div>
                </div>
                <Button variant="secondary" size="sm" onClick={() => void loadHealth()} disabled={healthLoading}>
                  <RefreshCw className={`h-3.5 w-3.5 ${healthLoading ? 'animate-spin' : ''}`} />
                  <span>Actualiser</span>
                </Button>
              </div>

              {healthLoading && !health ? (
                <LoadingRows count={4} />
              ) : health ? (
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)]/50 p-4">
                      <p className="text-xs text-[var(--text-secondary)]">Disponibilité</p>
                      <p className="mt-1.5">
                        <StatusText label={health.status === 'ok' ? 'Opérationnel' : 'À vérifier'} tone={health.status === 'ok' ? 'success' : 'warning'} />
                      </p>
                      <p className="mt-1 text-xs text-[var(--text-muted)]">Actif depuis {formatUptime(health.uptimeSeconds)}</p>
                    </div>
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)]/50 p-4">
                      <p className="text-xs text-[var(--text-secondary)]">Base de données</p>
                      <p className="mt-1 font-mono-tabular text-sm font-semibold text-[var(--text-primary)]">
                        {formatSize(health.dbSizeBytes)}
                      </p>
                      <p className="mt-1 text-xs text-[var(--text-muted)]">Centralisée &amp; protégée</p>
                    </div>
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)]/50 p-4">
                      <p className="text-xs text-[var(--text-secondary)]">Documents joints</p>
                      <p className="mt-1 font-mono-tabular text-sm font-semibold text-[var(--text-primary)]">
                        {health.uploadCount} fichier(s)
                      </p>
                      <p className="mt-1 text-xs text-[var(--text-muted)]">{formatSize(health.uploadSizeBytes)}</p>
                    </div>
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)]/50 p-4">
                      <p className="text-xs text-[var(--text-secondary)]">Sessions ouvertes</p>
                      <p className="mt-1 font-mono-tabular text-sm font-semibold text-[var(--text-primary)]">
                        {health.activeSessionsCount}
                      </p>
                      <p className="mt-1 text-xs text-[var(--text-muted)]">Appareils actifs</p>
                    </div>
                  </div>

                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)]/40 p-4 grid gap-3 sm:grid-cols-2 text-xs">
                    <div className="flex justify-between gap-2">
                      <span className="text-[var(--text-secondary)]">Sauvegarde automatique</span>
                      <StatusText
                        label={health.autoBackupEnabled ? `Active (${health.autoBackupIntervalHours} h)` : 'Désactivée'}
                        tone={health.autoBackupEnabled ? 'success' : 'warning'}
                      />
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[var(--text-secondary)]">Sauvegardes disponibles</span>
                      <span className="font-mono-tabular text-[var(--text-primary)]">{health.backupCount}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[var(--text-secondary)]">Dernière sauvegarde</span>
                      <span className="font-mono-tabular text-[var(--text-primary)] truncate">
                        {health.latestBackup ? new Date(health.latestBackup.createdAt).toLocaleString('fr-FR') : 'Aucune'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[var(--text-secondary)]">Dernière vérification</span>
                      <span className="font-mono-tabular text-[var(--text-primary)]">
                        {new Date(health.timestamp).toLocaleTimeString('fr-FR')}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <EmptyState
                  title="État indisponible"
                  description="Cliquez sur « Actualiser » pour lancer une vérification."
                />
              )}
            </Panel>
          )}

          {/* Commercial Formatted French Guides */}
          {tab === 'docs' && canViewAdmin && (
            <div className="grid gap-5 lg:grid-cols-12 items-start">
              <Panel className="lg:col-span-4 p-3 space-y-1.5 no-print">
                <p className="px-3 py-1.5 text-[11px] font-medium tracking-wide text-[var(--text-muted)]">
                  Guides disponibles
                </p>
                {guides.length === 0 ? (
                  <p className="px-3 py-2 text-xs text-[var(--text-secondary)]">Aucun guide disponible.</p>
                ) : (
                  guides.map((g) => {
                    const active = activeGuide?.id === g.id;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => void handleOpenGuide(g.id)}
                        className={`flex w-full items-start gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                            : 'text-[var(--text-primary)] hover:bg-[var(--bg-panel-elevated)]'
                        }`}
                      >
                        <FileText className="h-4 w-4 mt-0.5 shrink-0 text-[var(--accent-text)]" />
                        <span className="min-w-0">
                          <span className="block text-sm font-medium leading-snug">{g.title}</span>
                          <span className="block text-[11px] text-[var(--text-secondary)] mt-0.5">{g.audience}</span>
                        </span>
                      </button>
                    );
                  })
                )}
              </Panel>
              <Panel className="lg:col-span-8 p-6">
                {guideLoading ? (
                  <LoadingRows count={4} />
                ) : activeGuide ? (
                  <article className="space-y-6">
                    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
                      <div className="space-y-1">
                        <h3 className="font-display text-xl font-semibold text-[var(--text-primary)]">
                          {activeGuide.title}
                        </h3>
                        <p className="text-xs text-[var(--text-secondary)]">{activeGuide.subtitle}</p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          Public : {activeGuide.audience} · Mis à jour : {activeGuide.updatedAt}
                        </p>
                      </div>
                      <Button variant="secondary" size="sm" className="no-print" onClick={() => window.print()}>
                        <Printer className="h-3.5 w-3.5" />
                        <span>Imprimer</span>
                      </Button>
                    </div>
                    <div className="space-y-5">
                      {activeGuide.sections.map((section) => (
                        <section key={section.heading} className="space-y-2">
                          <h4 className="font-display text-sm font-semibold text-[var(--text-primary)]">
                            {section.heading}
                          </h4>
                          {section.paragraphs?.map((p, idx) => (
                            <p key={idx} className="text-sm leading-relaxed text-[var(--text-secondary)]">
                              {p}
                            </p>
                          ))}
                          {section.bullets && section.bullets.length > 0 && (
                            <ul className="space-y-1.5 pl-4 text-sm leading-relaxed text-[var(--text-secondary)] list-disc marker:text-[var(--accent-text)]">
                              {section.bullets.map((b, idx) => (
                                <li key={idx}>{b}</li>
                              ))}
                            </ul>
                          )}
                        </section>
                      ))}
                    </div>
                  </article>
                ) : (
                  <EmptyState
                    title="Sélectionnez un guide"
                    description="Choisissez un guide pratique à gauche pour le consulter ou l’imprimer."
                  />
                )}
              </Panel>
            </div>
          )}
        </div>
      </div>

      {/* Modals */}
      <Modal open={actOpen} title="Nouvelle activité" onClose={() => setActOpen(false)}>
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
          <Field label="Adresse e-mail professionnelle"><input type="email" required value={uEmail} onChange={(e) => setUEmail(e.target.value)} className={inputCls} /></Field>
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
            <Button type="submit" variant="primary" disabled={creatingUser}>
              {creatingUser ? 'Création…' : 'Créer le compte'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(resetTarget)} title={`Réinitialiser le mot de passe — ${resetTarget?.fullName || ''}`} onClose={() => setResetTarget(null)}>
        <form onSubmit={handleResetPassword} className="space-y-4">
          <p className="text-xs text-[var(--text-secondary)]">
            Toutes les sessions actives de cet utilisateur seront immédiatement fermées après la réinitialisation.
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
            if (rejectTarget) void handleDecide(rejectTarget, 'REJECTED', rejectReason);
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
        warning="Les activités déjà utilisées dans des chantiers historiques ne peuvent pas être supprimées — désactivez-les pour préserver l’historique."
        error={deleteActError}
        loading={deletingAct}
        onCancel={() => setDeleteActTarget(null)}
        onConfirm={handleDeleteActivity}
      />

      <Modal open={Boolean(restoreTarget)} title="Restaurer une sauvegarde" onClose={() => setRestoreTarget(null)}>
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-primary)]">
            Voulez-vous restaurer l’ensemble des données depuis{' '}
            <span className="font-mono-tabular font-semibold">{restoreTarget?.fileName}</span> ?
          </p>
          <p className="rounded-xl border border-[var(--warning)]/40 bg-[var(--warning-soft)] px-3.5 py-2.5 text-xs text-[var(--warning)]">
            Attention : les données enregistrées après cette date seront remplacées. Un instantané de sécurité préalable est créé automatiquement après vérification d’intégrité.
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
        warning="Cette archive de sauvegarde et ses documents copiés associés seront supprimés. La dernière sauvegarde valide reste protégée."
        error={deleteAdminError}
        loading={deletingAdmin}
        onCancel={() => setDeleteBackupTarget(null)}
        onConfirm={handleDeleteBackup}
      />
    </div>
  );
}
