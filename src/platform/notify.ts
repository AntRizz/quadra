// Notifiche delle scadenze nell'app Android: programmate dal telefono, nessun server.
// Si ricalcolano a ogni apertura e dopo le modifiche; restano valide anche ad app chiusa e dopo il riavvio.
import type { Db } from '../db/database';
import { agenda } from '../domain/planRepo';
import { NOTIFY_DAYS, planNotifications } from '../domain/notifyPlan';
import { addDays, todayIso } from '../domain/dates';
import { dailyReminderWanted, planDailyReminders, sqliteUtc } from '../domain/dailyReminder';
import { isNative } from './native';

const PREF = 'notifications'; // meta: 'off' = disattivate dall'utente
const ASKED = 'quadra-notify-asked';

export const notificationsSupported = (): boolean => isNative();

export function notificationsWanted(db: Db): boolean {
  return db.getMeta(PREF) !== 'off';
}

// Il plugin di Capacitor è un proxy che risponde a qualsiasi nome, anche a "then": se lo si restituisce
// da una Promise (o da una funzione async) JavaScript lo scambia per una Promise e chiama then() sul telefono,
// che risponde "LocalNotifications.then() is not implemented on android". Per questo si restituisce il modulo
// e il plugin si legge solo dopo l'await.
const pluginModule = () => import('@capacitor/local-notifications');

async function cancelAll() {
  const { LocalNotifications: ln } = await pluginModule();
  const { notifications } = await ln.getPending();
  if (notifications.length) await ln.cancel({ notifications: notifications.map((n) => ({ id: n.id })) });
}

/** Stato del consenso di Android: 'granted', 'denied' o 'prompt'. */
export async function notificationPermission(): Promise<string> {
  if (!isNative()) return 'denied';
  return (await (await pluginModule()).LocalNotifications.checkPermissions()).display;
}

/** Quadra ha già chiesto il permesso (o ci si è sentiti dire «Non ora»)? */
export function notificationAsked(): boolean {
  try {
    return localStorage.getItem(ASKED) === '1';
  } catch {
    return false;
  }
}

export function markNotificationAsked() {
  try {
    localStorage.setItem(ASKED, '1');
  } catch {
    /* niente */
  }
}

/** Chiede il consenso (Android 13+). Restituisce true se concesso. */
export async function askNotificationPermission(): Promise<boolean> {
  if (!isNative()) return false;
  markNotificationAsked();
  return (await (await pluginModule()).LocalNotifications.requestPermissions()).display === 'granted';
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
    const asked = notificationAsked();
    const today = todayIso();
    const items = agenda(db, today, addDays(today, NOTIFY_DAYS));
    const daily = dailyReminderWanted(db);
    // il consenso si chiede la prima volta che c'è davvero qualcosa da ricordare
    if (perm === 'prompt' && !asked && (items.length || daily)) perm = (await askNotificationPermission()) ? 'granted' : 'denied';
    if (perm !== 'granted') return 0;
    const now = new Date();
    const last = daily ? sqliteUtc(db.get<{ t: string | null }>('SELECT MAX(created_at) AS t FROM transactions')?.t) : null;
    const planned = [...planNotifications(items, now), ...(daily ? planDailyReminders(now, last) : [])];
    await cancelAll();
    if (!planned.length) return 0;
    await (await pluginModule()).LocalNotifications.schedule({
      notifications: planned.map((n) => ({
        id: n.id,
        title: n.title,
        body: n.body,
        schedule: { at: n.at, allowWhileIdle: true },
        smallIcon: 'ic_stat_quadra',
        extra: n.open ? { open: n.open } : undefined,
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
  const { LocalNotifications: ln } = await pluginModule();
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

/**
 * Tocco su una notifica: `cb` riceve cosa aprire (es. 'nuovo'). Il plugin conserva il tocco che ha aperto l'app,
 * quindi arriva anche ad app chiusa. Restituisce la funzione per smettere di ascoltare (mai il plugin: vedi sopra).
 */
export function onNotificationTap(cb: (open: string) => void): () => void {
  if (!isNative()) return () => undefined;
  let stop: (() => void) | null = null;
  let done = false;
  void (async () => {
    const { LocalNotifications: ln } = await pluginModule();
    const h = await ln.addListener('localNotificationActionPerformed', (a) => {
      const open = (a.notification?.extra as { open?: unknown } | undefined)?.open;
      if (typeof open === 'string') cb(open);
    });
    if (done) void h.remove();
    else stop = () => void h.remove();
  })().catch(() => undefined);
  return () => {
    done = true;
    stop?.();
  };
}

export function setNotificationsWanted(db: Db, on: boolean) {
  db.setMeta(PREF, on ? 'on' : 'off');
}
