// Uscite in arrivo e liquidità giorno per giorno sui prossimi 12 mesi, dalle sole voci note:
// scadenze (con tutte le ricorrenze), rate dei finanziamenti, fatture aperte, F24 e IMU.
// Rispetto al gestionale desktop di partenza corregge tre errori: le scadenze già passate e non pagate
// non bloccano più la curva (si contano subito, a parte), le ricorrenze si ripetono per tutto il periodo,
// e KPI e curva usano esattamente le stesse voci.
import type { Db } from '../db/database';
import { addDays, todayIso } from './dates';
import { agenda, loansWithStatus, loanScopeOf, netWorth, type AgendaItem } from './planRepo';
import { listCredit } from './finance';
import type { Scope } from './types';

export interface Outlook {
  start_cents: number; // liquidità di oggi
  overdue_cents: number; // scadute e non ancora segnate come fatte (negativo = da pagare)
  overdue_count: number;
  out7_cents: number; // uscite note nei prossimi 7 giorni (positivo)
  out30_cents: number;
  out365_cents: number;
  in365_cents: number; // entrate note nei prossimi 12 mesi
  min30: { date: string; cents: number }; // saldo più basso nei prossimi 30 giorni
  min365: { date: string; cents: number };
  first_negative: string | null; // primo giorno in cui la liquidità va sotto zero
  interest_year_cents: number; // interessi annui stimati su finanziamenti e fidi usati
  curve: { x: string; y: number }[]; // un punto al giorno, da oggi a +365
  items: AgendaItem[];
}

export function outlook(db: Db, today = todayIso(), scope?: Scope | null, days = 365, selected?: number[] | null): Outlook {
  const end = addDays(today, days);
  const sel = selected && selected.length ? selected : null;
  // con dei conti scelti: solo scadenze e rate che passano da quei conti
  const loanAcc = new Map(sel ? loansWithStatus(db, today).map((l) => [l.id, l.account_id] as const) : []);
  const accOf = (i: AgendaItem) => i.reminder?.account_id ?? (i.loan_id != null ? loanAcc.get(i.loan_id) : null) ?? null;
  const items = agenda(db, today, end).filter((i) => i.amount_cents != null && (!scope || i.scope === scope) && (!sel || (accOf(i) != null && sel.includes(accOf(i)!))));
  const start = netWorth(db, today, scope ?? null, sel).liquidity_cents;
  const overdue = items.filter((i) => i.date < today);
  const overdueSum = overdue.reduce((s, i) => s + i.amount_cents!, 0);
  const sumOut = (to: string) => items.filter((i) => i.date >= today && i.date <= to && i.amount_cents! < 0).reduce((s, i) => s - i.amount_cents!, 0);

  // le scadute si considerano da pagare oggi: meglio una curva prudente che una troppo ottimista
  const byDay = new Map<string, number>();
  for (const i of items) {
    const d = i.date < today ? today : i.date;
    byDay.set(d, (byDay.get(d) ?? 0) + i.amount_cents!);
  }
  const curve: { x: string; y: number }[] = [];
  let bal = start;
  let min30 = { date: today, cents: Number.POSITIVE_INFINITY };
  let min365 = { date: today, cents: Number.POSITIVE_INFINITY };
  let firstNeg: string | null = null;
  for (let k = 0; k <= days; k++) {
    const d = addDays(today, k);
    bal += byDay.get(d) ?? 0;
    curve.push({ x: d, y: bal });
    if (k <= 30 && bal < min30.cents) min30 = { date: d, cents: bal };
    if (bal < min365.cents) min365 = { date: d, cents: bal };
    if (bal < 0 && !firstNeg) firstNeg = d;
  }

  const loans = loansWithStatus(db, today).filter((l) => (!scope || loanScopeOf(db, l) === scope) && (!sel || (l.account_id != null && sel.includes(l.account_id))));
  const loanInterest = loans.reduce((s, l) => s + (l.status.residual_cents * l.annual_rate) / 100, 0);
  const credit = listCredit(db, today).reduce((s, c) => s + (c.used * c.rate) / 100, 0);

  return {
    start_cents: start,
    overdue_cents: overdueSum,
    overdue_count: overdue.length,
    out7_cents: sumOut(addDays(today, 7)),
    out30_cents: sumOut(addDays(today, 30)),
    out365_cents: sumOut(end),
    in365_cents: items.filter((i) => i.date >= today && i.amount_cents! > 0).reduce((s, i) => s + i.amount_cents!, 0),
    min30,
    min365,
    first_negative: firstNeg,
    interest_year_cents: Math.round(loanInterest + (scope === 'casa' || sel ? 0 : credit)),
    curve,
    items,
  };
}
