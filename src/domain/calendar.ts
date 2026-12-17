// Calendario del mese: entrate e uscite giorno per giorno, più scadenze e rate in arrivo.
import type { Db } from '../db/database';
import { agenda, type AgendaItem } from './planRepo';
import { todayIso } from './dates';

export interface CalendarDay {
  date: string;
  income_cents: number;
  expense_cents: number;
  count: number;
  /** scadenze e rate da qui in avanti (non quelle passate: per quelle ci sono i movimenti) */
  planned: AgendaItem[];
}

export interface CalendarMonth {
  month: string;
  /** giorno della settimana del 1° (lunedì = 0) */
  offset: number;
  days: CalendarDay[];
  income_cents: number;
  expense_cents: number;
  planned_cents: number;
  /** quanto entra e quanto esce tra le voci in arrivo (entrambi positivi) */
  planned_in_cents: number;
  planned_out_cents: number;
}

export function calendarMonth(db: Db, month: string, today = todayIso(), accountId?: number | number[] | null): CalendarMonth {
  const ids = accountId == null ? [] : Array.isArray(accountId) ? accountId : [accountId];
  const [y, m] = month.split('-').map(Number);
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const from = `${month}-01`;
  const to = `${month}-${String(n).padStart(2, '0')}`;
  const days: CalendarDay[] = Array.from({ length: n }, (_, i) => ({
    date: `${month}-${String(i + 1).padStart(2, '0')}`,
    income_cents: 0,
    expense_cents: 0,
    count: 0,
    planned: [],
  }));
  const rows = db.all<{ date: string; amount_cents: number; flow: number }>(
    `SELECT date, amount_cents, CASE WHEN is_transfer = 0 THEN 1 ELSE 0 END AS flow FROM transactions
      WHERE date BETWEEN ? AND ? ${ids.length ? `AND account_id IN (${ids.map(() => '?').join(',')})` : ''}`,
    [from, to, ...ids],
  );
  let inc = 0, exp = 0;
  for (const r of rows) {
    const d = days[Number(r.date.slice(8, 10)) - 1];
    d.count++;
    if (!r.flow) continue;
    if (r.amount_cents > 0) { d.income_cents += r.amount_cents; inc += r.amount_cents; }
    else { d.expense_cents -= r.amount_cents; exp -= r.amount_cents; }
  }
  let planned = 0, plannedIn = 0, plannedOut = 0;
  if (to >= today) {
    for (const it of agenda(db, from < today ? today : from, to)) {
      // con dei conti scelti in alto: solo scadenze e rate che partono da quei conti
      if (ids.length && (it.account_id == null || !ids.includes(it.account_id))) continue;
      // le scadenze già passate restano in agenda come "prossima": nel calendario le mostro oggi
      const date = it.date < today ? today : it.date;
      if (date < from || date > to) continue;
      days[Number(date.slice(8, 10)) - 1].planned.push(it);
      const c = it.amount_cents ?? 0;
      planned += c;
      if (c > 0) plannedIn += c;
      else plannedOut -= c;
    }
  }
  const offset = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  return { month, offset, days, income_cents: inc, expense_cents: exp, planned_cents: planned, planned_in_cents: plannedIn, planned_out_cents: plannedOut };
}
