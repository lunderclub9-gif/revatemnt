import { apiRequest } from '../api/client';
import { classifyNotificationCategory, shouldNotifyForPreferences } from '../domain/reminders';
import type { ModuleResource, NotificationCategory, NotificationItem, UserNotificationPreferences } from '../types/domain';

const TOASTED_IDS_KEY = 'rvt_toasted_notif_ids_v1';
const MAX_TRACKED_IDS = 300;

export type DesktopPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

export function getDesktopNotificationPermission(): DesktopPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestDesktopNotificationPermission(): Promise<DesktopPermissionState> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function isInsideQuietHours(
  prefs: Pick<UserNotificationPreferences, 'quietHoursEnabled' | 'quietStartHour' | 'quietEndHour'>,
  currentHour: number
): boolean {
  if (!prefs.quietHoursEnabled) return false;
  const start = prefs.quietStartHour;
  const end = prefs.quietEndHour;
  if (start === end) return false;
  if (start < end) {
    return currentHour >= start && currentHour < end;
  }
  // Overnight quiet window (e.g., 22:00 -> 07:00)
  return currentHour >= start || currentHour < end;
}

function loadToastedIds(): Set<string> {
  try {
    const raw = window.localStorage.getItem(TOASTED_IDS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function saveToastedIds(ids: Set<string>): void {
  try {
    const arr = Array.from(ids).slice(-MAX_TRACKED_IDS);
    window.localStorage.setItem(TOASTED_IDS_KEY, JSON.stringify(arr));
  } catch {
    // Ignore storage quota errors
  }
}

export function resetToastedNotificationCache(): void {
  try {
    window.localStorage.removeItem(TOASTED_IDS_KEY);
  } catch {
    // Ignore storage errors
  }
}

async function reportDelivery(
  notificationId: string,
  status: 'DELIVERED' | 'SKIPPED' | 'PERMISSION_DENIED' | 'ERROR',
  detail: string
): Promise<void> {
  try {
    await apiRequest('/api/notifications/deliveries', {
      method: 'POST',
      body: JSON.stringify({
        notificationId,
        channel: 'WINDOWS_DESKTOP',
        status,
        detail: detail.slice(0, 220),
      }),
    });
  } catch {
    // Best-effort telemetry; never disrupt user flows
  }
}

export function fireDesktopTestNotification(): { ok: boolean; message: string } {
  const permission = getDesktopNotificationPermission();
  if (permission === 'unsupported') {
    return { ok: false, message: 'Notifications système non prises en charge par ce navigateur / environnement.' };
  }
  if (permission !== 'granted') {
    return { ok: false, message: 'Autorisez d’abord les notifications système dans le navigateur ou Windows.' };
  }
  try {
    const n = new Notification('REVÊTEMENT ERP — Test réussi', {
      body: 'Les notifications bureau sont actives pour les alertes d’échéance, de stock et de finance.',
      tag: 'revetement-desktop-test',
    });
    n.onclick = () => {
      window.focus();
      n.close();
    };
    return { ok: true, message: 'Notification de test envoyée au système.' };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : 'Erreur d’envoi notification système.' };
  }
}

/**
 * Displays Windows / desktop browser OS notifications for newly detected unread ERP alerts.
 * Strictly deduplicates per notification ID via localStorage and respects user preferences.
 */
export async function dispatchDesktopNotifications(
  items: NotificationItem[],
  prefs: UserNotificationPreferences | null,
  onOpenModule?: (module: ModuleResource) => void
): Promise<number> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 0;
  if (prefs && !prefs.desktopEnabled) return 0;
  if (prefs && isInsideQuietHours(prefs, new Date().getHours())) return 0;

  const permission = getDesktopNotificationPermission();
  const toasted = loadToastedIds();
  const unread = items.filter((n) => !n.isArchived && !n.isRead && !toasted.has(n.id));
  if (unread.length === 0) return 0;

  if (permission === 'denied') {
    // Mark first pending item as permission denied once to preserve audit evidence without spam
    const sample = unread[0];
    if (sample) {
      toasted.add(sample.id);
      saveToastedIds(toasted);
      await reportDelivery(sample.id, 'PERMISSION_DENIED', 'Autorisation bureau refusée par l’utilisateur ou le système.');
    }
    return 0;
  }

  if (permission !== 'granted') {
    return 0;
  }

  let shown = 0;
  const maxBatch = 4; // Avoid overwhelming desktop toast stack
  for (const n of unread) {
    const category = (n.category || classifyNotificationCategory(n.linkedModule, n.priority, n.title)) as NotificationCategory;
    if (prefs && !shouldNotifyForPreferences(n.priority, category, prefs)) {
      toasted.add(n.id);
      continue;
    }

    if (shown >= maxBatch) break;

    try {
      const notif = new Notification(n.title, {
        body: n.summary,
        tag: `rvt-${n.id}`,
        requireInteraction: n.priority === 'URGENT',
      });
      notif.onclick = () => {
        window.focus();
        if (onOpenModule && n.linkedModule) {
          onOpenModule(n.linkedModule);
        }
        notif.close();
      };
      toasted.add(n.id);
      shown += 1;
      await reportDelivery(n.id, 'DELIVERED', `Notification système affichée (${category}, ${n.priority}).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Échec Notification API';
      await reportDelivery(n.id, 'ERROR', msg);
    }
  }

  saveToastedIds(toasted);
  return shown;
}
