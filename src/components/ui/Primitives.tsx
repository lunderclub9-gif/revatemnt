import React from 'react';
import { X, AlertCircle, CheckCircle2, Clock, Ban, ShieldAlert, Trash2 } from 'lucide-react';
import { formatMoney } from '../../domain/finance';

export function Panel({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`surface-card rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] ${className}`}
    >
      {children}
    </div>
  );
}

export function SectionHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h2 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">{title}</h2>
        {subtitle && <p className="mt-1 text-sm text-[var(--text-secondary)]">{subtitle}</p>}
      </div>
      {action && <div className="flex items-center gap-2 shrink-0">{action}</div>}
    </div>
  );
}

export function MetricTile({
  label,
  value,
  meta,
  tone = 'default',
  Icon,
  onClick,
}: {
  label: string;
  value: string | number;
  meta?: string;
  tone?: 'default' | 'accent' | 'success' | 'warning' | 'danger';
  Icon?: React.ComponentType<{ className?: string }>;
  onClick?: () => void;
}) {
  const toneClass =
    tone === 'accent'
      ? 'text-[var(--accent-text)]'
      : tone === 'success'
      ? 'text-[var(--success)]'
      : tone === 'warning'
      ? 'text-[var(--warning)]'
      : tone === 'danger'
      ? 'text-[var(--danger)]'
      : 'text-[var(--text-primary)]';

  const iconBgClass =
    tone === 'accent'
      ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
      : tone === 'success'
      ? 'bg-[var(--success-soft)] text-[var(--success)]'
      : tone === 'warning'
      ? 'bg-[var(--warning-soft)] text-[var(--warning)]'
      : tone === 'danger'
      ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
      : 'bg-[var(--bg-panel-elevated)] text-[var(--text-secondary)]';

  const content = (
    <div className="flex h-full flex-col justify-between gap-2.5 text-left">
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-medium text-[var(--text-secondary)]">{label}</span>
        {Icon && (
          <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${iconBgClass}`}>
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        )}
      </div>
      <span className={`font-display text-xl xl:text-[22px] font-semibold tracking-tight tabular-nums leading-tight ${toneClass}`}>
        {value}
      </span>
      {meta && <span className="text-xs text-[var(--text-muted)]">{meta}</span>}
    </div>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="surface-card surface-card-interactive w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-5 hover:border-[var(--accent)]/50 hover:bg-[var(--bg-panel-elevated)] cursor-pointer"
      >
        {content}
      </button>
    );
  }
  return (
    <div className="surface-card rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-5">
      {content}
    </div>
  );
}

/**
 * Clean unboxed state text + icon (zero pill enclosures per Design Constitution §1.A & §1.F)
 */
export function StatusText({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger';
}) {
  const cfg = {
    neutral: { color: 'text-[var(--text-secondary)]', Icon: Clock },
    accent: { color: 'text-[var(--accent-text)]', Icon: Clock },
    success: { color: 'text-[var(--success)]', Icon: CheckCircle2 },
    warning: { color: 'text-[var(--warning)]', Icon: AlertCircle },
    danger: { color: 'text-[var(--danger)]', Icon: Ban },
  }[tone];
  const Icon = cfg.Icon;
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${cfg.color}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function CurrencyText({
  minorUnits,
  currency = 'DZD',
  className = '',
}: {
  minorUnits: number;
  currency?: string;
  className?: string;
}) {
  return <span className={`font-mono-tabular ${className}`}>{formatMoney(minorUnits, currency)}</span>;
}

export function Button({
  children,
  variant = 'secondary',
  size = 'md',
  className = '',
  type = 'button',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
}) {
  const base =
    'inline-flex items-center justify-center gap-2 rounded-xl font-medium transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer active:scale-[0.985] disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100';
  const sizing = size === 'sm' ? 'px-3 py-1.5 text-xs min-h-[34px]' : 'px-4 py-2 text-sm min-h-[40px]';
  const styles = {
    primary: 'bg-[var(--accent)] text-[#06101D] hover:bg-[var(--accent-hover)] font-semibold shadow-sm',
    secondary:
      'border border-[var(--border-strong)] bg-[var(--bg-panel-elevated)] text-[var(--text-primary)] hover:border-[var(--accent)]',
    ghost: 'text-[var(--text-secondary)] hover:bg-[var(--bg-panel-elevated)] hover:text-[var(--text-primary)]',
    danger: 'border border-[var(--danger)]/40 bg-[var(--danger-soft)] text-[var(--danger)] hover:bg-[var(--danger)]/20',
  }[variant];
  return (
    <button type={type} className={`${base} ${sizing} ${styles} ${className}`} {...props}>
      {children}
    </button>
  );
}

export function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-medium text-[var(--text-secondary)]">{label}</span>
      {children}
      {error && <span className="block text-xs text-[var(--danger)]">{error}</span>}
    </label>
  );
}

export const inputCls =
  'w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-input)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] transition-colors';

export function Modal({
  open,
  title,
  onClose,
  children,
  wide = false,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`w-full ${
          wide ? 'max-w-3xl' : 'max-w-xl'
        } max-h-[90vh] flex flex-col rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-nav)]`}
      >
        <div className="flex items-center justify-between gap-4 border-b border-[var(--border-subtle)] px-6 py-4">
          <h3 className="font-display text-base font-semibold text-[var(--text-primary)]">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la fenêtre"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-panel)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto px-6 py-5">{children}</div>
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-panel)]/50 px-6 py-12 text-center">
      <p className="font-display text-base font-medium text-[var(--text-primary)]">{title}</p>
      <p className="mt-1.5 max-w-md text-sm text-[var(--text-secondary)]">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function AccessDeniedState({ message }: { message?: string }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-6 py-14 text-center">
      <ShieldAlert className="h-8 w-8 text-[var(--danger)]" />
      <h3 className="mt-3 font-display text-base font-semibold text-[var(--text-primary)]">
        Accès restreint
      </h3>
      <p className="mt-1.5 max-w-md text-sm text-[var(--text-secondary)]">
        {message || 'Votre rôle actuel ne dispose pas des droits requis pour consulter ce module.'}
      </p>
    </div>
  );
}

export function LoadingRows({ count = 4 }: { count?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Chargement des données">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="h-12 w-full animate-pulse rounded-xl bg-[var(--bg-panel-elevated)]/70"
        />
      ))}
    </div>
  );
}

export function ConfirmDeleteModal({
  open,
  title,
  itemLabel,
  warning,
  error,
  loading = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  itemLabel: string;
  warning?: string;
  error?: string;
  loading?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal open={open} title={title} onClose={onCancel}>
      <div className="space-y-4">
        {error && (
          <div className="rounded-lg border border-[var(--danger)]/40 bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">
            {error}
          </div>
        )}
        <p className="text-sm text-[var(--text-primary)]">
          Voulez-vous vraiment supprimer <span className="font-semibold">{itemLabel}</span> ?
        </p>
        <p className="text-xs text-[var(--text-secondary)]">
          {warning || 'Cette action est irréversible et sera enregistrée dans le journal d’audit.'}
        </p>
        <div className="flex justify-end gap-3 pt-2">
          <Button variant="ghost" onClick={onCancel} disabled={loading}>
            Annuler
          </Button>
          <Button variant="danger" onClick={onConfirm} disabled={loading}>
            <Trash2 className="h-3.5 w-3.5" />
            <span>{loading ? 'Suppression…' : 'Confirmer la suppression'}</span>
          </Button>
        </div>
      </div>
    </Modal>
  );
}
