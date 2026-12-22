// Dati della prima parte del report PDF: la panoramica, come nel cruscotto (cifre, torte, conti).
import type { Db } from '../db/database';
import * as st from './stats';
import { netWorth } from './planRepo';
import { available } from './available';
import { listAccounts } from './repo';
import { marketValue } from './investRepo';
import { isValued } from './types';
import { reportRange, type ReportPeriod } from './periodReport';
import { todayIso } from './dates';
import { groupColor } from './groupColors';

export interface OverviewSlice { label: string; cents: number; color: string }
export interface Overview {
  net_worth_cents: number;
  liquidity_cents: number;
  free_cents: number;
  committed_cents: number;
  committed_until: string;
  income_cents: number;
  expense_cents: number;
  spese: OverviewSlice[];
  entrate: OverviewSlice[];
  conti: OverviewSlice[];
}

/** Gli stessi colori delle torte del cruscotto (tema chiaro). */
export const PIE_COLORS = ['#296c97', '#bb5c40', '#2f9a9e', '#d29b41', '#924e87', '#8aa33a', '#782c39', '#9f85aa'];
const OTHER = '#a8a29b';

/** Il colore scelto per il conto; se non ne è stato scelto uno, uno fisso per quel conto. */
export function accountColor(a: { id: number; color?: string | null }): string {
  return a.color || PIE_COLORS[(a.id - 1) % PIE_COLORS.length];
}

/** Fette del report: ogni gruppo ha il suo colore, lo stesso della torta nell'app. */
function pie(rows: { id: number | null; label: string; cents: number }[]): OverviewSlice[] {
  const head: OverviewSlice[] = rows.slice(0, PIE_COLORS.length).map((r) => ({ label: r.label, cents: r.cents, color: groupColor(r.id == null ? null : r.label).hex }));
  const rest = rows.slice(PIE_COLORS.length);
  if (rest.length) head.push({ label: 'Tutto il resto', cents: rest.reduce((s, r) => s + r.cents, 0), color: OTHER });
  return head;
}

export function overview(db: Db, p: ReportPeriod, today = todayIso(), accounts?: number[] | null): Overview {
  const r = reportRange(p, today, accounts, db);
  const tot = st.totals(db, r);
  const free = available(db, '1M', today, accounts);
  const sel = accounts?.length ? new Set(accounts) : null;
  return {
    net_worth_cents: netWorth(db, today, null, accounts).net_cents,
    liquidity_cents: free.liquidity_cents,
    free_cents: free.free_cents, // sotto zero: le uscite in arrivo superano la liquidità
    committed_cents: free.committed_cents,
    committed_until: free.end,
    income_cents: tot.income_cents,
    expense_cents: tot.expense_cents,
    spese: pie(st.breakdown(db, r, 'uscite')),
    entrate: pie(st.breakdown(db, r, 'entrate')),
    conti: listAccounts(db)
      .filter((a) => a.currency === 'EUR' && (!sel || sel.has(a.id)))
      .map((a) => ({ label: a.name, cents: isValued(a.kind) ? marketValue(db, a) : a.balance_cents, color: accountColor(a) })),
  };
}
