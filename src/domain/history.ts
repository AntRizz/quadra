// Patrimonio netto nel tempo, ricostruito a fine mese dai dati che l'app ha già:
// saldi dei conti alla data, valore degli investimenti (ultima valutazione fino a quella data più i
// versamenti successivi), debito residuo dei finanziamenti dal piano di ammortamento, saldi negativi
// delle carte. Non serve salvare nulla: cambia un movimento vecchio e il grafico si corregge da solo.
// Crediti e debiti verso persone e salvadanai non entrano nello storico (contano solo oggi).
import type { Db } from '../db/database';
import { addMonths, todayIso } from './dates';
import { listAccounts } from './repo';
import { listLoans, loanScopeOf, settledInstallments } from './planRepo';
import { amortization, loanStatus } from './plans';
import { isLiquid, LIQUID_KINDS, type Scope } from './types';


export interface NetWorthPoint {
  date: string; // fine mese (o oggi per il mese in corso)
  liquidity_cents: number;
  investments_cents: number;
  debts_cents: number;
  net_cents: number;
}

function monthEnd(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
}

/** Mese del primo dato utile: primo movimento, apertura di un conto o inizio di un finanziamento. */
export function firstDataMonth(db: Db): string | null {
  const r = db.get<{ d: string | null }>(
    `SELECT MIN(d) AS d FROM (
       SELECT MIN(date) AS d FROM transactions
       UNION ALL SELECT MIN(opening_date) FROM accounts WHERE opening_date IS NOT NULL
       UNION ALL SELECT MIN(date) FROM valuations)`,
  );
  return r?.d ? r.d.slice(0, 7) : null;
}

export function netWorthHistory(db: Db, months = 24, today = todayIso(), scope?: Scope | null, selected?: number[] | null): NetWorthPoint[] {
  const first = firstDataMonth(db);
  if (!first) return [];
  const sel = selected && selected.length ? selected : null;
  const accounts = listAccounts(db, true).filter((a) => a.currency === 'EUR' && (!scope || (a.scope ?? 'casa') === scope) && (!sel || sel.includes(a.id)));
  const loans = listLoans(db, true).filter((l) => (!scope || loanScopeOf(db, l) === scope) && (!sel || (l.account_id != null && sel.includes(l.account_id))));
  // tutti i movimenti in memoria una volta sola, ordinati per data
  const txs = db.all<{ account_id: number; date: string; amount_cents: number }>('SELECT account_id, date, amount_cents FROM transactions ORDER BY date');
  const vals = db.all<{ account_id: number; date: string; value_cents: number }>('SELECT account_id, date, value_cents FROM valuations ORDER BY date');

  // rate da pagare a oggi: non risultano pagate nemmeno nei mesi prima
  const settled = new Map(loans.map((l) => [l.id, settledInstallments(db, l, today)] as const));
  const out: NetWorthPoint[] = [];
  const cur = today.slice(0, 7);
  for (let k = months - 1; k >= 0; k--) {
    const month = addMonths(`${cur}-01`, -k, 1).slice(0, 7);
    if (month < first) continue;
    const at = month === cur ? today : monthEnd(month);
    let liq = 0;
    let inv = 0;
    let debts = 0;
    let vouchers = 0;
    let savings = 0;
    for (const a of accounts) {
      if (a.opening_date && a.opening_date > at && !txs.some((t) => t.account_id === a.id && t.date <= at)) continue;
      let bal = a.opening_balance_cents;
      for (const t of txs) {
        if (t.date > at) break;
        if (t.account_id === a.id) bal += t.amount_cents;
      }
      if (isLiquid(a)) liq += bal;
      else if (LIQUID_KINDS.has(a.kind)) savings += bal; // conto deposito: patrimonio, non liquidità
      else if (a.kind === 'buoni') vouchers += Math.max(0, bal);
      else if (a.kind === 'investimenti' || a.kind === 'previdenza') {
        const v = vals.filter((x) => x.account_id === a.id && x.date <= at).at(-1);
        if (v) {
          const after = txs.filter((t) => t.account_id === a.id && t.date > v.date && t.date <= at).reduce((s, t) => s + t.amount_cents, 0);
          inv += v.value_cents + after;
        } else inv += bal;
      } else if (bal < 0) debts -= bal;
    }
    for (const l of loans) {
      // il debito esiste da un mese prima della prima rata (quando arrivano i soldi)
      if (addMonths(l.first_date, -1) > at) continue;
      const paidNow = settled.get(l.id)!;
      const paid = at === today ? paidNow : new Set(amortization(l).filter((r) => r.date <= at && paidNow.has(r.n)).map((r) => r.n));
      debts += loanStatus(l, at, paid).residual_cents;
    }
    out.push({ date: at, liquidity_cents: liq, investments_cents: inv, debts_cents: debts, net_cents: liq + savings + inv + vouchers - debts });
  }
  return out;
}
