// Notifiche delle scadenze nell'app Android: programmate dal telefono, nessun server.
// Si ricalcolano a ogni apertura e dopo le modifiche; restano valide anche ad app chiusa e dopo il riavvio.
import type { Db } from '../db/database';
import { agenda } from '../domain/planRepo';
import { requestReminders } from '../domain/groups';
import { NOTIFY_DAYS, planNotifications } from '../domain/notifyPlan';
import { addDays, todayIso } from '../domain/dates';
import { isNative } from './native';

const PREF = 'notifications'; // meta: 'off' = disattivate dall'utente
const ASKED = 'quadra-notify-asked';

export const notificationsSupported = (): boolean => isNative();

export function notificationsWanted(db: Db): boolean {
  return db.getMeta(PREF) !== 'off';
}

const plugin = () => import('@capacitor/local-notifications').then((m) => m.LocalNotifications);

async function cancelAll() {
  const ln = await plugin();
  const { notifications } = await ln.getPending();
  if (notifications.length) await ln.cancel({ notifications: notifications.map((n) => ({ id: n.id })) });
}

/** Stato del consenso di Android: 'granted', 'denied' o 'prompt'. */
export async function notificationPermission(): Promise<string> {
  if (!isNative()) return 'denied';
  return (await (await plugin()).checkPermissions()).display;
}

/** Chiede il consenso (Android 13+). Restituisce true se concesso. */
export async function askNotificationPermission(): Promise<boolean> {
  if (!isNative()) return false;
  try {
    localStorage.setItem(ASKED, '1');
  } catch {
    /* niente */
  }
  return (await (await plugin()).requestPermissions()).display === 'granted';
}

/** Riprogramma tutte le notifiche dalle scadenze dei prossimi 60 giorni. */
export async function syncNotifications(db: Db): Promise<number> {
  if (!isNative()) return 0;
  try {
    if (!notificationsWanted(db)) {
      await cancelAll();
      return 0;
    }
    let perm = await notificationPermission();
    let asked = false;
    try {
      asked = localStorage.getItem(ASKED) === '1';
    } catch {
      /* niente */
    }
    const today = todayIso();
    const items = [...agenda(db, today, addDays(today, NOTIFY_DAYS)), ...requestReminders(db, addDays)];
    // il consenso si chiede la prima volta che c'è davvero qualcosa da ricordare
    if (perm === 'prompt' && !asked && items.length) perm = (await askNotificationPermission()) ? 'granted' : 'denied';
    if (perm !== 'granted') return 0;
    const planned = planNotifications(items, new Date());
    await cancelAll();
    if (!planned.length) return 0;
    await (await plugin()).schedule({
      notifications: planned.map((n) => ({
        id: n.id,
        title: n.title,
        body: n.body,
        schedule: { at: n.at, allowWhileIdle: true },
        smallIcon: 'ic_stat_quadra',
        // Il plugin (dalla 8.3) per default vuole la sveglia esatta e apre la schermata "Sveglie e promemoria":
        // Quadra non ha quel permesso (Google Play lo limita), quindi la chiamata si bloccava e il tasto non faceva nulla.
        // Una notifica delle 9 che arriva con qualche minuto di scarto va benissimo.
        isExactNotification: false,
      })),
    });
    return planned.length;
  } catch (e) {
    console.warn('Notifiche non programmate', e);
    return 0;
  }
}

/** Notifica di prova subito, per controllare che il telefono le mostri davvero. */
export async function testNotification(): Promise<boolean> {
  if (!isNative()) return false;
  const ln = await plugin();
  if ((await ln.checkPermissions()).display !== 'granted' && !(await askNotificationPermission())) return false;
  await ln.schedule({
    notifications: [{
      id: 1,
      title: 'Quadra',
      body: 'Notifiche attive: ti avviserò delle scadenze.',
      smallIcon: 'ic_stat_quadra',
      isExactNotification: false,
    }],
  });
  return true;
}

export function setNotificationsWanted(db: Db, on: boolean) {
  db.setMeta(PREF, on ? 'on' : 'off');
}
