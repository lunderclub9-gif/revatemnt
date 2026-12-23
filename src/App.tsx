import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Briefcase,
  CalendarRange,
  Users,
  Wallet,
  Boxes,
  UserCheck,
  Truck,
  FolderArchive,
  BarChart3,
  Settings,
  Search,
  Plus,
  Bell,
  Smartphone,
  Sun,
  Moon,
  LogOut,
  Wifi,
  WifiOff,
  RefreshCw,
  Menu,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  FileSignature,
} from 'lucide-react';
import {
  ApiError,
  apiRequest,
  flushOutboxOperation,
  setMemoryCsrfToken,
  setMemoryToken,
  setUnauthorizedHandler,
} from './api/client';
import { hasPermission } from './domain/rbac';
import { enqueueUniqueOperation } from './domain/sync';
import { ROLE_LABELS, UI_LABELS } from './i18n/strings';
import type {
  LanguageCode,
  ModuleResource,
  NotificationItem,
  OutboxOperation,
  UserProfile,
} from './types/domain';
import { AuthScreen } from './components/AuthScreen';
import { ContextPanel, type ContextSelection } from './components/ContextPanel';
import { GlobalSearch } from './components/GlobalSearch';
import { QuickCreate } from './components/QuickCreate';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { AccessDeniedState, LoadingRows } from './components/ui/Primitives';
import { DashboardModule } from './components/modules/DashboardModule';
import { ProjectsModule } from './components/modules/ProjectsModule';
import { CrmModule } from './components/modules/CrmModule';
import { FinanceModule } from './components/modules/FinanceModule';
import { StockModule } from './components/modules/StockModule';
import { PlanningModule } from './components/modules/PlanningModule';
import { HrModule } from './components/modules/HrModule';
import { AssetsModule } from './components/modules/AssetsModule';
import { DocumentsModule } from './components/modules/DocumentsModule';
import { ReportsModule } from './components/modules/ReportsModule';
import { AdminModule } from './components/modules/AdminModule';
import { ContractsModule } from './components/modules/ContractsModule';
import { NotificationsModule } from './components/modules/NotificationsModule';
import { MobileCompanion } from './components/companion/MobileCompanion';

type NavModule =
  | 'dashboard'
  | 'notifications'
  | 'projects'
  | 'planning'
  | 'crm'
  | 'contracts'
  | 'finance'
  | 'stock'
  | 'hr'
  | 'assets'
  | 'documents'
  | 'reports'
  | 'admin';

export default function App() {
  const [bootState, setBootState] = useState<'checking' | 'ready' | 'offline'>('checking');
  const [bootError, setBootError] = useState<string | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [setupRequired, setSetupRequired] = useState(false);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [lang, setLang] = useState<LanguageCode>('fr');
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [mode, setMode] = useState<'desktop' | 'mobile'>('desktop');

  const [activeModule, setActiveModule] = useState<NavModule>('dashboard');
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [adminInitialTab, setAdminInitialTab] = useState<'approvals' | 'activities' | undefined>(undefined);
  const [quickTrigger, setQuickTrigger] = useState<string | null>(null);
  const [contextSel, setContextSel] = useState<ContextSelection | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  // Real sync / offline outbox state
  const [isOffline, setIsOffline] = useState(false);
  const [outbox, setOutbox] = useState<OutboxOperation[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<string>(new Date().toISOString());

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  // Global keyboard shortcuts (Ctrl+K search, Ctrl+B collapse sidebar)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setSidebarCollapsed((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  async function checkServerStatus() {
    setBootState('checking');
    setBootError(null);
    try {
      const res = await apiRequest<{
        setupRequired: boolean;
        authenticated: boolean;
        sessionExpired?: boolean;
        user: UserProfile | null;
        csrfToken?: string | null;
      }>('/api/auth/status', { timeoutMs: 10_000 });
      setSetupRequired(res.setupRequired);
      setMemoryCsrfToken(res.csrfToken ?? null);
      if (res.authenticated && res.user) {
        setUser(res.user);
        setSessionNotice(null);
      } else {
        setUser(null);
        setSessionNotice(
          res.sessionExpired
            ? 'Votre session a expiré ou a été révoquée. Veuillez vous reconnecter.'
            : null
        );
      }
      setIsOffline(false);
      setBootState('ready');
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Impossible de joindre le serveur REVÊTEMENT.';
      setBootError(msg);
      setIsOffline(true);
      setBootState('offline');
    }
  }

  useEffect(() => {
    // Automatically choose Companion UX on narrow phone screens initially
    if (window.innerWidth < 640) {
      setMode('mobile');
    }
    setUnauthorizedHandler(() => {
      setUser(null);
      setSessionNotice('Votre session a expiré ou a été révoquée. Veuillez vous reconnecter.');
      setContextSel(null);
    });
    void checkServerStatus();
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    if (!user || isOffline) return;
    apiRequest<NotificationItem[]>('/api/notifications')
      .then(setNotifications)
      .catch(() => {});
  }, [user, activeModule, isOffline]);

  async function handleLogout() {
    await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setMemoryToken(null);
    setMemoryCsrfToken(null);
    setUser(null);
    setSessionNotice(null);
    setContextSel(null);
    setActiveModule('dashboard');
  }

  function handleEnqueue(op: OutboxOperation) {
    setOutbox((prev) => enqueueUniqueOperation(prev, op));
  }

  async function handleFlushOutbox() {
    if (isOffline || outbox.length === 0) {
      setLastSyncAt(new Date().toISOString());
      return;
    }
    setSyncing(true);
    const remaining: OutboxOperation[] = [];
    for (const op of outbox) {
      try {
        await flushOutboxOperation(op);
      } catch (err) {
        remaining.push({
          ...op,
          state: 'FAILED',
          attempts: op.attempts + 1,
          errorMessage: err instanceof Error ? err.message : 'Erreur sync',
        });
      }
    }
    setOutbox(remaining);
    setLastSyncAt(new Date().toISOString());
    setSyncing(false);
  }

  function navigateTo(module: ModuleResource, recordId?: string) {
    if (module === 'approvals') {
      setAdminInitialTab('approvals');
      setActiveModule('admin');
      return;
    }
    if (module === 'calendar' || module === 'notes') {
      setMode('mobile');
      return;
    }
    setAdminInitialTab(undefined);
    setActiveModule(module as NavModule);
    setSelectedRecordId(recordId || null);
    setSidebarOpen(false);
  }

  if (bootState === 'checking') {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center p-8">
        <div className="w-full max-w-md space-y-4 text-center">
          <LoadingRows count={4} />
          <p className="text-xs text-[var(--text-secondary)]">
            Connexion au serveur REVÊTEMENT…
          </p>
        </div>
      </div>
    );
  }

  if (bootState === 'offline') {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-panel)] p-8 shadow-xl space-y-5 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--warning-soft)] text-[var(--warning)]">
            <WifiOff className="h-6 w-6" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-xl font-semibold">
              Serveur inaccessible
            </h1>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              {bootError ||
                'Impossible d’établir une connexion sécurisée avec le serveur central.'}
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              Vérifiez que votre connexion Wi-Fi/4G est active, que le PC serveur est allumé et que l’adresse HTTPS est joignable.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void checkServerStatus()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[#06101D] hover:bg-[var(--accent-hover)] cursor-pointer transition-colors"
          >
            <RefreshCw className="h-4 w-4" />
            <span>Réessayer la connexion</span>
          </button>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        setupRequired={setupRequired}
        initialNotice={sessionNotice}
        onAuthenticated={(authenticatedUser) => {
          setUser(authenticatedUser);
          setSetupRequired(false);
          setSessionNotice(null);
          setLastSyncAt(new Date().toISOString());
        }}
      />
    );
  }

  if (mode === 'mobile') {
    return (
      <MobileCompanion
        user={user}
        lang={lang}
        isOffline={isOffline}
        outbox={outbox}
        lastSyncAt={lastSyncAt}
        onToggleOffline={() => setIsOffline((v) => !v)}
        onEnqueue={handleEnqueue}
        onFlushOutbox={handleFlushOutbox}
        onSwitchToDesktop={() => setMode('desktop')}
        onLogout={handleLogout}
      />
    );
  }

  const t = UI_LABELS[lang];
  const unreadNotifs = notifications.filter((n) => !n.isRead).length;

  const navGroups: Array<{
    label: string;
    items: Array<{ key: NavModule; label: string; Icon: React.FC<{ className?: string }> }>;
  }> = [
    {
      label: t.navGroups.pilotage,
      items: [
        { key: 'dashboard', label: t.nav.dashboard, Icon: LayoutDashboard },
        { key: 'notifications', label: t.nav.notifications, Icon: Bell },
      ],
    },
    {
      label: t.navGroups.operations,
      items: [
        { key: 'projects', label: t.nav.projects, Icon: Briefcase },
        { key: 'planning', label: t.nav.planning, Icon: CalendarRange },
      ],
    },
    {
      label: t.navGroups.commercial,
      items: [
        { key: 'crm', label: t.nav.crm, Icon: Users },
        { key: 'contracts', label: t.nav.contracts, Icon: FileSignature },
      ],
    },
    {
      label: t.navGroups.finance,
      items: [
        { key: 'finance', label: t.nav.finance, Icon: Wallet },
        { key: 'stock', label: t.nav.stock, Icon: Boxes },
      ],
    },
    {
      label: t.navGroups.resources,
      items: [
        { key: 'hr', label: t.nav.hr, Icon: UserCheck },
        { key: 'assets', label: t.nav.assets, Icon: Truck },
      ],
    },
    {
      label: t.navGroups.library,
      items: [
        { key: 'documents', label: t.nav.documents, Icon: FolderArchive },
        { key: 'reports', label: t.nav.reports, Icon: BarChart3 },
      ],
    },
    {
      label: t.navGroups.admin,
      items: [{ key: 'admin', label: t.nav.admin, Icon: Settings }],
    },
  ];

  const renderModule = () => {
    const canView =
      activeModule === 'admin'
        ? hasPermission(user.role, 'activities', 'view')
        : hasPermission(user.role, activeModule, 'view');

    if (!canView) {
      return <AccessDeniedState />;
    }

    switch (activeModule) {
      case 'dashboard':
        return (
          <DashboardModule
            userFirstName={user.fullName.split(' ')[0]}
            role={user.role}
            lang={lang}
            onNavigate={navigateTo}
            onQuickAction={(mod, action) => {
              navigateTo(mod);
              setQuickTrigger(`${mod}:${action}`);
            }}
            onSelectContext={setContextSel}
          />
        );
      case 'projects':
        return (
          <ProjectsModule
            role={user.role}
            lang={lang}
            initialSelectedId={selectedRecordId}
            openCreateTrigger={quickTrigger === 'projects:new'}
            onClearTrigger={() => setQuickTrigger(null)}
          />
        );
      case 'crm':
        return (
          <CrmModule
            role={user.role}
            openCreateTrigger={quickTrigger === 'crm:new'}
            onClearTrigger={() => setQuickTrigger(null)}
          />
        );
      case 'finance':
        return (
          <FinanceModule
            role={user.role}
            lang={lang}
            openCreateTrigger={quickTrigger === 'finance:new-invoice'}
            onClearTrigger={() => setQuickTrigger(null)}
          />
        );
      case 'stock':
        return <StockModule role={user.role} />;
      case 'planning':
        return (
          <PlanningModule
            role={user.role}
            lang={lang}
            openCreateTrigger={
              quickTrigger === 'planning:new-task'
                ? 'task'
                : quickTrigger === 'planning:new-event'
                ? 'event'
                : null
            }
            onClearTrigger={() => setQuickTrigger(null)}
          />
        );
      case 'hr':
        return <HrModule role={user.role} />;
      case 'assets':
        return (
          <AssetsModule
            role={user.role}
            openCreateTrigger={quickTrigger === 'assets:new'}
            onClearTrigger={() => setQuickTrigger(null)}
          />
        );
      case 'notifications':
        return <NotificationsModule role={user.role} onNavigate={navigateTo} />;
      case 'contracts':
        return <ContractsModule role={user.role} />;
      case 'documents':
        return <DocumentsModule role={user.role} />;
      case 'reports':
        return <ReportsModule />;
      case 'admin':
        return <AdminModule role={user.role} lang={lang} initialTab={adminInitialTab} />;
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col">
      {/* Global Command Bar (Spec Section 2.4) */}
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-[var(--border-subtle)] bg-[var(--bg-nav-glass)] backdrop-blur-md px-4 lg:px-6 no-print">
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            aria-label="Ouvrir le menu de navigation"
            className="lg:hidden flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] text-[var(--text-secondary)] cursor-pointer"
          >
            {sidebarOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
          <img src="/icon.svg" alt="" className="h-7 w-7 rounded-lg shrink-0" />
          <span className="font-display text-base font-bold tracking-[0.14em] text-[var(--accent-text)] whitespace-nowrap">
            {t.brand}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className="hidden md:flex w-full max-w-md items-center justify-between gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3.5 py-2 text-xs text-[var(--text-secondary)] hover:border-[var(--accent)]/40 transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <Search className="h-4 w-4 shrink-0" />
            <span className="truncate">{t.searchPlaceholder}</span>
          </span>
          <kbd className="hidden lg:inline-flex items-center rounded border border-[var(--border-strong)] px-1.5 py-0.5 font-mono-tabular text-[10px] text-[var(--text-muted)] shrink-0">
            Ctrl K
          </kbd>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-[#06101D] hover:bg-[var(--accent-hover)] whitespace-nowrap cursor-pointer shadow-sm transition-all active:scale-[0.985]"
          >
            <Plus className="h-4 w-4" />
            <span className="hidden sm:inline">{t.quickCreate}</span>
          </button>

          <div className="hidden md:flex">
            <PWAInstallButton compact label="Installer" />
          </div>

          <button
            type="button"
            onClick={() => setMode('mobile')}
            aria-label={t.mobileMode}
            title={t.mobileMode}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] px-3 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--text-primary)] whitespace-nowrap cursor-pointer"
          >
            <Smartphone className="h-4 w-4" />
            <span className="hidden xl:inline">{t.mobileMode}</span>
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setNotifOpen((v) => !v)}
              aria-label="Notifications"
              className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <Bell className="h-4 w-4" />
              {unreadNotifs > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-bold text-[#06101D] tabular-nums">
                  {unreadNotifs}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="absolute right-0 mt-2 w-80 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-nav)] p-3 shadow-2xl z-50">
                <p className="px-2 pb-2 text-xs font-semibold text-[var(--text-primary)]">Notifications récentes</p>
                <div className="max-h-72 overflow-y-auto divide-y divide-[var(--border-subtle)]">
                  {notifications.slice(0, 6).map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        navigateTo(n.linkedModule);
                      }}
                      className="w-full p-2.5 text-left hover:bg-[var(--bg-panel)] rounded-lg cursor-pointer"
                    >
                      <p className="text-xs font-medium text-[var(--text-primary)]">{n.title}</p>
                      <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">{n.summary}</p>
                    </button>
                  ))}
                  {notifications.length === 0 && (
                    <p className="p-4 text-center text-xs text-[var(--text-secondary)]">Aucune notification</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setNotifOpen(false);
                    navigateTo('notifications');
                  }}
                  className="mt-2 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] py-2 text-xs font-medium text-[var(--accent-text)] hover:border-[var(--accent)] cursor-pointer"
                >
                  Voir tout le centre d’alertes &amp; règles
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            aria-label="Changer le thème"
            className="hidden sm:flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => setLang((prev) => (prev === 'fr' ? 'en' : 'fr'))}
            className="hidden sm:flex h-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] px-2.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            aria-label="Changer la langue"
          >
            {lang.toUpperCase()}
          </button>

          <div className="hidden sm:flex items-center gap-2 pl-2 border-l border-[var(--border-subtle)]">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--accent-soft)] text-xs font-semibold text-[var(--accent-text)]">
              {user.avatarInitials}
            </div>
            <div className="hidden lg:block leading-tight">
              <p className="text-xs font-medium text-[var(--text-primary)]">{user.fullName}</p>
              <p className="text-[11px] text-[var(--text-secondary)]">{ROLE_LABELS[lang][user.role]}</p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              aria-label={t.logout}
              title={t.logout}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-panel)] hover:text-[var(--danger)] cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace Frame */}
      <div className="flex flex-1 min-h-0">
        {/* Left Grouped Workspace Navigation (Spec 2.4 — collapsible on compact Windows displays) */}
        <aside
          className={`${
            sidebarOpen ? 'fixed inset-y-16 left-0 z-40 flex' : 'hidden lg:flex'
          } ${
            sidebarCollapsed ? 'lg:w-[72px]' : 'w-64'
          } shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-nav)] overflow-y-auto px-3 py-4 transition-[width] duration-200 no-print`}
        >
          <div className="flex-1 space-y-5">
            {navGroups.map((group) => (
              <div key={group.label} className="space-y-1">
                {!sidebarCollapsed && (
                  <p className="px-3 pb-1 text-[11px] font-medium text-[var(--text-muted)]">
                    {group.label}
                  </p>
                )}
                {group.items.map(({ key, label, Icon }) => {
                  const allowed =
                    key === 'admin'
                      ? hasPermission(user.role, 'activities', 'view')
                      : hasPermission(user.role, key, 'view');
                  if (!allowed) return null;
                  const active = activeModule === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      title={sidebarCollapsed ? label : undefined}
                      onClick={() => {
                        setActiveModule(key);
                        setSelectedRecordId(null);
                        setSidebarOpen(false);
                      }}
                      className={`flex w-full items-center ${
                        sidebarCollapsed ? 'justify-center px-0' : 'gap-3 px-3'
                      } rounded-xl py-2.5 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-panel)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      {!sidebarCollapsed && <span className="truncate">{label}</span>}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          <div className="hidden lg:flex pt-4 mt-4 border-t border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => setSidebarCollapsed((v) => !v)}
              title="Réduire / déplier la barre latérale (Ctrl+B)"
              aria-label={sidebarCollapsed ? 'Déplier la barre latérale' : 'Réduire la barre latérale'}
              className={`flex w-full items-center ${
                sidebarCollapsed ? 'justify-center' : 'justify-between px-3'
              } rounded-xl py-2 text-xs text-[var(--text-muted)] hover:bg-[var(--bg-panel)] hover:text-[var(--text-primary)] cursor-pointer transition-colors`}
            >
              {!sidebarCollapsed && <span>Réduire</span>}
              {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>
          </div>
        </aside>

        {/* Primary Work Surface */}
        <main className="flex-1 min-w-0 overflow-y-auto p-5 lg:p-8">{renderModule()}</main>

        {/* Right Contextual Detail Panel (Spec 2.4) */}
        <ContextPanel selection={contextSel} onClose={() => setContextSel(null)} />
      </div>

      {/* System Status Footer (Spec 2.4: online/offline, last sync, pending actions only) */}
      <footer className="flex h-9 items-center justify-between gap-4 border-t border-[var(--border-subtle)] bg-[var(--bg-nav)] px-4 lg:px-6 text-xs text-[var(--text-secondary)] no-print">
        <div className="flex items-center gap-4">
          <span className={`inline-flex items-center gap-1.5 font-medium ${isOffline ? 'text-[var(--warning)]' : 'text-[var(--success)]'}`}>
            {isOffline ? <WifiOff className="h-3.5 w-3.5" /> : <Wifi className="h-3.5 w-3.5" />}
            <span>{isOffline ? t.offline : t.online}</span>
          </span>
          <span className="hidden sm:inline">
            {t.lastSync} :{' '}
            <span className="font-mono-tabular">
              {new Date(lastSyncAt).toLocaleTimeString(lang === 'en' ? 'en-GB' : 'fr-FR', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })}
            </span>
          </span>
          {outbox.length > 0 && (
            <span className="text-[var(--warning)]">
              {outbox.length} {t.pendingOps}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={handleFlushOutbox}
          disabled={syncing || isOffline}
          className="inline-flex items-center gap-1.5 hover:text-[var(--accent-text)] disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
          <span>{t.syncNow}</span>
        </button>
      </footer>

      <GlobalSearch open={searchOpen} onClose={() => setSearchOpen(false)} onNavigate={navigateTo} />
      <QuickCreate
        open={createOpen}
        role={user.role}
        onClose={() => setCreateOpen(false)}
        onSelect={(mod, act) => {
          navigateTo(mod);
          setQuickTrigger(`${mod}:${act}`);
        }}
      />
      <OfflineIndicator />
    </div>
  );
}
