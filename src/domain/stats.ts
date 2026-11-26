// Statistiche su periodi variabili: totali, ripartizioni (torte), andamenti nel tempo, classifiche.
// Spese ed entrate escludono i giroconti; le ricariche da/verso tuoi conti che non sono nell'app
// (giroconto senza l'altra metà) sono contate a parte come "ext".
import type { Db } from '../db/database';
import { addDays, addMonths, daysBetween, todayIso } from './dates';
import { merchantKey } from './rules';
import { listAccounts } from './repo';
import { marketValue } from './investRepo';

export type Preset = '1M' | '3M' | '6M' | 'YTD' | '1A' | 'TUTTO' | 'CUSTOM';
export const PRESETS: { value: Preset; label: string }[] = [
  { value: '1M', label: '1M' },
  { value: '3M', label: '3M' },
  { value: '6M', label: '6M' },
  { value: 'YTD', label: 'Anno' },
  { value: '1A', label: '1A' },
  { value: 'TUTTO', label: 'Tutto' },
  { value: 'CUSTOM', label: '…' },
];

export interface Range {
  from: string;
  to: string;
  /** solo i conti di casa o dell'impresa; assente o 'tutto' = tutti */
  scope?: 'casa' | 'impresa' | 'tutto';
}
const scoped = (r: Range) => (r.scope && r.scope !== 'tutto' ? r.scope : null);
export type Bucket = 'day' | 'week' | 'month';

export function firstDate(db: Db): string | null {
  return db.get<{ d: string | null }>('SELECT MIN(date) AS d FROM transactions')?.d ?? null;
}

export function presetRange(db: Db, p: Preset, today = todayIso(), custom?: Range): Range {
  switch (p) {
    case '1M': return { from: addDays(addMonths(today, -1), 1), to: today };
    case '3M': return { from: addDays(addMonths(today, -3), 1), to: today };
    case '6M': return { from: addDays(addMonths(today, -6), 1), to: today };
    case 'YTD': return { from: `${today.slice(0, 4)}-01-01`, to: today };
    case '1A': return { from: addDays(addMonths(today, -12), 1), to: today };
    case 'TUTTO': return { from: firstDate(db) ?? today, to: today };
    case 'CUSTOM': return custom && custom.from <= custom.to ? custom : { from: addDays(addMonths(today, -1), 1), to: today };
  }
}

/** Il periodo di uguale durata subito prima (per i confronti). */
export function previousRange(r: Range): Range {
  const len = daysBetween(r.from, r.to) + 1;
  return { from: addDays(r.from, -len), to: addDays(r.from, -1), scope: r.scope };
}

export function bucketFor(r: Range): Bucket {
  const d = daysBetween(r.from, r.to) + 1;
  return d <= 45 ? 'day' : d <= 190 ? 'week' : 'month';
}

/** Lunedì della settimana. */
function weekStart(iso: string): string {
  const dow = (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(iso, -dow);
}
export function bucketKey(iso: string, b: Bucket): string {
  return b === 'day' ? iso : b === 'week' ? weekStart(iso) : iso.slice(0, 7);
}
function bucketKeys(r: Range, b: Bucket): string[] {
  const out: string[] = [];
  let k = bucketKey(r.from, b);
  const end = bucketKey(r.to, b);
  while (k <= end) {
    out.push(k);
    k = b === 'day' ? addDays(k, 1) : b === 'week' ? addDays(k, 7) : addMonths(`${k}-01`, 1).slice(0, 7);
  }
  return out;
}

interface TxLite {
  id: number;
  account_id: number;
  date: string;
  amount_cents: number;
  description: string;
  category_id: number | null;
  kind: 'flow' | 'ext' | 'skip';
}

/**
 * Movimenti del periodo. Con un ambito (casa o impresa) i giroconti verso l'altro ambito diventano "ext":
 * per l'impresa sono i prelievi e gli apporti del titolare, per la casa i soldi presi dall'impresa.
 */
function txIn(db: Db, r: Range, accountId?: number | null): TxLite[] {
  const sc = scoped(r);
  const params: (string | number)[] = [];
  if (sc) params.push(sc);
  params.push(r.from, r.to);
  if (accountId) params.push(accountId);
  if (sc) params.push(sc);
  return db.all<TxLite>(
    `SELECT t.id, t.account_id, t.date, t.amount_cents, t.description, t.category_id,
            CASE WHEN t.is_transfer = 0 THEN 'flow'
                 WHEN t.transfer_peer_id IS NULL AND t.plan_ref IS NULL THEN 'ext'
                 ${sc ? "WHEN pa.scope IS NOT NULL AND pa.scope <> ? THEN 'ext'" : ''}
                 ELSE 'skip' END AS kind
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       LEFT JOIN transactions p ON p.id = t.transfer_peer_id
       LEFT JOIN accounts pa ON pa.id = p.account_id
      WHERE t.date BETWEEN ? AND ? ${accountId ? 'AND t.account_id = ?' : ''} ${sc ? 'AND a.scope = ?' : ''}`,
    params,
  );
}

export interface Totals {
  income_cents: number;
  expense_cents: number;
  ext_in_cents: number;
  ext_out_cents: number;
  count: number;
  days: number;
  /** risparmio = entrate − uscite (solo flussi veri) */
  net_cents: number;
  /** quota delle entrate risparmiata; null senza entrate */
  savings_rate: number | null;
  avg_month_expense_cents: number;
  avg_day_expense_cents: number;
}

export function totals(db: Db, r: Range): Totals {
  let income = 0, expense = 0, extIn = 0, extOut = 0, count = 0;
  for (const t of txIn(db, r)) {
    if (t.kind === 'skip') continue;
    count++;
    if (t.kind === 'flow') t.amount_cents > 0 ? (income += t.amount_cents) : (expense -= t.amount_cents);
    else t.amount_cents > 0 ? (extIn += t.amount_cents) : (extOut -= t.amount_cents);
  }
  const days = daysBetween(r.from, r.to) + 1;
  return {
    income_cents: income,
    expense_cents: expense,
    ext_in_cents: extIn,
    ext_out_cents: extOut,
    count,
    days,
    net_cents: income - expense,
    savings_rate: income > 0 ? (income - expense) / income : null,
    avg_month_expense_cents: Math.round((expense / days) * 30.44),
    avg_day_expense_cents: Math.round(expense / days),
  };
}

export interface Slice {
  id: number | null;
  label: string;
  cents: number;
  count: number;
  hasChildren: boolean;
}

/** Ripartizione per gruppo di categoria, o per voce dentro un gruppo (parentId). */
export function breakdown(db: Db, r: Range, dir: 'uscite' | 'entrate', parentId?: number | null): Slice[] {
  const sign = dir === 'uscite' ? -1 : 1;
  const cats = db.all<{ id: number; name: string; parent_id: number | null }>('SELECT id, name, parent_id FROM categories');
  const byId = new Map(cats.map((c) => [c.id, c]));
  const hasKids = new Set(cats.filter((c) => c.parent_id != null).map((c) => c.parent_id!));
  const acc = new Map<number | null, Slice>();
  for (const t of txIn(db, r)) {
    if (t.kind !== 'flow' || Math.sign(t.amount_cents) !== sign) continue;
    const c = t.category_id != null ? byId.get(t.category_id) : undefined;
    let key: number | null;
    let label: string;
    if (parentId != null) {
      if (!c || (c.id !== parentId && c.parent_id !== parentId)) continue;
      key = c.id;
      label = c.id === parentId ? `${c.name} (generico)` : c.name;
    } else {
      const g = c ? (c.parent_id != null ? byId.get(c.parent_id)! : c) : undefined;
      key = g?.id ?? null;
      label = g?.name ?? 'Da categorizzare';
    }
    const s = acc.get(key) ?? { id: key, label, cents: 0, count: 0, hasChildren: parentId == null && key != null && hasKids.has(key) };
    s.cents += Math.abs(t.amount_cents);
    s.count++;
    acc.set(key, s);
  }
  return [...acc.values()].sort((a, b) => b.cents - a.cents);
}

/** Dove sono i soldi oggi: saldo positivo di ogni conto (investimenti a valore di mercato). */
export function accountShares(db: Db, scope?: Range['scope']): Slice[] {
  return listAccounts(db)
    .filter((a) => a.currency === 'EUR' && (!scope || scope === 'tutto' || (a.scope ?? 'casa') === scope))
    .map((a) => ({ id: a.id, label: a.name, cents: a.kind === 'investimenti' ? marketValue(db, a) : a.balance_cents, count: a.tx_count, hasChildren: false }))
    .filter((s) => s.cents > 0)
    .sort((a, b) => b.cents - a.cents);
}

export interface Point {
  date: string;
  cents: number;
}

/**
 * Saldo giorno per giorno (come il grafico di un titolo). Senza conto: somma dei conti in euro,
 * esclusi gli investimenti (che hanno un valore di mercato a parte).
 */
export function balanceSeries(db: Db, r: Range, accountId?: number | null): Point[] {
  const sc = scoped(r);
  const accounts = listAccounts(db).filter((a) => (accountId ? a.id === accountId : a.currency === 'EUR' && a.kind !== 'investimenti' && (!sc || (a.scope ?? 'casa') === sc)));
  const ids = accounts.map((a) => a.id);
  if (!ids.length) return [];
  const ph = ids.map(() => '?').join(',');
  const opening = accounts.reduce((s, a) => s + a.opening_balance_cents, 0);
  const before = db.get<{ s: number | null }>(`SELECT SUM(amount_cents) AS s FROM transactions WHERE account_id IN (${ph}) AND date < ?`, [...ids, r.from])?.s ?? 0;
  const daily = new Map(
    db.all<{ date: string; s: number }>(`SELECT date, SUM(amount_cents) AS s FROM transactions WHERE account_id IN (${ph}) AND date BETWEEN ? AND ? GROUP BY date`, [...ids, r.from, r.to]).map((x) => [x.date, x.s]),
  );
  const out: Point[] = [];
  let bal = opening + before;
  for (let d = r.from; d <= r.to; d = addDays(d, 1)) {
    bal += daily.get(d) ?? 0;
    out.push({ date: d, cents: bal });
  }
  return out;
}

export interface FlowBucket {
  key: string;
  income_cents: number;
  expense_cents: number;
  ext_in_cents: number;
  ext_out_cents: number;
}

export function flowSeries(db: Db, r: Range, b: Bucket = bucketFor(r)): FlowBucket[] {
  const map = new Map(bucketKeys(r, b).map((k) => [k, { key: k, income_cents: 0, expense_cents: 0, ext_in_cents: 0, ext_out_cents: 0 }]));
  for (const t of txIn(db, r)) {
    const m = map.get(bucketKey(t.date, b));
    if (!m || t.kind === 'skip') continue;
    if (t.kind === 'flow') t.amount_cents > 0 ? (m.income_cents += t.amount_cents) : (m.expense_cents -= t.amount_cents);
    else t.amount_cents > 0 ? (m.ext_in_cents += t.amount_cents) : (m.ext_out_cents -= t.amount_cents);
  }
  return [...map.values()];
}

/** Spesa (o entrata) di una categoria o gruppo per intervallo di tempo. */
export function categorySeries(db: Db, r: Range, categoryId: number | null, dir: 'uscite' | 'entrate', b: Bucket = bucketFor(r)): { key: string; cents: number }[] {
  const ids = categoryId == null ? null : new Set([categoryId, ...db.all<{ id: number }>('SELECT id FROM categories WHERE parent_id = ?', [categoryId]).map((c) => c.id)]);
  const sign = dir === 'uscite' ? -1 : 1;
  const map = new Map(bucketKeys(r, b).map((k) => [k, 0]));
  for (const t of txIn(db, r)) {
    if (t.kind !== 'flow' || Math.sign(t.amount_cents) !== sign) continue;
    if (ids ? t.category_id == null || !ids.has(t.category_id) : t.category_id != null) continue;
    const k = bucketKey(t.date, b);
    if (map.has(k)) map.set(k, map.get(k)! + Math.abs(t.amount_cents));
  }
  return [...map.entries()].map(([key, cents]) => ({ key, cents }));
}

export interface Merchant {
  name: string;
  cents: number;
  count: number;
}

/** Dove spendi di più: esercenti raggruppati come nella categorizzazione automatica. */
export function topMerchants(db: Db, r: Range, n = 10): Merchant[] {
  const acc = new Map<string, Merchant & { names: Map<string, number> }>();
  for (const t of txIn(db, r)) {
    if (t.kind !== 'flow' || t.amount_cents >= 0) continue;
    const key = merchantKey(t.description) || t.description.toLowerCase();
    const m = acc.get(key) ?? { name: t.description, cents: 0, count: 0, names: new Map() };
    m.cents -= t.amount_cents;
    m.count++;
    m.names.set(t.description, (m.names.get(t.description) ?? 0) + 1);
    acc.set(key, m);
  }
  return [...acc.values()]
    .map((m) => ({ name: [...m.names.entries()].sort((a, b) => b[1] - a[1])[0][0], cents: m.cents, count: m.count }))
    .sort((a, b) => b.cents - a.cents)
    .slice(0, n);
}

/** Spesa per giorno della settimana (lunedì = 0). */
export function weekdaySpend(db: Db, r: Range): number[] {
  const out = [0, 0, 0, 0, 0, 0, 0];
  for (const t of txIn(db, r)) {
    if (t.kind !== 'flow' || t.amount_cents >= 0) continue;
    out[(new Date(`${t.date}T00:00:00Z`).getUTCDay() + 6) % 7] -= t.amount_cents;
  }
  return out;
}

export function largestExpenses(db: Db, r: Range, n = 5): { id: number; date: string; description: string; cents: number }[] {
  return txIn(db, r)
    .filter((t) => t.kind === 'flow' && t.amount_cents < 0)
    .sort((a, b) => a.amount_cents - b.amount_cents)
    .slice(0, n)
    .map((t) => ({ id: t.id, date: t.date, description: t.description, cents: -t.amount_cents }));
}

/** Variazione percentuale rispetto al periodo prima; null se prima era zero. */
export function delta(now: number, before: number): number | null {
  return before ? (now - before) / Math.abs(before) : null;
}

// ---------- Ritmo di spesa del mese (spesa cumulata giorno per giorno) ----------

export interface MonthPace {
  month: string; // AAAA-MM
  days: number; // giorni del mese
  today: number; // giorno di oggi nel mese (1..days)
  /** spesa cumulata del mese in corso, un valore per giorno fino a oggi */
  current: number[];
  /** mese scorso, un valore per giorno del mese corrente (allineato per numero di giorno) */
  prev: number[];
  /** media degli ultimi 3 mesi completi, allineata allo stesso modo; null se non ci sono dati */
  avg3: number[] | null;
  prev_month: string;
}

function daysInMonth(ym: string): number {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Spesa cumulata per giorno del mese: valore al giorno d = speso dal 1° al d (incluso). */
function cumulative(db: Db, ym: string): number[] {
  const n = daysInMonth(ym);
  const per = new Array<number>(n).fill(0);
  for (const t of txIn(db, { from: `${ym}-01`, to: `${ym}-${String(n).padStart(2, '0')}` })) {
    if (t.kind !== 'flow' || t.amount_cents >= 0) continue;
    per[Number(t.date.slice(8, 10)) - 1] -= t.amount_cents;
  }
  for (let i = 1; i < n; i++) per[i] += per[i - 1];
  return per;
}

/** Riporta una serie cumulata alla lunghezza del mese corrente: i mesi più corti restano fermi in fondo,
 *  quelli più lunghi chiudono comunque con il loro totale nell'ultimo giorno. */
function align(c: number[], n: number): number[] {
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? c[c.length - 1] : c[Math.min(i, c.length - 1)]));
}

export function monthPace(db: Db, today = todayIso()): MonthPace {
  const month = today.slice(0, 7);
  const days = daysInMonth(month);
  const day = Number(today.slice(8, 10));
  const cur = cumulative(db, month).slice(0, day);
  const prevMonths = [1, 2, 3].map((k) => addMonths(`${month}-01`, -k).slice(0, 7));
  const first = firstDate(db);
  const series = prevMonths.filter((m) => first != null && first.slice(0, 7) <= m).map((m) => align(cumulative(db, m), days));
  const prev = series[0] ?? new Array<number>(days).fill(0);
  const avg3 = series.length >= 2 ? Array.from({ length: days }, (_, i) => Math.round(series.reduce((s, c) => s + c[i], 0) / series.length)) : null;
  return { month, days, today: day, current: cur, prev, avg3, prev_month: prevMonths[0] };
}
