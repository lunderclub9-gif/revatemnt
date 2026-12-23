import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  CheckCheck,
  Archive,
  RefreshCw,
  ArrowUpRight,
  SlidersHorizontal,
  Save,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../../api/client';
import { hasPermission } from '../../domain/rbac';
import type { ModuleResource, NotificationItem, NotificationRule, PriorityLevel, RoleKey } from '../../types/domain';
import { Button, ConfirmDeleteModal, EmptyState, LoadingRows, Panel, SectionHeader, StatusText } from '../ui/Primitives';

const PRIORITY_META: Record<PriorityLevel, { label: string; tone: 'neutral' | 'accent' | 'warning' | 'danger' }> = {
  LOW: { label: 'Faible', tone: 'neutral' },
  MEDIUM: { label: 'Normale', tone: 'accent' },
  HIGH: { label: 'Élevée', tone: 'warning' },
  URGENT: { label: 'Urgente', tone: 'danger' },
};

export function NotificationsModule({
  role,
  onNavigate,
}: {
  role: RoleKey;
  onNavigate?: (module: ModuleResource) => void;
}) {
  const [tab, setTab] = useState<'inbox' | 'rules'>('inbox');
  const [filter, setFilter] = useState<'unread' | 'all' | 'urgent' | 'archived'>('unread');
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [rules, setRules] = useState<NotificationRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [savingRule, setSavingRule] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<NotificationItem | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const [deleting, setDeleting] = useState(false);

  const canManageRules = hasPermission(role, 'admin', 'manage');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [notifs, ruleList] = await Promise.all([
        apiRequest<NotificationItem[]>(`/api/notifications?includeArchived=${filter === 'archived' || filter === 'all' ? 'true' : 'false'}`),
        apiRequest<NotificationRule[]>('/api/notifications/rules'),
      ]);
      setNotifications(notifs);
      setRules(ruleList);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Erreur chargement notifications.');
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    return notifications.filter((n) => {
      if (filter === 'unread') return !n.isArchived && !n.isRead;
      if (filter === 'urgent') return !n.isArchived && (n.priority === 'URGENT' || n.priority === 'HIGH');
      if (filter === 'archived') return n.isArchived;
      return !n.isArchived;
    });
  }, [notifications, filter]);

  const handleRunChecks = async () => {
    setChecking(true);
    setFeedback('');
    try {
      const res = await apiRequest<{ created: number; scanned: number }>('/api/notifications/run-checks', { method: 'POST' });
      setFeedback(`Contrôle terminé : ${res.created} nouvelle(s) alerte(s) générée(s) sur ${res.scanned ?? 0} éléments vérifiés.`);
      await load();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Erreur contrôle automatique.');
    } finally {
      setChecking(false);
    }
  };

  const handleMarkAllRead = async () => {
    await apiRequest('/api/notifications/mark-all-read', { method: 'POST' });
    await load();
  };

  const toggleRead = async (n: NotificationItem) => {
    await apiRequest(`/api/notifications/${n.id}`, { method: 'PATCH', body: JSON.stringify({ isRead: !n.isRead }) });
    await load();
  };

  const toggleArchive = async (n: NotificationItem) => {
    await apiRequest(`/api/notifications/${n.id}`, { method: 'PATCH', body: JSON.stringify({ isArchived: !n.isArchived }) });
    await load();
  };

  const handleDeleteNotification = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await apiRequest(`/api/notifications/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      setFeedback('Notification supprimée.');
      await load();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Suppression impossible.');
    } finally {
      setDeleting(false);
    }
  };

  const updateLocalRule = (ruleKey: string, patch: Partial<NotificationRule>) => {
    setRules((prev) => prev.map((r) => (r.ruleKey === ruleKey ? { ...r, ...patch } : r)));
  };

  const saveRule = async (r: NotificationRule) => {
    setSavingRule(r.ruleKey);
    setFeedback('');
    try {
      await apiRequest(`/api/notifications/rules/${r.ruleKey}`, {
        method: 'PATCH',
        body: JSON.stringify({
          daysAhead: Number(r.daysAhead),
          priority: r.priority,
          enabled: r.enabled,
          repeatIntervalHours: Number(r.repeatIntervalHours),
        }),
      });
      setFeedback(`Règle « ${r.label} » enregistrée.`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Erreur sauvegarde règle.');
    } finally {
      setSavingRule(null);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Centre d’alertes & rappels"
        subtitle="Surveillance automatique basée sur règles métier : maintenance, contrôles techniques, assurances, contrats, CDD, stock, factures et tâches."
        action={
          <>
            <Button variant="secondary" size="sm" onClick={() => void handleRunChecks()} disabled={checking}>
              <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
              <span>{checking ? 'Analyse…' : 'Lancer le contrôle'}</span>
            </Button>
            {tab === 'inbox' && (
              <Button variant="primary" size="sm" onClick={() => void handleMarkAllRead()}>
                <CheckCheck className="h-3.5 w-3.5" />
                <span>Tout marquer lu</span>
              </Button>
            )}
          </>
        }
      />

      {feedback && (
        <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] px-4 py-2.5 text-xs text-[var(--text-primary)]">
          {feedback}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] pb-3">
        <button
          type="button"
          onClick={() => setTab('inbox')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium cursor-pointer transition-colors ${
            tab === 'inbox'
              ? 'bg-[var(--accent)] text-[var(--accent-on)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-panel)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Bell className="h-4 w-4" />
          <span>Notifications</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('rules')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium cursor-pointer transition-colors ${
            tab === 'rules'
              ? 'bg-[var(--accent)] text-[var(--accent-on)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-panel)] hover:text-[var(--text-primary)]'
          }`}
        >
          <SlidersHorizontal className="h-4 w-4" />
          <span>Règles de rappel ({rules.length})</span>
        </button>
      </div>

      {tab === 'inbox' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['unread', 'Non lues'],
                ['all', 'Toutes'],
                ['urgent', 'Urgentes & élevées'],
                ['archived', 'Archivées'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setFilter(id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors border ${
                  filter === id
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {loading ? (
            <LoadingRows count={4} />
          ) : filtered.length === 0 ? (
            <EmptyState
              title="Aucune alerte dans cette vue"
              description="Le moteur de règles vérifie automatiquement les échéances toutes les 15 minutes."
            />
          ) : (
            <div className="space-y-2.5">
              {filtered.map((n) => {
                const pm = PRIORITY_META[n.priority];
                return (
                  <Panel
                    key={n.id}
                    className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      !n.isRead ? 'border-[var(--accent)]/40' : ''
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusText label={pm.label} tone={pm.tone} />
                        <span className="text-xs text-[var(--text-muted)] font-mono-tabular">
                          {n.createdAt.slice(0, 16).replace('T', ' ')}
                        </span>
                      </div>
                      <p className={`text-sm ${n.isRead ? 'text-[var(--text-secondary)]' : 'font-semibold text-[var(--text-primary)]'}`}>
                        {n.title}
                      </p>
                      <p className="text-xs text-[var(--text-secondary)]">{n.summary}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {onNavigate && n.linkedModule && (
                        <Button size="sm" variant="secondary" onClick={() => onNavigate(n.linkedModule)}>
                          <span>Ouvrir</span>
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => void toggleRead(n)}>
                        {n.isRead ? 'Non lue' : 'Marquer lue'}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => void toggleArchive(n)} title={n.isArchived ? 'Restaurer' : 'Archiver'}>
                        <Archive className="h-3.5 w-3.5" />
                      </Button>
                      {n.isArchived && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                          title="Supprimer définitivement"
                          onClick={() => {
                            setDeleteError('');
                            setDeleteTarget(n);
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </Panel>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {rules.map((r) => (
            <Panel key={r.ruleKey} className="p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[var(--text-primary)]">{r.label}</p>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{r.description}</p>
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-[var(--text-primary)] shrink-0 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={r.enabled}
                    disabled={!canManageRules}
                    onChange={(e) => updateLocalRule(r.ruleKey, { enabled: e.target.checked })}
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                  <span>Active</span>
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-[var(--text-secondary)]">Délai d’alerte (jours)</span>
                  <input
                    type="number"
                    min="0"
                    max="365"
                    disabled={!canManageRules}
                    value={r.daysAhead}
                    onChange={(e) => updateLocalRule(r.ruleKey, { daysAhead: Number(e.target.value) })}
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-input)] px-3 py-1.5 text-sm text-[var(--text-primary)] font-mono-tabular"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-[var(--text-secondary)]">Priorité</span>
                  <select
                    disabled={!canManageRules}
                    value={r.priority}
                    onChange={(e) => updateLocalRule(r.ruleKey, { priority: e.target.value as PriorityLevel })}
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-input)] px-3 py-1.5 text-sm text-[var(--text-primary)]"
                  >
                    <option value="LOW">Faible</option>
                    <option value="MEDIUM">Normale</option>
                    <option value="HIGH">Élevée</option>
                    <option value="URGENT">Urgente</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-[var(--text-secondary)]">Rappel (heures)</span>
                  <input
                    type="number"
                    min="1"
                    max="720"
                    disabled={!canManageRules}
                    value={r.repeatIntervalHours}
                    onChange={(e) => updateLocalRule(r.ruleKey, { repeatIntervalHours: Number(e.target.value) })}
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-input)] px-3 py-1.5 text-sm text-[var(--text-primary)] font-mono-tabular"
                  />
                </label>
              </div>
              <div className="flex items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
                <span>
                  Dernière vérif. : {r.lastRunAt ? r.lastRunAt.slice(0, 16).replace('T', ' ') : 'Jamais'}
                </span>
                {canManageRules && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={savingRule === r.ruleKey}
                    onClick={() => void saveRule(r)}
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>{savingRule === r.ruleKey ? 'Sauvegarde…' : 'Enregistrer'}</span>
                  </Button>
                )}
              </div>
            </Panel>
          ))}
        </div>
      )}

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Supprimer la notification"
        itemLabel={deleteTarget?.title || ''}
        warning="Cette notification archivée sera définitivement retirée du centre d’alertes."
        error={deleteError}
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDeleteNotification}
      />
    </div>
  );
}
