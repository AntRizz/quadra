// Investimenti: quanto hai versato, quanto vale oggi, guadagno e rendimento annuo.
// Il saldo del conto di investimento (saldo iniziale + movimenti) è il capitale netto versato:
// versamenti in entrata, prelievi in uscita. Il valore di mercato lo inserisci tu dall'app del broker
// (es. Scalable) quando vuoi: da lì si calcolano guadagno e rendimento.
import type { Db } from '../db/database';
import { todayIso } from './dates';
import type { AccountWithBalance } from './repo';

export interface Valuation {
  id: number;
  account_id: number;
  date: string;
  value_cents: number;
}

export function setValuation(db: Db, accountId: number, date: string, value_cents: number) {
  db.run(
    'INSERT INTO valuations (account_id, date, value_cents) VALUES (?, ?, ?) ON CONFLICT(account_id, date) DO UPDATE SET value_cents = excluded.value_cents',
    [accountId, date, value_cents],
  );
}

export function deleteValuation(db: Db, id: number) {
  db.run('DELETE FROM valuations WHERE id = ?', [id]);
}

export function listValuations(db: Db, accountId: number): Valuation[] {
  return db.all<Valuation>('SELECT * FROM valuations WHERE account_id = ? ORDER BY date DESC', [accountId]);
}

export function latestValuation(db: Db, accountId: number): Valuation | null {
  return db.get<Valuation>('SELECT * FROM valuations WHERE account_id = ? ORDER BY date DESC LIMIT 1', [accountId]) ?? null;
}

/** Valore da usare nel patrimonio: l'ultima valutazione, più i movimenti successivi; altrimenti il versato. */
export function marketValue(db: Db, a: Pick<AccountWithBalance, 'id' | 'balance_cents'>): number {
  const v = latestValuation(db, a.id);
  if (!v) return a.balance_cents;
  const after = db.get<{ s: number | null }>('SELECT SUM(amount_cents) AS s FROM transactions WHERE account_id = ? AND date > ?', [a.id, v.date])?.s ?? 0;
  return v.value_cents + after;
}

export interface CashFlow {
  date: string;
  amount: number; // dal punto di vista dell'investitore: versamento negativo, valore finale positivo
}

/** Tasso interno di rendimento annuo (XIRR, base 365). null se non calcolabile. */
export function xirr(flows: CashFlow[]): number | null {
  if (flows.length < 2 || !flows.some((f) => f.amount > 0) || !flows.some((f) => f.amount < 0)) return null;
  const t0 = Date.parse(flows[0].date);
  const years = flows.map((f) => (Date.parse(f.date) - t0) / (365 * 86400000));
  const npv = (r: number) => flows.reduce((s, f, i) => s + f.amount / Math.pow(1 + r, years[i]), 0);
  // bisezione: robusta, l'NPV è monotono per flussi "versa poi riscatta"
  let lo = -0.9999;
  let hi = 10;
  let flo = npv(lo);
  const fhi = npv(hi);
  if (!isFinite(flo) || !isFinite(fhi) || flo * fhi > 0) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const fm = npv(mid);
    if (Math.abs(fm) < 1e-7) return mid;
    if (flo * fm < 0) hi = mid;
    else {
      lo = mid;
      flo = fm;
    }
  }
  return (lo + hi) / 2;
}

export interface InvestmentStatus {
  account_id: number;
  contributed_cents: number; // capitale netto versato
  value_cents: number;
  valued_at: string | null;
  gain_cents: number;
  gain_pct: number | null; // guadagno / versato
  annual_return: number | null; // XIRR
  days: number;
}

export function investmentStatus(db: Db, a: AccountWithBalance, today = todayIso()): InvestmentStatus {
  const v = latestValuation(db, a.id);
  const value = marketValue(db, a);
  const contributed = a.balance_cents;
  const txs = db.all<{ date: string; amount_cents: number }>('SELECT date, amount_cents FROM transactions WHERE account_id = ? ORDER BY date', [a.id]);
  const start = a.opening_date ?? txs[0]?.date ?? v?.date ?? today;
  const flows: CashFlow[] = [];
  if (a.opening_balance_cents) flows.push({ date: start, amount: -a.opening_balance_cents });
  for (const t of txs) flows.push({ date: t.date, amount: -t.amount_cents });
  const end = v ? (v.date > (txs.at(-1)?.date ?? '') ? v.date : today) : today;
  flows.push({ date: end, amount: value });
  flows.sort((x, y) => x.date.localeCompare(y.date));
  const days = Math.round((Date.parse(end) - Date.parse(flows[0].date)) / 86400000);
  // sotto i 3 mesi il rendimento annualizzato è fuorviante
  const annual = v && days >= 90 ? xirr(flows) : null;
  return {
    account_id: a.id,
    contributed_cents: contributed,
    value_cents: value,
    valued_at: v?.date ?? null,
    gain_cents: value - contributed,
    gain_pct: contributed > 0 && v ? (value - contributed) / contributed : null,
    annual_return: annual,
    days,
  };
}
