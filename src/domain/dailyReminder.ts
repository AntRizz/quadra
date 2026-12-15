// Promemoria gentile "Hai fatto qualche spesa oggi?" alle 14 e alle 22 (ora del telefono).
// Funzioni pure, provate nei test: il telefono (platform/notify.ts) le programma, l'iPhone le riceve dal Calendario.
// Non invadente: se hai già segnato qualcosa nella fascia, il promemoria di quella fascia oggi non arriva.
import { notificationId, type PlannedNotification } from './notifyPlan';
import { addDays } from './dates';

/** Ore dei due promemoria e da che ora conta un movimento già segnato per saltare quella fascia. */
export const DAILY_SLOTS = [
  { hour: 14, since: 0 },
  { hour: 22, since: 14 },
] as const;

/** Quanti giorni in avanti si programmano: se Quadra non si apre per due settimane, i promemoria si fermano da soli. */
export const DAILY_DAYS = 14;

/** Cosa fare al tocco sulla notifica: aprire il nuovo movimento. */
export const OPEN_NEW = 'nuovo';

const PREF = 'daily_reminder'; // meta: 'off' = spento dall'utente

const TEXTS: Record<number, string[]> = {
  14: [
    'Ciao! Hai fatto qualche spesa oggi? Segnala su Quadra.',
    'Ciao! Una spesa stamattina? Segnala su Quadra in un attimo.',
    'Pausa pranzo: se hai speso qualcosa, segnalo su Quadra.',
  ],
  22: [
    'Prima di chiudere la giornata: hai fatto qualche spesa oggi? Segnala su Quadra.',
    'Buonasera! Qualche spesa oggi? Segnala su Quadra, ci vuole un attimo.',
    'Ultimo sguardo alla giornata: hai speso qualcosa? Segnala su Quadra.',
  ],
};

export interface DailyPref {
  getMeta(key: string): string | null;
  setMeta(key: string, value: string): void;
}

export function dailyReminderWanted(db: Pick<DailyPref, 'getMeta'>): boolean {
  return db.getMeta(PREF) !== 'off';
}

export function setDailyReminderWanted(db: Pick<DailyPref, 'setMeta'>, on: boolean) {
  db.setMeta(PREF, on ? 'on' : 'off');
}

function localIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function at(date: string, h: number): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d, h, 0, 0, 0);
}

/** created_at di SQLite (UTC, "AAAA-MM-GG HH:MM:SS") → Date. */
export function sqliteUtc(s: string | null | undefined): Date | null {
  if (!s) return null;
  const d = new Date(`${s.replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Promemoria dei prossimi giorni. `lastEntry` = quando è stato segnato l'ultimo movimento:
 * oggi il promemoria delle 14 salta se hai segnato qualcosa da mezzanotte, quello delle 22 se l'hai fatto dalle 14.
 */
export function planDailyReminders(now: Date, lastEntry: Date | null, days = DAILY_DAYS): PlannedNotification[] {
  const out: PlannedNotification[] = [];
  const today = localIso(now);
  for (let i = 0; i < days; i++) {
    const date = addDays(today, i);
    for (const slot of DAILY_SLOTS) {
      const when = at(date, slot.hour);
      if (when <= now) continue;
      if (i === 0 && lastEntry && lastEntry >= at(date, slot.since)) continue;
      const texts = TEXTS[slot.hour];
      const day = Number(date.slice(8, 10));
      out.push({ id: notificationId(`daily|${date}|${slot.hour}`), at: when, title: 'Quadra', body: texts[day % texts.length], open: OPEN_NEW });
    }
  }
  return out;
}

/** iPhone: evento ripetuto ogni giorno alle 14 e alle 22 con avviso, da aggiungere al Calendario. */
export function dailyReminderIcs(startDate: string, appUrl: string, stamp = new Date()): string {
  const dtstamp = stamp.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const day = startDate.replace(/-/g, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Quadra//Finanza personale//IT', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  for (const slot of DAILY_SLOTS) {
    const text = TEXTS[slot.hour][0];
    lines.push(
      'BEGIN:VEVENT',
      `UID:quadra-spese-${slot.hour}@quadra`,
      `DTSTAMP:${dtstamp}`,
      // ora "fluttuante" (senza fuso): resta alle 14 e alle 22 del telefono anche quando si viaggia o cambia l'ora legale
      `DTSTART:${day}T${String(slot.hour).padStart(2, '0')}0000`,
      'DURATION:PT5M',
      'RRULE:FREQ=DAILY',
      'SUMMARY:Segna le spese su Quadra',
      `DESCRIPTION:${text.replace(/[,;]/g, (c) => `\\${c}`)}`,
      `URL:${appUrl}`,
      'TRANSP:TRANSPARENT',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${text.replace(/[,;]/g, (c) => `\\${c}`)}`,
      'TRIGGER:PT0M',
      'END:VALARM',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
