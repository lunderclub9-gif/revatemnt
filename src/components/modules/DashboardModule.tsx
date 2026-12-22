import React, { useEffect, useState } from 'react';
import {
  BarChart,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
  Legend,
} from 'recharts';
import {
  ArrowRight,
  CalendarDays,
  AlertTriangle,
  Briefcase,
  Receipt,
  Wallet,
  ShieldCheck,
  CheckSquare,
  Boxes,
  Plus,
  SlidersHorizontal,
  ArrowUp,
  ArrowDown,
  Bell,
  Clock,
  FileSignature,
} from 'lucide-react';
import { apiRequest } from '../../api/client';
import { formatMoney } from '../../domain/finance';
import { hasPermission } from '../../domain/rbac';
import { PROJECT_STATUS_LABELS, TASK_STATUS_LABELS } from '../../i18n/strings';
import type { LanguageCode, ModuleResource, Project, ProjectStatus, RoleKey, TaskStatus } from '../../types/domain';
import type { ContextSelection } from '../ContextPanel';
import {
  Button,
  CurrencyText,
  LoadingRows,
  MetricTile,
  Panel,
  SectionHeader,
  StatusText,
} from '../ui/Primitives';

interface WidgetPref {
  id: string;
  label: string;
  visible: boolean;
  order: number;
}

interface DashboardData {
  companyName: string;
  currency: string;
  showFinance: boolean;
  kpis: {
    activeProjects: number;
    delayedProjects: number;
    openTasks: number;
    myOpenTasks: number;
    pendingApprovals: number;
    lowStockCount: number;
    revenueMinor: number;
    unpaidInvoicesMinor: number;
    overdueInvoicesCount: number;
    expensesMinor: number;
    cashBalanceMinor: number;
  };
  alertsSummary?: {
    unreadNotifications: number;
    maintenanceDue: number;
    inspectionDue: number;
    insuranceDue: number;
    contractsExpiring: number;
    hrExpiring: number;
    documentsExpiring: number;
    stockLow: number;
    totalCritical: number;
  };
  upcomingDeadlines?: Array<{
    id: string;
    category: string;
    module: ModuleResource;
    title: string;
    dueDate: string;
    daysLeft: number;
    severity: 'OVERDUE' | 'URGENT' | 'SOON';
  }>;
  monthlyCashflow?: Array<{
    key: string;
    month: string;
    revenueMinor: number;
    expensesMinor: number;
  }>;
  projects: Project[];
  unpaidInvoices: Array<{
    id: string;
    number: string;
    dueDate: string;
    status: string;
    remainingMinor: number;
    customerName: string;
  }>;
  upcomingEvents: Array<{
    id: string;
    title: string;
    startAt: string;
    location: string;
    projectName: string | null;
  }>;
  priorityTasks: Array<{
    id: string;
    title: string;
    projectName: string | null;
    assigneeName: string;
    priority: string;
    status: TaskStatus;
    dueDate: string;
  }>;
  recentAudit: Array<{
    id: string;
    actorName: string;
    action: string;
    summary: string;
    createdAt: string;
  }>;
}

const DEFAULT_WIDGETS: WidgetPref[] = [
  { id: 'kpis', label: 'Indicateurs clés', visible: true, order: 0 },
  { id: 'alerts', label: 'Échéances & alertes automatiques', visible: true, order: 1 },
  { id: 'cashflow', label: 'Flux de trésorerie mensuel', visible: true, order: 2 },
  { id: 'projects', label: 'Avancement des chantiers', visible: true, order: 3 },
  { id: 'tasks', label: 'Tâches prioritaires', visible: true, order: 4 },
  { id: 'finance', label: 'Factures à encaisser', visible: true, order: 5 },
  { id: 'events', label: 'Agenda à venir', visible: true, order: 6 },
  { id: 'audit', label: 'Journal d’activité récent', visible: true, order: 7 },
];

export function DashboardModule({
  userFirstName,
  role,
  lang,
  onNavigate,
  onQuickAction,
  onSelectContext,
}: {
  userFirstName: string;
  role: RoleKey;
  lang: LanguageCode;
  onNavigate: (module: ModuleResource, recordId?: string) => void;
  onQuickAction: (module: ModuleResource, action: string) => void;
  onSelectContext: (sel: ContextSelection) => void;
}) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [widgets, setWidgets] = useState<WidgetPref[]>(DEFAULT_WIDGETS);
  const [customizing, setCustomizing] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      apiRequest<DashboardData>('/api/dashboard'),
      apiRequest<{ dashboardWidgets: WidgetPref[] }>('/api/preferences').catch(() => ({ dashboardWidgets: DEFAULT_WIDGETS })),
    ])
      .then(([dash, prefs]) => {
        if (!active) return;
        setData(dash);
        if (prefs.dashboardWidgets?.length) {
          setWidgets([...prefs.dashboardWidgets].sort((a, b) => a.order - b.order));
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Erreur de chargement.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const persistWidgets = async (next: WidgetPref[]) => {
    const normalized = next.map((w, idx) => ({ ...w, order: idx }));
    setWidgets(normalized);
    setSavingPrefs(true);
    try {
      await apiRequest('/api/preferences', {
        method: 'PUT',
        body: JSON.stringify({ dashboardWidgets: normalized }),
      });
    } catch {
      // ignore transient network failure; local state remains visible
    } finally {
      setSavingPrefs(false);
    }
  };

  const toggleWidget = (id: string) => {
    void persistWidgets(widgets.map((w) => (w.id === id ? { ...w, visible: !w.visible } : w)));
  };

  const moveWidget = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= widgets.length) return;
    const copy = [...widgets];
    const tmp = copy[idx];
    copy[idx] = copy[target];
    copy[target] = tmp;
    void persistWidgets(copy);
  };

  if (loading) return <LoadingRows count={6} />;
  if (error || !data) {
    return (
      <Panel className="p-6 text-sm text-[var(--danger)]">
        {error || 'Impossible de charger le tableau de bord.'}
      </Panel>
    );
  }

  const chartData = data.projects.map((p) => ({
    name: p.reference,
    progress: p.progressPercent,
    fullName: p.name,
  }));

  const cashflowData = (data.monthlyCashflow || []).map((m) => ({
    month: m.month,
    Revenus: Math.round(m.revenueMinor / 100),
    Dépenses: Math.round(m.expensesMinor / 100),
  }));

  const statusTone = (s: ProjectStatus) =>
    s === 'COMPLETED' ? 'success' : s === 'QUALITY_CHECK' ? 'warning' : s === 'IN_PROGRESS' ? 'accent' : 'neutral';

  const visibleWidgets = widgets.filter((w) => w.visible).sort((a, b) => a.order - b.order);

  const renderWidget = (id: string) => {
    switch (id) {
      case 'kpis':
        return (
          <div key="kpis" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricTile
              label="Chantiers actifs"
              value={data.kpis.activeProjects}
              Icon={Briefcase}
              meta={data.kpis.delayedProjects > 0 ? `${data.kpis.delayedProjects} en retard` : 'Calendrier respecté'}
              tone={data.kpis.delayedProjects > 0 ? 'warning' : 'accent'}
              onClick={() => onNavigate('projects')}
            />
            {data.showFinance ? (
              <MetricTile
                label="Créances clients (TTC)"
                value={formatMoney(data.kpis.unpaidInvoicesMinor, data.currency)}
                Icon={Receipt}
                meta={data.kpis.overdueInvoicesCount > 0 ? `${data.kpis.overdueInvoicesCount} facture(s) échue(s)` : 'Aucune échéance dépassée'}
                tone={data.kpis.overdueInvoicesCount > 0 ? 'danger' : 'default'}
                onClick={() => onNavigate('finance')}
              />
            ) : (
              <MetricTile
                label="Mes tâches ouvertes"
                value={data.kpis.myOpenTasks}
                Icon={CheckSquare}
                meta={`${data.kpis.openTasks} au total dans l’équipe`}
                tone="accent"
                onClick={() => onNavigate('planning')}
              />
            )}
            {data.showFinance ? (
              <MetricTile
                label="Trésorerie disponible"
                value={formatMoney(data.kpis.cashBalanceMinor, data.currency)}
                Icon={Wallet}
                meta={`Dépenses engagées : ${formatMoney(data.kpis.expensesMinor, data.currency)}`}
                tone="success"
                onClick={() => onNavigate('finance')}
              />
            ) : (
              <MetricTile
                label="Alertes stock"
                value={data.kpis.lowStockCount}
                Icon={Boxes}
                meta="Produits sous seuil minimum"
                tone={data.kpis.lowStockCount > 0 ? 'warning' : 'success'}
                onClick={() => onNavigate('stock')}
              />
            )}
            <MetricTile
              label="Alertes & approbations"
              value={(data.alertsSummary?.totalCritical || 0) + data.kpis.pendingApprovals}
              Icon={ShieldCheck}
              meta={`${data.alertsSummary?.unreadNotifications || 0} notif. non lue(s) · ${data.kpis.pendingApprovals} approbation(s)`}
              tone={(data.alertsSummary?.totalCritical || 0) > 0 || data.kpis.pendingApprovals > 0 ? 'warning' : 'default'}
              onClick={() => onNavigate((data.alertsSummary?.unreadNotifications || 0) > 0 ? 'notifications' : 'approvals')}
            />
          </div>
        );

      case 'alerts': {
        const s = data.alertsSummary;
        const deadlines = data.upcomingDeadlines || [];
        return (
          <Panel key="alerts" className="p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Bell className="h-4 w-4 text-[var(--accent-text)]" />
                <div>
                  <h3 className="font-display text-base font-semibold text-[var(--text-primary)]">
                    Échéances & alertes automatiques
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Surveillance active : {s?.maintenanceDue || 0} maintenance · {s?.inspectionDue || 0} contrôle tech. · {s?.insuranceDue || 0} assurance · {s?.contractsExpiring || 0} contrat · {s?.hrExpiring || 0} CDD · {s?.documentsExpiring || 0} doc.
                  </p>
                </div>
              </div>
              <Button size="sm" variant="secondary" onClick={() => onNavigate('notifications')}>
                <span>Centre d’alertes</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
            {deadlines.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)] py-2">Aucune échéance critique dans les 30 à 45 prochains jours.</p>
            ) : (
              <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                {deadlines.slice(0, 6).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => onNavigate(d.module)}
                    className="flex flex-col items-start justify-between gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)]/60 p-3.5 text-left hover:border-[var(--accent)]/60 transition-colors cursor-pointer"
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-[var(--text-secondary)]">{d.category}</span>
                      <StatusText
                        label={d.daysLeft < 0 ? `${Math.abs(d.daysLeft)} j retard` : `J-${d.daysLeft}`}
                        tone={d.severity === 'OVERDUE' ? 'danger' : d.severity === 'URGENT' ? 'warning' : 'accent'}
                      />
                    </div>
                    <p className="text-xs font-semibold text-[var(--text-primary)] line-clamp-1">{d.title}</p>
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono-tabular text-[var(--text-muted)]">
                      <Clock className="h-3 w-3" />
                      {d.dueDate}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </Panel>
        );
      }

      case 'cashflow':
        if (!data.showFinance) return null;
        return (
          <Panel key="cashflow" className="p-6 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-base font-semibold text-[var(--text-primary)]">
                  Revenus vs Dépenses (6 derniers mois)
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">Montants TTC réels en DZD</p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => onNavigate('reports')}>
                <span>Rapports complets</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={cashflowData} margin={{ top: 8, right: 12, left: -6, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--chart-grid)" />
                  <XAxis dataKey="month" tick={{ fill: 'var(--chart-tick)', fontSize: 12 }} axisLine={{ stroke: 'var(--chart-grid)' }} tickLine={false} />
                  <YAxis tickFormatter={(v) => `${Math.round(v / 1000)}k`} tick={{ fill: 'var(--chart-tick)', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{ backgroundColor: 'var(--tooltip-bg)', border: '1px solid var(--tooltip-border)', borderRadius: 12, color: 'var(--tooltip-text)', fontSize: 12 }}
                    formatter={(v: unknown) => [`${Number(v).toLocaleString('fr-FR')} DA`, '']}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="Revenus" fill="var(--accent)" radius={[6, 6, 0, 0]} maxBarSize={34} />
                  <Bar dataKey="Dépenses" fill="var(--warning)" radius={[6, 6, 0, 0]} maxBarSize={34} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Panel>
        );

      case 'projects':
        return (
          <Panel key="projects" className="p-6 space-y-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-base font-semibold text-[var(--text-primary)]">Avancement des chantiers</h3>
                <p className="text-xs text-[var(--text-secondary)]">Progression calculée depuis les phases réelles enregistrées</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('projects')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-text)] hover:underline cursor-pointer"
              >
                <span>Tous les chantiers</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--chart-grid)" />
                  <XAxis dataKey="name" tick={{ fill: 'var(--chart-tick)', fontSize: 12 }} axisLine={{ stroke: 'var(--chart-grid)' }} tickLine={false} />
                  <YAxis domain={[0, 100]} tickFormatter={(v) => `${v}%`} tick={{ fill: 'var(--chart-tick)', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <Tooltip
                    cursor={{ fill: 'var(--accent-soft)' }}
                    contentStyle={{ backgroundColor: 'var(--tooltip-bg)', border: '1px solid var(--tooltip-border)', borderRadius: 12, color: 'var(--tooltip-text)', fontSize: 12 }}
                    formatter={(value: unknown) => [`${String(value)}%`, 'Avancement']}
                  />
                  <Bar dataKey="progress" radius={[8, 8, 0, 0]} maxBarSize={48}>
                    {chartData.map((entry, idx) => (
                      <Cell key={entry.name} fill={entry.progress >= 80 ? 'var(--success)' : idx % 2 === 0 ? 'var(--accent)' : '#60A5FA'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
              {data.projects.slice(0, 4).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() =>
                    onSelectContext({
                      module: 'projects',
                      id: p.id,
                      title: p.name,
                      subtitle: `${p.reference} · ${p.customerName}`,
                      image: p.coverImage,
                      meta: [
                        { label: 'Activités', value: p.activities.map((a) => a.displayName).join(', ') },
                        { label: 'Responsable', value: p.managerName },
                        { label: 'Site', value: p.siteAddress },
                        { label: 'Échéance', value: p.dueDate },
                      ],
                      notes: p.notes,
                      onOpenFull: () => onNavigate('projects', p.id),
                    })
                  }
                  className="flex w-full items-center justify-between gap-4 py-3 text-left transition-colors hover:bg-[var(--bg-panel-elevated)]/60 px-2 rounded-lg cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-[var(--text-primary)]">{p.name}</p>
                    <p className="truncate text-xs text-[var(--text-secondary)]">
                      {p.reference} · {p.customerName} · {p.activities.map((a) => a.displayName).join(' / ')}
                    </p>
                  </div>
                  <div className="flex items-center gap-4 shrink-0">
                    <StatusText label={PROJECT_STATUS_LABELS[lang][p.status]} tone={statusTone(p.status)} />
                    <span className="font-mono-tabular text-xs font-medium text-[var(--text-primary)] w-10 text-right">{p.progressPercent}%</span>
                  </div>
                </button>
              ))}
            </div>
          </Panel>
        );

      case 'finance':
        if (!data.showFinance) return null;
        return (
          <Panel key="finance" className="p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-semibold text-[var(--text-primary)]">Factures à encaisser</h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Chiffre d’affaires facturé : <CurrencyText minorUnits={data.kpis.revenueMinor} />
                </p>
              </div>
              <button type="button" onClick={() => onNavigate('finance')} className="text-xs font-medium text-[var(--accent-text)] hover:underline cursor-pointer">
                Finance
              </button>
            </div>
            <div className="divide-y divide-[var(--border-subtle)]">
              {data.unpaidInvoices.length === 0 ? (
                <p className="py-4 text-sm text-[var(--text-secondary)]">Aucune facture impayée.</p>
              ) : (
                data.unpaidInvoices.map((inv) => (
                  <div key={inv.id} className="flex items-center justify-between gap-4 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[var(--text-primary)]">{inv.number} · {inv.customerName}</p>
                      <p className="text-xs text-[var(--text-secondary)] flex items-center gap-1.5">
                        {inv.status === 'OVERDUE' && <AlertTriangle className="h-3.5 w-3.5 text-[var(--danger)]" />}
                        <span>Échéance {inv.dueDate}</span>
                      </p>
                    </div>
                    <CurrencyText
                      minorUnits={inv.remainingMinor}
                      className={`text-sm font-semibold shrink-0 ${inv.status === 'OVERDUE' ? 'text-[var(--danger)]' : 'text-[var(--text-primary)]'}`}
                    />
                  </div>
                ))
              )}
            </div>
          </Panel>
        );

      case 'events':
        return (
          <Panel key="events" className="p-6 space-y-3">
            <div className="flex items-center justify-between">
              <p className="flex items-center gap-2 font-display text-base font-semibold text-[var(--text-primary)]">
                <CalendarDays className="h-4 w-4 text-[var(--accent-text)]" />
                <span>Agenda à venir</span>
              </p>
              <button type="button" onClick={() => onNavigate('calendar')} className="text-xs font-medium text-[var(--accent-text)] hover:underline cursor-pointer">
                Calendrier
              </button>
            </div>
            {data.upcomingEvents.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)]">Aucun événement à venir.</p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {data.upcomingEvents.map((ev) => (
                  <div key={ev.id} className="flex items-start justify-between gap-3 py-2.5 text-xs">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-[var(--text-primary)]">{ev.title}</p>
                      <p className="truncate text-[var(--text-secondary)]">{ev.location || ev.projectName || 'Siège'}</p>
                    </div>
                    <span className="font-mono-tabular text-[var(--text-secondary)] shrink-0">{ev.startAt.slice(5, 16).replace('T', ' ')}</span>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        );

      case 'tasks':
        return (
          <Panel key="tasks" className="p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-[var(--text-primary)]">Tâches prioritaires</h3>
              <button type="button" onClick={() => onNavigate('planning')} className="text-xs font-medium text-[var(--accent-text)] hover:underline cursor-pointer">
                Ouvrir le planning
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
                    <th className="py-2.5 pr-4 font-medium">Tâche</th>
                    <th className="py-2.5 pr-4 font-medium">Responsable</th>
                    <th className="py-2.5 pr-4 font-medium">Statut</th>
                    <th className="py-2.5 text-right font-medium">Échéance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {data.priorityTasks.map((t) => (
                    <tr key={t.id} className="hover:bg-[var(--bg-panel-elevated)]/40 transition-colors cursor-pointer" onClick={() => onNavigate('planning')}>
                      <td className="py-3 pr-4">
                        <p className="font-medium text-[var(--text-primary)]">{t.title}</p>
                        <p className="text-xs text-[var(--text-secondary)]">{t.projectName || 'Général'}</p>
                      </td>
                      <td className="py-3 pr-4 text-xs text-[var(--text-secondary)] whitespace-nowrap">{t.assigneeName}</td>
                      <td className="py-3 pr-4">
                        <StatusText label={TASK_STATUS_LABELS[lang][t.status]} tone={t.status === 'BLOCKED' ? 'danger' : t.status === 'IN_PROGRESS' ? 'accent' : 'neutral'} />
                      </td>
                      <td className="py-3 text-right font-mono-tabular text-xs text-[var(--text-secondary)] whitespace-nowrap">{t.dueDate}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        );

      case 'audit':
        return (
          <Panel key="audit" className="p-6 space-y-4">
            <h3 className="font-display text-base font-semibold text-[var(--text-primary)]">Activité récente</h3>
            <div className="divide-y divide-[var(--border-subtle)]">
              {data.recentAudit.slice(0, 6).map((a) => (
                <div key={a.id} className="py-2.5 space-y-0.5">
                  <p className="text-xs text-[var(--text-primary)]">{a.summary}</p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {a.actorName} · {new Date(a.createdAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}
                  </p>
                </div>
              ))}
            </div>
          </Panel>
        );

      default:
        return null;
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title={`Bonjour ${userFirstName}`}
        subtitle={`${data.companyName} — Synthèse opérationnelle du ${new Intl.DateTimeFormat(
          lang === 'en' ? 'en-GB' : 'fr-FR',
          { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }
        ).format(new Date())}`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            {hasPermission(role, 'projects', 'create') && (
              <Button variant="secondary" size="sm" onClick={() => onQuickAction('projects', 'new')}>
                <Plus className="h-3.5 w-3.5" />
                <span>Chantier</span>
              </Button>
            )}
            {hasPermission(role, 'contracts', 'create') && (
              <Button variant="secondary" size="sm" onClick={() => onNavigate('contracts')}>
                <FileSignature className="h-3.5 w-3.5" />
                <span>Contrats</span>
              </Button>
            )}
            {hasPermission(role, 'finance', 'create') && (
              <Button variant="secondary" size="sm" onClick={() => onQuickAction('finance', 'new-invoice')}>
                <Receipt className="h-3.5 w-3.5" />
                <span>Facture</span>
              </Button>
            )}
            <Button variant={customizing ? 'primary' : 'ghost'} size="sm" onClick={() => setCustomizing((v) => !v)}>
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Personnaliser</span>
            </Button>
          </div>
        }
      />

      {customizing && (
        <Panel className="p-4 space-y-3 border-[var(--accent)]/40">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-[var(--text-primary)]">
              Personnaliser l’ordre et la visibilité des blocs (synchronisé sur tous vos appareils)
            </p>
            <span className="text-[11px] text-[var(--text-muted)]">{savingPrefs ? 'Sauvegarde…' : 'Enregistré'}</span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {widgets.map((w, idx) => (
              <div
                key={w.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2"
              >
                <label className="flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer truncate">
                  <input
                    type="checkbox"
                    checked={w.visible}
                    onChange={() => toggleWidget(w.id)}
                    className="h-3.5 w-3.5 accent-[var(--accent)]"
                  />
                  <span className="truncate">{w.label}</span>
                </label>
                <div className="flex items-center shrink-0">
                  <button type="button" onClick={() => moveWidget(idx, -1)} disabled={idx === 0} className="p-1 text-[var(--text-secondary)] disabled:opacity-30 cursor-pointer">
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button type="button" onClick={() => moveWidget(idx, 1)} disabled={idx === widgets.length - 1} className="p-1 text-[var(--text-secondary)] disabled:opacity-30 cursor-pointer">
                    <ArrowDown className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Panel>
      )}

      {visibleWidgets.map((w) => renderWidget(w.id))}
    </div>
  );
}
