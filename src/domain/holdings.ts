// Titoli dentro un conto di investimento: acquisti, vendite e dividendi.
// Prezzo medio di carico (PMA) col costo medio ponderato, commissioni d'acquisto incluse nel costo
// (come fanno i broker italiani in regime amministrato); plusvalenza realizzata = incasso netto − PMA × quote.
// Le imposte (26%, 12,5% sui titoli di Stato) non vengono trattenute qui: i valori sono lordi.
import type { Db } from '../db/database';
import { todayIso } from './dates';

export type AssetClass = 'azioni' | 'etf' | 'obbligazioni' | 'titoli_stato' | 'fondi' | 'liquidita' | 'crypto' | 'altro';
export const ASSET_CLASSES: { value: AssetClass; label: string }[] = [
  { value: 'etf', label: 'ETF' },
  { value: 'azioni', label: 'Azioni' },
  { value: 'obbligazioni', label: 'Obbligazioni' },
  { value: 'titoli_stato', label: 'Titoli di Stato' },
  { value: 'fondi', label: 'Fondi' },
  { value: 'liquidita', label: 'Liquidità e monetari' },
  { value: 'crypto', label: 'Cripto' },
  { value: 'altro', label: 'Altro' },
];
export const classLabel = (c: string) => ASSET_CLASSES.find((x) => x.value === c)?.label ?? c;

export type OpKind = 'acquisto' | 'vendita' | 'dividendo';

export interface Security {
  symbol: string;
  name: string | null;
  asset_class: AssetClass;
  price: number | null; // euro per quota
  price_date: string | null;
}

export interface HoldingOp {
  id: number;
  account_id: number;
  date: string;
  kind: OpKind;
  symbol: string;
  quantity: number;
  price: number;
  fees_cents: number;
  amount_cents: number | null; // solo dividendi: importo incassato
  notes: string | null;
}

export interface OpInput {
  account_id: number;
  date: string;
  kind: OpKind;
  symbol: string;
  name?: string | null;
  asset_class?: AssetClass;
  quantity: number;
  price: number;
  fees_cents?: number;
  amount_cents?: number | null;
  notes?: string | null;
}

export class HoldingError extends Error {}

const cents = (eur: number) => Math.round(eur * 100);
const EPS = 1e-9;

export function listSecurities(db: Db): Security[] {
  return db.all<Security>('SELECT * FROM securities ORDER BY symbol');
}

export function getSecurity(db: Db, symbol: string): Security | undefined {
  return db.get<Security>('SELECT * FROM securities WHERE symbol = ?', [symbol.trim()]);
}

export function saveSecurity(db: Db, s: { symbol: string; name?: string | null; asset_class?: AssetClass }) {
  const sym = s.symbol.trim().toUpperCase();
  if (!sym) throw new HoldingError('Serve il simbolo o l’ISIN del titolo.');
  db.run(
    `INSERT INTO securities (symbol, name, asset_class) VALUES (?, ?, ?)
     ON CONFLICT(symbol) DO UPDATE SET name = COALESCE(excluded.name, securities.name), asset_class = excluded.asset_class`,
    [sym, s.name?.trim() || null, s.asset_class ?? getSecurity(db, sym)?.asset_class ?? 'etf'],
  );
  return sym;
}

export function setPrice(db: Db, symbol: string, price: number, date = todayIso()) {
  if (!(price > 0)) throw new HoldingError('Il prezzo deve essere maggiore di zero.');
  db.run('UPDATE securities SET price = ?, price_date = ? WHERE symbol = ?', [price, date, symbol.trim()]);
  // storico dei prezzi inseriti (uno per giorno), per vedere il titolo nel tempo
  const h = priceHistoryRaw(db);
  const sym = symbol.trim();
  h[sym] = [...(h[sym] ?? []).filter(([d]) => d !== date), [date, price] as [string, number]].sort((a, b) => a[0].localeCompare(b[0]));
  db.setMeta('price_history', JSON.stringify(h));
}

function priceHistoryRaw(db: Db): Record<string, [string, number][]> {
  try {
    return JSON.parse(db.getMeta('price_history') ?? '{}') as Record<string, [string, number][]>;
  } catch {
    return {};
  }
}

/**
 * Prezzo del titolo nel tempo: i prezzi aggiornati a mano più quelli delle operazioni (acquisti e vendite).
 * Un punto per giorno; se nello stesso giorno ci sono entrambi vale quello inserito a mano.
 */
export function priceHistory(db: Db, symbol: string): { date: string; price: number }[] {
  const map = new Map<string, number>();
  for (const o of db.all<{ date: string; price: number }>("SELECT date, price FROM holding_ops WHERE symbol = ? AND kind <> 'dividendo' AND price > 0 ORDER BY date", [symbol])) map.set(o.date, o.price);
  for (const [d, p] of priceHistoryRaw(db)[symbol] ?? []) map.set(d, p);
  const sec = getSecurity(db, symbol);
  if (sec?.price && sec.price_date) map.set(sec.price_date, sec.price);
  return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, price]) => ({ date, price }));
}

export function listOps(db: Db, accountId?: number): HoldingOp[] {
  return accountId == null
    ? db.all<HoldingOp>('SELECT * FROM holding_ops ORDER BY date DESC, id DESC')
    : db.all<HoldingOp>('SELECT * FROM holding_ops WHERE account_id = ? ORDER BY date DESC, id DESC', [accountId]);
}

export function deleteOp(db: Db, id: number) {
  const op = db.get<HoldingOp>('SELECT * FROM holding_ops WHERE id = ?', [id]);
  if (!op) return;
  db.transaction(() => {
    db.run('DELETE FROM holding_ops WHERE id = ?', [id], false);
    // togliere un acquisto non può lasciare vendite scoperte
    const bad = positionsFromOps(listOps(db, op.account_id)).some((p) => p.quantity < -EPS);
    if (bad) throw new HoldingError('Non puoi togliere questo acquisto: ci sono vendite successive che lo usano.');
  });
}

/** Toglie un titolo inserito per errore: tutte le sue operazioni in quel conto. */
export function deleteSymbol(db: Db, accountId: number, symbol: string) {
  db.run('DELETE FROM holding_ops WHERE account_id = ? AND symbol = ?', [accountId, symbol]);
}

export function addOp(db: Db, o: OpInput): number {
  const sym = saveSecurity(db, { symbol: o.symbol, name: o.name, asset_class: o.asset_class });
  if (!o.date) throw new HoldingError('Manca la data.');
  if (o.kind === 'dividendo') {
    if (!(o.amount_cents && o.amount_cents > 0)) throw new HoldingError('Scrivi l’importo del dividendo o della cedola incassata.');
  } else {
    if (!(o.quantity > 0) || !(o.price > 0)) throw new HoldingError('Quote e prezzo devono essere maggiori di zero.');
    if ((o.fees_cents ?? 0) < 0) throw new HoldingError('Le commissioni non possono essere negative.');
  }
  if (o.kind === 'vendita') {
    const held = positionsFromOps(listOps(db, o.account_id).filter((x) => x.date <= o.date)).find((p) => p.symbol === sym)?.quantity ?? 0;
    if (o.quantity > held + EPS) throw new HoldingError(`Alla data indicata hai ${fmtQty(held)} quote di ${sym}: non puoi venderne ${fmtQty(o.quantity)}.`);
  }
  const id = db.run(
    'INSERT INTO holding_ops (account_id, date, kind, symbol, quantity, price, fees_cents, amount_cents, notes) VALUES (?,?,?,?,?,?,?,?,?)',
    [o.account_id, o.date, o.kind, sym, o.kind === 'dividendo' ? 0 : o.quantity, o.kind === 'dividendo' ? 0 : o.price, o.fees_cents ?? 0, o.kind === 'dividendo' ? o.amount_cents ?? null : null, o.notes?.trim() || null],
  );
  // il prezzo dell'ultima operazione fa da prezzo corrente finché non lo aggiorni
  const s = getSecurity(db, sym);
  if (o.kind !== 'dividendo' && (!s?.price_date || s.price_date <= o.date)) setPrice(db, sym, o.price, o.date);
  return id;
}

export const fmtQty = (q: number) => q.toLocaleString('it-IT', { maximumFractionDigits: 6 });

export interface PositionCalc {
  symbol: string;
  quantity: number;
  cost_cents: number; // costo di carico delle quote ancora in mano
  realized_cents: number; // plusvalenze/minusvalenze realizzate con le vendite
  dividends_cents: number;
  fees_cents: number;
}

/** Ricostruisce quote, costo e risultati realizzati in ordine di data (costo medio ponderato). */
export function positionsFromOps(ops: HoldingOp[]): PositionCalc[] {
  const by = new Map<string, PositionCalc>();
  const sorted = [...ops].sort((a, b) => a.date.localeCompare(b.date) || kindOrder(a.kind) - kindOrder(b.kind) || a.id - b.id);
  for (const o of sorted) {
    const p = by.get(o.symbol) ?? { symbol: o.symbol, quantity: 0, cost_cents: 0, realized_cents: 0, dividends_cents: 0, fees_cents: 0 };
    by.set(o.symbol, p);
    if (o.kind === 'acquisto') {
      p.quantity += o.quantity;
      p.cost_cents += cents(o.quantity * o.price) + o.fees_cents;
      p.fees_cents += o.fees_cents;
    } else if (o.kind === 'vendita') {
      const avg = p.quantity > EPS ? p.cost_cents / p.quantity : 0;
      const q = Math.min(o.quantity, Math.max(0, p.quantity));
      const costOut = Math.round(avg * q);
      p.realized_cents += cents(o.quantity * o.price) - o.fees_cents - costOut;
      p.cost_cents -= costOut;
      p.quantity -= o.quantity;
      p.fees_cents += o.fees_cents;
      if (Math.abs(p.quantity) < EPS) {
        p.quantity = 0;
        p.cost_cents = 0;
      }
    } else {
      p.dividends_cents += o.amount_cents ?? 0;
    }
  }
  return [...by.values()];
}
const kindOrder = (k: OpKind) => (k === 'acquisto' ? 0 : k === 'dividendo' ? 1 : 2);

export interface Position extends PositionCalc {
  account_id: number;
  name: string | null;
  asset_class: AssetClass;
  pma: number; // euro per quota, commissioni comprese
  price: number | null;
  price_date: string | null;
  value_cents: number; // a prezzo corrente (o al costo se manca)
  unrealized_cents: number;
  unrealized_pct: number | null;
}

export function positions(db: Db, accountId?: number, includeClosed = false): Position[] {
  const ops = listOps(db, accountId);
  const accounts = [...new Set(ops.map((o) => o.account_id))];
  const sec = new Map(listSecurities(db).map((s) => [s.symbol, s]));
  const out: Position[] = [];
  for (const acc of accounts) {
    for (const p of positionsFromOps(ops.filter((o) => o.account_id === acc))) {
      if (!includeClosed && p.quantity <= EPS) continue;
      const s = sec.get(p.symbol);
      const value = s?.price != null ? cents(p.quantity * s.price) : p.cost_cents;
      out.push({
        ...p,
        account_id: acc,
        name: s?.name ?? null,
        asset_class: (s?.asset_class ?? 'altro') as AssetClass,
        pma: p.quantity > EPS ? p.cost_cents / 100 / p.quantity : 0,
        price: s?.price ?? null,
        price_date: s?.price_date ?? null,
        value_cents: value,
        unrealized_cents: value - p.cost_cents,
        unrealized_pct: p.cost_cents > 0 ? (value - p.cost_cents) / p.cost_cents : null,
      });
    }
  }
  return out.sort((a, b) => b.value_cents - a.value_cents);
}

export interface PortfolioSummary {
  value_cents: number;
  cost_cents: number;
  unrealized_cents: number;
  realized_cents: number;
  dividends_cents: number;
  allocation: { asset_class: AssetClass; label: string; value_cents: number; share: number }[];
}

export function portfolioSummary(db: Db, accountId?: number): PortfolioSummary {
  const open = positions(db, accountId);
  const all = positionsFromOps(listOps(db, accountId));
  const value = open.reduce((s, p) => s + p.value_cents, 0);
  const cost = open.reduce((s, p) => s + p.cost_cents, 0);
  const byClass = new Map<AssetClass, number>();
  for (const p of open) byClass.set(p.asset_class, (byClass.get(p.asset_class) ?? 0) + p.value_cents);
  return {
    value_cents: value,
    cost_cents: cost,
    unrealized_cents: value - cost,
    realized_cents: all.reduce((s, p) => s + p.realized_cents, 0),
    dividends_cents: all.reduce((s, p) => s + p.dividends_cents, 0),
    allocation: [...byClass.entries()]
      .map(([c, v]) => ({ asset_class: c, label: classLabel(c), value_cents: v, share: value ? v / value : 0 }))
      .sort((a, b) => b.value_cents - a.value_cents),
  };
}
