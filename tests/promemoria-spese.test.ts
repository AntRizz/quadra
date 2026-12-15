import { describe, expect, it } from 'vitest';
import { DAILY_DAYS, OPEN_NEW, dailyReminderIcs, dailyReminderWanted, planDailyReminders, setDailyReminderWanted, sqliteUtc } from '../src/domain/dailyReminder';

const d = (h: number, m = 0, day = 15) => new Date(2026, 11, day, h, m);

describe('promemoria spese alle 14 e alle 22', () => {
  it('alle 10 senza movimenti: oggi 14 e 22, poi due al giorno', () => {
    const p = planDailyReminders(d(10), null);
    expect(p).toHaveLength(DAILY_DAYS * 2);
    expect(p[0].at).toEqual(d(14));
    expect(p[1].at).toEqual(d(22));
    expect(p[2].at).toEqual(d(14, 0, 16));
    expect(p.every((n) => n.open === OPEN_NEW && /spes/.test(n.body) && /Quadra/.test(n.body))).toBe(true);
    expect(new Set(p.map((n) => n.id)).size).toBe(p.length);
  });

  it('movimento segnato stamattina: salta le 14 di oggi, resta le 22', () => {
    const p = planDailyReminders(d(11), d(9));
    expect(p[0].at).toEqual(d(22));
  });

  it('movimento segnato alle 15: salta anche le 22 di oggi; domani torna normale', () => {
    const p = planDailyReminders(d(16), d(15));
    expect(p[0].at).toEqual(d(14, 0, 16));
    expect(p[1].at).toEqual(d(22, 0, 16));
  });

  it('movimento di ieri non salta nulla; dopo le 22 si parte da domani', () => {
    expect(planDailyReminders(d(10), d(21, 0, 14))[0].at).toEqual(d(14));
    expect(planDailyReminders(d(22, 30), null)[0].at).toEqual(d(14, 0, 16));
  });

  it('acceso per default, si spegne', () => {
    const meta = new Map<string, string>();
    const db = { getMeta: (k: string) => meta.get(k) ?? null, setMeta: (k: string, v: string) => void meta.set(k, v) };
    expect(dailyReminderWanted(db)).toBe(true);
    setDailyReminderWanted(db, false);
    expect(dailyReminderWanted(db)).toBe(false);
  });

  it('created_at di SQLite è UTC', () => {
    expect(sqliteUtc('2026-12-15 13:00:00')?.toISOString()).toBe('2026-12-15T13:00:00.000Z');
    expect(sqliteUtc(null)).toBeNull();
  });

  it('iPhone: calendario con due eventi giornalieri alle 14 e alle 22 con avviso', () => {
    const ics = dailyReminderIcs('2026-12-15', 'https://example.org/quadra/?nuovo');
    expect(ics).toContain('DTSTART:20261215T140000');
    expect(ics).toContain('DTSTART:20261215T220000');
    expect(ics.match(/RRULE:FREQ=DAILY/g)).toHaveLength(2);
    expect(ics.match(/BEGIN:VALARM/g)).toHaveLength(2);
    expect(ics).not.toMatch(/\d{8}T\d{6}Z\r\nDURATION/);
  });
});
