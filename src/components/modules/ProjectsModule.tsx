import React, { useEffect, useState } from 'react';
import { Plus, ArrowLeft, CheckCircle2, XCircle, Clock, Trash2, Paperclip, Search, Briefcase, PlayCircle, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../../api/client';
import { PROJECT_STATUS_LABELS } from '../../i18n/strings';
import { getAllowedNextProjectStatuses } from '../../domain/workflow';
import { hasPermission } from '../../domain/rbac';
import type { Activity, LanguageCode, Partner, Project, ProjectStatus, RoleKey } from '../../types/domain';
import { EntityDocumentsDrawer } from '../EntityDocumentsDrawer';
import {
  Button,
  ConfirmDeleteModal,
  CurrencyText,
  EmptyState,
  Field,
  FilterTabs,
  LoadingRows,
  MetricTile,
  Modal,
  PageHeader,
  Panel,
  StatusText,
  inputCls,
} from '../ui/Primitives';

function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

const DETAIL_TABS = [
  { key: 'overview', label: 'Aperçu' },
  { key: 'activities', label: 'Activités' },
  { key: 'phases', label: 'Phases' },
  { key: 'quality', label: 'Qualité & Sécurité' },
  { key: 'journal', label: 'Journal de chantier' },
  { key: 'finance', label: 'Finance' },
] as const;

export function ProjectsModule({
  role,
  lang,
  initialSelectedId,
  openCreateTrigger,
  onClearTrigger,
}: {
  role: RoleKey;
  lang: LanguageCode;
  initialSelectedId?: string | null;
  openCreateTrigger?: boolean;
  onClearTrigger?: () => void;
}) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [customers, setCustomers] = useState<Partner[]>([]);
  const [selected, setSelected] = useState<Project | null>(null);
  const [tab, setTab] = useState<(typeof DETAIL_TABS)[number]['key']>('overview');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  // Create form state
  const [name, setName] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [siteAddress, setSiteAddress] = useState('');
  const [substrate, setSubstrate] = useState('Béton industriel');
  const [surfaceM2, setSurfaceM2] = useState('500');
  const [budgetDzd, setBudgetDzd] = useState('');
  const [revenueDzd, setRevenueDzd] = useState('');
  const [startDate, setStartDate] = useState(() => addDaysIso(0));
  const [dueDate, setDueDate] = useState(() => addDaysIso(30));
  const [selectedActIds, setSelectedActIds] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  // Work log state
  const [logSummary, setLogSummary] = useState('');
  const [logHours, setLogHours] = useState('8');

  // Delete state
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [docsOpen, setDocsOpen] = useState(false);

  async function loadList() {
    setLoading(true);
    try {
      const [prjs, acts, partners] = await Promise.all([
        apiRequest<Project[]>('/api/projects'),
        apiRequest<Activity[]>('/api/activities'),
        hasPermission(role, 'crm', 'view') ? apiRequest<Partner[]>('/api/partners') : Promise.resolve([]),
      ]);
      setProjects(prjs);
      setActivities(acts);
      const custs = partners.filter((p) => p.kind === 'CUSTOMER');
      setCustomers(custs);
      if (custs.length > 0 && !customerId) setCustomerId(custs[0].id);
      if (initialSelectedId) {
        await openDetail(initialSelectedId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement projets.');
    } finally {
      setLoading(false);
    }
  }

  async function openDetail(id: string) {
    try {
      const full = await apiRequest<Project>(`/api/projects/${id}`);
      setSelected(full);
      setTab('overview');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible d’ouvrir le chantier.');
    }
  }

  useEffect(() => {
    loadList();
  }, []);

  useEffect(() => {
    if (openCreateTrigger && hasPermission(role, 'projects', 'create')) {
      setCreateOpen(true);
      onClearTrigger?.();
    }
  }, [openCreateTrigger]);

  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    if (selectedActIds.length === 0) {
      setError('Sélectionnez au moins une activité industrielle.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await apiRequest<{ id: string }>('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          name,
          customerId,
          siteAddress,
          substrate,
          surfaceM2: Number(surfaceM2),
          budgetMinor: Math.round(Number(budgetDzd || 0) * 100),
          revenueMinor: Math.round(Number(revenueDzd || 0) * 100),
          startDate,
          dueDate,
          activityIds: selectedActIds,
          notes,
        }),
      });
      setCreateOpen(false);
      setName('');
      setSiteAddress('');
      setSelectedActIds([]);
      await loadList();
      await openDetail(res.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur création chantier.');
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusChange(projectId: string, nextStatus: ProjectStatus) {
    try {
      await apiRequest(`/api/projects/${projectId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await openDetail(projectId);
      const list = await apiRequest<Project[]>('/api/projects');
      setProjects(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transition refusée.');
    }
  }

  async function handlePhaseUpdate(phaseId: string, progressPercent: number) {
    if (!selected) return;
    try {
      await apiRequest(`/api/projects/${selected.id}/phases/${phaseId}`, {
        method: 'PATCH',
        body: JSON.stringify({ progressPercent }),
      });

      // Refresh the selected project in place. openDetail() intentionally resets
      // the active tab to "overview", which would interrupt consecutive phase edits.
      const refreshed = await apiRequest<Project>(`/api/projects/${selected.id}`);
      setSelected(refreshed);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de mettre à jour la phase.');
    }
  }

  async function handleInspectionUpdate(inspId: string, status: 'PASS' | 'FAIL' | 'PENDING') {
    if (!selected) return;
    await apiRequest(`/api/projects/${selected.id}/inspections/${inspId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await openDetail(selected.id);
  }

  async function handleAddWorkLog(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !logSummary.trim()) return;
    await apiRequest(`/api/projects/${selected.id}/work-logs`, {
      method: 'POST',
      body: JSON.stringify({
        summary: logSummary,
        hoursWorked: Number(logHours || 0),
        logDate: new Date().toISOString().slice(0, 10),
      }),
    });
    setLogSummary('');
    await openDetail(selected.id);
  }

  async function handleDeleteProject() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await apiRequest(`/api/projects/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      if (selected?.id === deleteTarget.id) setSelected(null);
      await loadList();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Impossible de supprimer ce chantier.');
    } finally {
      setDeleting(false);
    }
  }

  const tone = (s: ProjectStatus) =>
    s === 'COMPLETED' ? 'success' : s === 'QUALITY_CHECK' ? 'warning' : s === 'IN_PROGRESS' ? 'accent' : 'neutral';

  if (loading) return <LoadingRows count={5} />;

  // --- PROJECT DETAIL VIEW (Spec 2.6 & 3.2) ---
  if (selected) {
    const canEdit = hasPermission(role, 'projects', 'edit');
    const nextStatuses = getAllowedNextProjectStatuses(selected.status);
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Button variant="ghost" size="sm" onClick={() => setSelected(null)}>
              <ArrowLeft className="h-4 w-4" />
              <span>Retour</span>
            </Button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 text-xs text-[var(--text-secondary)]">
                <span className="font-mono-tabular">{selected.reference}</span>
                <span>·</span>
                <span>{selected.customerName}</span>
                <span>·</span>
                <span>{selected.surfaceM2} m²</span>
              </div>
              <h2 className="truncate font-display text-xl font-semibold text-[var(--text-primary)]">
                {selected.name}
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <StatusText label={PROJECT_STATUS_LABELS[lang][selected.status]} tone={tone(selected.status)} />
            {hasPermission(role, 'documents', 'view') && (
              <Button variant="secondary" size="sm" onClick={() => setDocsOpen(true)}>
                <Paperclip className="h-3.5 w-3.5" />
                <span>Documents</span>
              </Button>
            )}
            {canEdit && nextStatuses.length > 0 && (
              <select
                aria-label="Changer le statut du chantier"
                value=""
                onChange={(e) => {
                  if (e.target.value) handleStatusChange(selected.id, e.target.value as ProjectStatus);
                }}
                className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] px-3 py-1.5 text-xs text-[var(--text-primary)] cursor-pointer"
              >
                <option value="">Passer vers…</option>
                {nextStatuses.map((st) => (
                  <option key={st} value={st}>
                    {PROJECT_STATUS_LABELS[lang][st]}
                  </option>
                ))}
              </select>
            )}
            {hasPermission(role, 'projects', 'delete') && (
              <Button
                variant="danger"
                size="sm"
                onClick={() => {
                  setDeleteError('');
                  setDeleteTarget(selected);
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Supprimer</span>
              </Button>
            )}
          </div>
        </div>

        {/* Detail Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto border-b border-[var(--border-subtle)] pb-2">
          {DETAIL_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`rounded-lg px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                tab === t.key
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'overview' && (
          <div className="grid gap-6 lg:grid-cols-12">
            <Panel className="lg:col-span-7 p-6 space-y-5">
              {selected.coverImage && (
                <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)]">
                  <img
                    src={selected.coverImage}
                    alt={selected.name}
                    referrerPolicy="no-referrer"
                    className="h-56 w-full object-cover"
                  />
                </div>
              )}
              <div className="grid gap-4 sm:grid-cols-2 text-sm">
                <div>
                  <p className="text-xs text-[var(--text-secondary)]">Site d’intervention</p>
                  <p className="mt-0.5 font-medium text-[var(--text-primary)]">{selected.siteAddress}</p>
                </div>
                <div>
                  <p className="text-xs text-[var(--text-secondary)]">Support / Substrat</p>
                  <p className="mt-0.5 font-medium text-[var(--text-primary)]">
                    {selected.substrate} · {selected.surfaceM2} m²
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[var(--text-secondary)]">Chef de projet</p>
                  <p className="mt-0.5 font-medium text-[var(--text-primary)]">{selected.managerName}</p>
                </div>
                <div>
                  <p className="text-xs text-[var(--text-secondary)]">Calendrier</p>
                  <p className="mt-0.5 font-mono-tabular text-[var(--text-primary)]">
                    {selected.startDate} → {selected.dueDate}
                  </p>
                </div>
              </div>
              {selected.notes && (
                <div className="border-t border-[var(--border-subtle)] pt-4">
                  <p className="text-xs font-medium text-[var(--text-secondary)]">Observations</p>
                  <p className="mt-1 text-sm leading-relaxed text-[var(--text-primary)]">{selected.notes}</p>
                </div>
              )}
            </Panel>

            <Panel className="lg:col-span-5 p-6 space-y-5">
              <div>
                <p className="text-xs text-[var(--text-secondary)]">Progression globale</p>
                <div className="mt-2 flex items-baseline justify-between">
                  <span className="font-display text-3xl font-semibold tabular-nums text-[var(--text-primary)]">
                    {selected.progressPercent}%
                  </span>
                  <span className="text-xs text-[var(--text-secondary)]">
                    {selected.activities.length} activité(s)
                  </span>
                </div>
                <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[var(--bg-input)]">
                  <div
                    className="h-full rounded-full bg-[var(--accent)] transition-all"
                    style={{ width: `${selected.progressPercent}%` }}
                  />
                </div>
              </div>
              <div className="border-t border-[var(--border-subtle)] pt-4 space-y-3">
                <p className="text-xs font-medium text-[var(--text-secondary)]">Séquence des activités</p>
                {selected.activities.map((a) => (
                  <div key={a.id} className="flex items-center justify-between text-sm">
                    <span className="text-[var(--text-primary)]">
                      {a.sequenceOrder}. {a.displayName}
                    </span>
                    <span className="font-mono-tabular text-xs text-[var(--text-secondary)]">
                      {a.allocationPercent}% · {a.surfaceM2} m²
                    </span>
                  </div>
                ))}
              </div>
            </Panel>
          </div>
        )}

        {tab === 'activities' && (
          <Panel className="p-6">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
                  <th className="py-2.5 pr-4 font-medium">Ordre</th>
                  <th className="py-2.5 pr-4 font-medium">Activité</th>
                  <th className="py-2.5 pr-4 font-medium">Surface</th>
                  <th className="py-2.5 pr-4 font-medium">Allocation</th>
                  <th className="py-2.5 text-right font-medium">Coût estimé</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {selected.activities.map((a) => (
                  <tr key={a.id}>
                    <td className="py-3 pr-4 font-mono-tabular text-xs">{a.sequenceOrder}</td>
                    <td className="py-3 pr-4 font-medium text-[var(--text-primary)]">{a.displayName}</td>
                    <td className="py-3 pr-4 font-mono-tabular text-xs">{a.surfaceM2} m²</td>
                    <td className="py-3 pr-4 font-mono-tabular text-xs">{a.allocationPercent}%</td>
                    <td className="py-3 text-right">
                      {selected.budgetMinor > 0 ? <CurrencyText minorUnits={a.estimatedCostMinor} className="text-xs" /> : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        )}

        {tab === 'phases' && (
          <Panel className="p-6 space-y-4">
            {(selected.phases || []).map((ph) => (
              <div
                key={ph.id}
                className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-4 last:border-b-0 last:pb-0"
              >
                <div className="min-w-0">
                  <p className="font-medium text-sm text-[var(--text-primary)]">
                    {ph.sequenceOrder}. {ph.title}
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {ph.startDate || '—'} → {ph.endDate || '—'}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    disabled={!canEdit}
                    value={ph.progressPercent}
                    onChange={(e) => handlePhaseUpdate(ph.id, Number(e.target.value))}
                    className="w-32 accent-[var(--accent)]"
                    aria-label={`Avancement ${ph.title}`}
                  />
                  <span className="font-mono-tabular text-xs w-10 text-right">{ph.progressPercent}%</span>
                </div>
              </div>
            ))}
          </Panel>
        )}

        {tab === 'quality' && (
          <Panel className="p-6 space-y-4">
            <p className="text-xs text-[var(--text-secondary)]">
              Points de contrôle chantier. Référez-vous systématiquement à la fiche technique et de données de sécurité du fabricant.
            </p>
            <div className="divide-y divide-[var(--border-subtle)]">
              {(selected.inspections || []).map((ins) => (
                <div key={ins.id} className="flex flex-wrap items-center justify-between gap-4 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[var(--text-primary)]">{ins.label}</p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {ins.category} {ins.checkedAt ? `· Vérifié le ${ins.checkedAt} par ${ins.inspectorName}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant={ins.status === 'PASS' ? 'primary' : 'secondary'}
                      disabled={!canEdit}
                      onClick={() => handleInspectionUpdate(ins.id, 'PASS')}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Conforme</span>
                    </Button>
                    <Button
                      size="sm"
                      variant={ins.status === 'FAIL' ? 'danger' : 'ghost'}
                      disabled={!canEdit}
                      onClick={() => handleInspectionUpdate(ins.id, 'FAIL')}
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      <span>Écart</span>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </Panel>
        )}

        {tab === 'journal' && (
          <div className="space-y-6">
            {canEdit && (
              <Panel className="p-5">
                <form onSubmit={handleAddWorkLog} className="grid gap-3 sm:grid-cols-12 items-end">
                  <div className="sm:col-span-8">
                    <Field label="Nouvelle entrée de journal de chantier">
                      <input
                        value={logSummary}
                        onChange={(e) => setLogSummary(e.target.value)}
                        required
                        placeholder="Ex. Application couche primaire sur zone Est, hygrométrie 52%…"
                        className={inputCls}
                      />
                    </Field>
                  </div>
                  <div className="sm:col-span-2">
                    <Field label="Heures">
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        value={logHours}
                        onChange={(e) => setLogHours(e.target.value)}
                        className={inputCls}
                      />
                    </Field>
                  </div>
                  <div className="sm:col-span-2">
                    <Button type="submit" variant="primary" className="w-full">
                      Ajouter
                    </Button>
                  </div>
                </form>
              </Panel>
            )}
            <Panel className="p-6 divide-y divide-[var(--border-subtle)]">
              {(selected.workLogs || []).length === 0 ? (
                <p className="text-sm text-[var(--text-secondary)]">Aucune entrée enregistrée pour ce chantier.</p>
              ) : (
                (selected.workLogs || []).map((w) => (
                  <div key={w.id} className="py-3 space-y-1">
                    <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                      <span>{w.authorName} · {w.logDate}</span>
                      <span className="inline-flex items-center gap-1 font-mono-tabular">
                        <Clock className="h-3.5 w-3.5" /> {w.hoursWorked} h
                      </span>
                    </div>
                    <p className="text-sm text-[var(--text-primary)]">{w.summary}</p>
                  </div>
                ))
              )}
            </Panel>
          </div>
        )}

        {tab === 'finance' && (
          <Panel className="p-6 grid gap-6 sm:grid-cols-3">
            {selected.revenueMinor > 0 || selected.budgetMinor > 0 ? (
              <>
                <div>
                  <p className="text-xs text-[var(--text-secondary)]">Budget prévu</p>
                  <CurrencyText minorUnits={selected.budgetMinor} className="mt-1 block text-xl font-semibold" />
                </div>
                <div>
                  <p className="text-xs text-[var(--text-secondary)]">Coût réel engagé</p>
                  <CurrencyText minorUnits={selected.actualCostMinor} className="mt-1 block text-xl font-semibold text-[var(--warning)]" />
                </div>
                <div>
                  <p className="text-xs text-[var(--text-secondary)]">Chiffre d’affaires HT</p>
                  <CurrencyText minorUnits={selected.revenueMinor} className="mt-1 block text-xl font-semibold text-[var(--success)]" />
                </div>
              </>
            ) : (
              <p className="sm:col-span-3 text-sm text-[var(--text-secondary)]">
                Les données financières détaillées sont réservées aux rôles autorisés.
              </p>
            )}
          </Panel>
        )}

        <ConfirmDeleteModal
          open={Boolean(deleteTarget)}
          title={`Supprimer : ${deleteTarget?.reference || ''}`}
          itemLabel={deleteTarget ? `${deleteTarget.name} (${deleteTarget.reference})` : ''}
          warning="Les phases, activités associées, contrôles qualité et entrées du journal de ce chantier seront également supprimés."
          error={deleteError}
          loading={deleting}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={handleDeleteProject}
        />

        <EntityDocumentsDrawer
          open={docsOpen}
          onClose={() => setDocsOpen(false)}
          linkedType="PROJECT"
          linkedId={selected.id}
          linkedLabel={`${selected.reference} — ${selected.name}`}
          canEdit={hasPermission(role, 'documents', 'create')}
          defaultCategory="SITE_PHOTO"
        />
      </div>
    );
  }

  // --- PROJECTS LIST VIEW ---
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filtered = projects.filter((p) => {
    const matchesStatus = statusFilter === 'ALL' || p.status === statusFilter;
    if (!matchesStatus) return false;
    if (!normalizedQuery) return true;
    return (
      p.name.toLowerCase().includes(normalizedQuery) ||
      p.reference.toLowerCase().includes(normalizedQuery) ||
      (p.customerName || '').toLowerCase().includes(normalizedQuery) ||
      (p.siteAddress || '').toLowerCase().includes(normalizedQuery)
    );
  });

  const inProgressCount = projects.filter((p) => p.status === 'IN_PROGRESS').length;
  const qcCount = projects.filter((p) => p.status === 'QUALITY_CHECK').length;
  const completedCount = projects.filter((p) => p.status === 'COMPLETED').length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Projets & Chantiers"
        subtitle="Chantiers multi-activités (Résine, Époxy, Sablage, Peinture industrielle, Ponçage et activités personnalisées)."
        action={
          hasPermission(role, 'projects', 'create') && (
            <Button variant="primary" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              <span>Nouveau chantier</span>
            </Button>
          )
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricTile label="Total chantiers" value={projects.length} Icon={Briefcase} />
        <MetricTile label="En cours" value={inProgressCount} tone="accent" Icon={PlayCircle} />
        <MetricTile label="Contrôle qualité" value={qcCount} tone={qcCount > 0 ? 'warning' : 'default'} Icon={ShieldCheck} />
        <MetricTile label="Terminés" value={completedCount} tone="success" Icon={CheckCircle2} />
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-[var(--danger)]/40 bg-[var(--danger-soft)] px-4 py-3 text-xs text-[var(--danger)]">
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <FilterTabs
          items={[
            { key: 'ALL', label: 'Tous', count: projects.length },
            { key: 'IN_PROGRESS', label: 'En cours', count: inProgressCount },
            { key: 'QUALITY_CHECK', label: 'Contrôle qualité', count: qcCount },
            { key: 'PLANNED', label: 'Planifiés', count: projects.filter((p) => p.status === 'PLANNED').length },
            { key: 'APPROVED', label: 'Approuvés', count: projects.filter((p) => p.status === 'APPROVED').length },
            { key: 'COMPLETED', label: 'Terminés', count: completedCount },
          ]}
          active={statusFilter}
          onChange={setStatusFilter}
        />
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Rechercher un chantier…"
            aria-label="Rechercher un chantier"
            className={`${inputCls} pl-9 py-2 text-xs`}
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title={projects.length === 0 ? 'Aucun chantier enregistré' : 'Aucun chantier dans ce filtre'}
          description={
            projects.length === 0
              ? 'Créez votre premier chantier multi-activités pour démarrer le suivi d’avancement, de qualité et de rentabilité.'
              : 'Modifiez votre recherche ou changez de filtre de statut.'
          }
          action={
            projects.length === 0 && hasPermission(role, 'projects', 'create') ? (
              <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
                <Plus className="h-3.5 w-3.5" />
                <span>Nouveau chantier</span>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {filtered.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => openDetail(p.id)}
              className="group overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] text-left transition-colors hover:border-[var(--accent-hover)] cursor-pointer flex flex-col"
            >
              {p.coverImage && (
                <div className="relative h-40 w-full overflow-hidden bg-[var(--bg-nav)]">
                  <img
                    src={p.coverImage}
                    alt={p.name}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0A080A]/85 via-transparent to-transparent" />
                  <span className="absolute bottom-3 left-4 font-mono-tabular text-xs font-medium text-[#F5EFF1]">
                    {p.reference} · {p.surfaceM2} m²
                  </span>
                </div>
              )}
              <div className="flex flex-1 flex-col justify-between p-5 space-y-4">
                <div className="space-y-1.5">
                  <h3 className="font-display text-base font-semibold text-[var(--text-primary)]">
                    {p.name}
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {p.customerName} · {p.activities.map((a) => a.displayName).join(' → ')}
                  </p>
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <StatusText label={PROJECT_STATUS_LABELS[lang][p.status]} tone={tone(p.status)} />
                    <span className="font-mono-tabular text-[var(--text-primary)]">{p.progressPercent}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-input)]">
                    <div
                      className="h-full rounded-full bg-[var(--accent)]"
                      style={{ width: `${p.progressPercent}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs text-[var(--text-muted)] pt-1">
                    <span>Échéance {p.dueDate}</span>
                    {p.revenueMinor > 0 && <CurrencyText minorUnits={p.revenueMinor} />}
                  </div>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Create Multi-Activity Project Modal */}
      <Modal open={createOpen} title="Nouveau chantier multi-activités" onClose={() => setCreateOpen(false)} wide>
        <form onSubmit={handleCreateProject} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nom du chantier">
              <input required value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="Ex. Rénovation dalle usine Oran" />
            </Field>
            <Field label="Client">
              <select required value={customerId} onChange={(e) => setCustomerId(e.target.value)} className={inputCls}>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Adresse du site">
              <input required value={siteAddress} onChange={(e) => setSiteAddress(e.target.value)} className={inputCls} placeholder="Zone industrielle, bâtiment…" />
            </Field>
            <Field label="Support / Substrat">
              <input required value={substrate} onChange={(e) => setSubstrate(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Surface mesurée (m²)">
              <input type="number" min="1" step="0.5" required value={surfaceM2} onChange={(e) => setSurfaceM2(e.target.value)} className={inputCls} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Début">
                <input type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputCls} />
              </Field>
              <Field label="Échéance">
                <input type="date" required value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={inputCls} />
              </Field>
            </div>
            <Field label="Budget estimé (DA)">
              <input type="number" min="0" value={budgetDzd} onChange={(e) => setBudgetDzd(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Montant contrat HT (DA)">
              <input type="number" min="0" value={revenueDzd} onChange={(e) => setRevenueDzd(e.target.value)} className={inputCls} />
            </Field>
          </div>

          <div className="space-y-2">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              Activités industrielles (ordre de sélection = séquence chantier)
            </span>
            <div className="flex flex-wrap gap-2">
              {activities
                .filter((a) => a.isActive && !a.isArchived)
                .map((act) => {
                  const active = selectedActIds.includes(act.id);
                  return (
                    <button
                      key={act.id}
                      type="button"
                      onClick={() =>
                        setSelectedActIds((prev) =>
                          prev.includes(act.id) ? prev.filter((x) => x !== act.id) : [...prev, act.id]
                        )
                      }
                      className={`rounded-xl border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                          : 'border-[var(--border-strong)] bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {active ? `${selectedActIds.indexOf(act.id) + 1}. ` : ''}
                      {act.displayName}
                    </button>
                  );
                })}
            </div>
          </div>

          <Field label="Notes et consignes">
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} />
          </Field>

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>Annuler</Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? 'Enregistrement…' : 'Créer le chantier'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
