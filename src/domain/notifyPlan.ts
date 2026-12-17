// Quali notifiche programmare sul telefono per le prossime scadenze (funzione pura, provata nei test).
// Il testo non contiene importi: le notifiche si vedono anche a telefono bloccato.
import { addDays } from './dates';

export interface NotifySource {
  key: string;
  date: string; // AAAA-MM-GG
  title: string;
  source: 'scadenza' | 'rata' | 'fattura' | 'fisco' | 'promemoria';
}

export interface PlannedNotification {
  id: number;
  at: Date;
  title: string;
  body: string;
  open?: string; // cosa aprire al tocco (es. 'nuovo' = nuovo movimento)
}

/** Quanti giorni in avanti si guardano e quante notifiche al massimo (Android ne tiene poche centinaia per app). */
export const NOTIFY_DAYS = 60;
export const NOTIFY_MAX = 64;
const EARLY_DAYS = 3;
const EARLY_HOUR = 9;
const SAME_DAY_HOUR = 8;
const SAME_DAY_MIN = 30;

/** Numero stabile e positivo (32 bit) per riconoscere la stessa notifica tra una programmazione e l'altra. */
export function notificationId(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 1) || 1;
}

const heading: Record<NotifySource['source'], string> = {
  scadenza: 'Scadenza',
  rata: 'Rata',
  fattura: 'Fattura',
  fisco: 'Tasse',
  promemoria: 'Promemoria',
};

function at(date: string, h: number, m: number): Date {
  const [y, mo, d] = date.split('-').map(Number);
  return new Date(y, mo - 1, d, h, m, 0, 0);
}

export function planNotifications(items: NotifySource[], now: Date): PlannedNotification[] {
  const out: PlannedNotification[] = [];
  for (const it of items) {
    if (it.source === 'promemoria') {
      // solo il giorno stesso, senza il preavviso di 3 giorni (es. "Ricorda a Luca")
      const when = at(it.date, EARLY_HOUR, 0);
      if (when > now) out.push({ id: notificationId(`${it.key}|0`), at: when, title: heading[it.source], body: it.title });
      continue;
    }
    const early = at(addDays(it.date, -EARLY_DAYS), EARLY_HOUR, 0);
    const sameDay = at(it.date, SAME_DAY_HOUR, SAME_DAY_MIN);
    if (early > now) out.push({ id: notificationId(`${it.key}|3`), at: early, title: heading[it.source], body: `${it.title}: tra ${EARLY_DAYS} giorni` });
    if (sameDay > now) out.push({ id: notificationId(`${it.key}|0`), at: sameDay, title: heading[it.source], body: `${it.title}: oggi` });
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime()).slice(0, NOTIFY_MAX);
}
