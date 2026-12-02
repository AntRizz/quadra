// Ambiti Casa / Impresa / Insieme (modello deciso con Anto il 26/11/2026).
// - Il conto dice dove stanno i soldi; la categoria dice di chi è la spesa o l'entrata (senza categoria: il conto).
// - Se i due ambiti non coincidono è un "uso incrociato": il movimento conta nell'ambito della categoria
//   e nell'altro compare un prelievo o un apporto implicito del titolare (tipo 'ext').
// - Le spese promiscue (telefono, auto, luce) si dividono con una percentuale per categoria scelta dall'utente.
import type { Db } from '../db/database';
import type { Scope } from './types';

export type ScopeView = Scope | 'tutto'; // 'tutto' si mostra come "Insieme"
export const SCOPE_LABEL: Record<ScopeView, string> = { tutto: 'Insieme', casa: 'Casa', impresa: 'Impresa' };

// ---------- Quote delle spese promiscue ----------

const SKEY = 'category_shares';

/** Quota dell'impresa per categoria, in percentuale (0–100). Assente = nessuna scelta ancora. */
export function categoryShares(db: Db): Record<number, number> {
  try {
    return JSON.parse(db.getMeta(SKEY) ?? '{}') as Record<number, number>;
  } catch {
    return {};
  }
}

export function setCategoryShare(db: Db, categoryId: number, pct: number | null) {
  const s = categoryShares(db);
  if (pct == null) delete s[categoryId];
  else s[categoryId] = Math.max(0, Math.min(100, Math.round(pct * 10) / 10));
  db.setMeta(SKEY, JSON.stringify(s));
}

/** Categorie di casa che spesso servono anche all'impresa: alla prima spesa l'app chiede la quota. */
export const PROMISCUOUS = ['Internet e telefono', 'Luce', 'Gas', 'Acqua', 'Carburante', 'Assicurazione RC auto', 'Revisione e tagliandi', 'Bollo auto', 'Rata auto', 'Pedaggi e parcheggi'];

/** Va chiesta la quota? Solo se c'è un'impresa, la categoria è promiscua e non è mai stata scelta. */
export function shouldAskShare(db: Db, categoryId: number | null): { id: number; name: string } | null {
  if (categoryId == null || !db.getMeta('business_profile')) return null;
  const c = db.get<{ id: number; name: string; scope: string }>('SELECT id, name, scope FROM categories WHERE id = ?', [categoryId]);
  if (!c || c.scope === 'impresa' || !PROMISCUOUS.includes(c.name)) return null;
  return categoryShares(db)[c.id] === undefined ? { id: c.id, name: c.name } : null;
}

// ---------- Gambe di un movimento per ambito ----------

export interface Leg {
  id: number;
  account_id: number;
  date: string;
  amount_cents: number;
  description: string;
  category_id: number | null;
  kind: 'flow' | 'ext' | 'skip';
}

interface Row {
  id: number;
  account_id: number;
  date: string;
  amount_cents: number;
  description: string;
  category_id: number | null;
  is_transfer: number;
  transfer_peer_id: number | null;
  plan_ref: string | null;
  acc_scope: string | null;
  cat_scope: string | null;
  peer_scope: string | null;
  peer_account: number | null;
  parent_id: number | null;
}

/** Parte del movimento che spetta all'impresa (con segno). */
export function impresaPart(amount: number, accScope: Scope, catScope: Scope | null, sharePct: number | undefined): number {
  if (sharePct !== undefined && catScope !== 'impresa') return Math.round((amount * sharePct) / 100);
  return (catScope ?? accScope) === 'impresa' ? amount : 0;
}

/**
 * Movimenti del periodo visti da un ambito. Senza ambito ('tutto' o null): i movimenti come sono,
 * con i giroconti esclusi. Con un ambito: la sua quota come flusso, e il passaggio di soldi con l'altro ambito come 'ext'.
 */
export function legs(db: Db, from: string, to: string, scope: ScopeView | null | undefined, accountId?: number | null, accountIds?: number[] | null): Leg[] {
  const sel = accountIds && accountIds.length ? new Set(accountIds) : null;
  const rows0 = db.all<Row>(
    `SELECT t.id, t.account_id, t.date, t.amount_cents, t.description, t.category_id, t.is_transfer, t.transfer_peer_id, t.plan_ref,
            a.scope AS acc_scope, c.scope AS cat_scope, c.parent_id, pa.scope AS peer_scope, p.account_id AS peer_account
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       LEFT JOIN categories c ON c.id = t.category_id
       LEFT JOIN transactions p ON p.id = t.transfer_peer_id
       LEFT JOIN accounts pa ON pa.id = p.account_id
      WHERE t.date BETWEEN ? AND ? ${accountId ? 'AND t.account_id = ?' : ''}`,
    accountId ? [from, to, accountId] : [from, to],
  );
  // conti scelti in alto: solo i loro movimenti; un giroconto con un conto non scelto diventa "ext" (soldi che entrano o escono dalla selezione)
  const rows = sel ? rows0.filter((r) => sel.has(r.account_id)) : rows0;
  const sc = scope && scope !== 'tutto' ? scope : null;
  const shares = sc ? categoryShares(db) : {};
  const out: Leg[] = [];
  for (const r of rows) {
    const base = { id: r.id, account_id: r.account_id, date: r.date, description: r.description, category_id: r.category_id };
    const acc = (r.acc_scope ?? 'casa') as Scope;
    if (r.is_transfer) {
      const unmatched = (r.transfer_peer_id == null && r.plan_ref == null) || (sel != null && r.peer_account != null && !sel.has(r.peer_account));
      if (!sc) out.push({ ...base, amount_cents: r.amount_cents, kind: unmatched ? 'ext' : 'skip' });
      else if (acc === sc) out.push({ ...base, amount_cents: r.amount_cents, kind: unmatched || (r.peer_scope != null && r.peer_scope !== sc) ? 'ext' : 'skip' });
      continue;
    }
    if (!sc) {
      out.push({ ...base, amount_cents: r.amount_cents, kind: 'flow' });
      continue;
    }
    const share = r.category_id != null ? (shares[r.category_id] ?? (r.parent_id != null ? shares[r.parent_id] : undefined)) : undefined;
    const imp = impresaPart(r.amount_cents, acc, (r.cat_scope as Scope | null) ?? null, r.category_id != null ? share : undefined);
    const mine = sc === 'impresa' ? imp : r.amount_cents - imp;
    if (mine !== 0) out.push({ ...base, amount_cents: mine, kind: 'flow' });
    // soldi passati tra i due ambiti: se il conto è mio pago anche la parte dell'altro (prelievo), altrimenti mi arriva un apporto
    const moved = acc === sc ? r.amount_cents - mine : -mine;
    if (moved !== 0) out.push({ ...base, amount_cents: moved, kind: 'ext' });
  }
  return out;
}

/** Riepilogo di un ambito: risultato e soldi passati con l'altro ambito (per la card Quadratura). */
export interface ScopeSummary {
  income: number;
  expense: number;
  result: number;
  from_other: number; // netto dei passaggi dall'altro ambito (+ ricevuto, − dato)
  ext_other: number; // movimenti verso conti fuori dall'app (giroconti senza coppia)
  account_change: number; // variazione dei saldi dei conti dell'ambito
}

export function scopeSummary(db: Db, from: string, to: string, scope: ScopeView): ScopeSummary {
  let income = 0, expense = 0, ext = 0, outside = 0;
  for (const l of legs(db, from, to, scope)) {
    if (l.kind === 'flow') l.amount_cents > 0 ? (income += l.amount_cents) : (expense -= l.amount_cents);
    else if (l.kind === 'ext') ext += l.amount_cents;
  }
  // i giroconti senza l'altra metà sono soldi verso conti fuori dall'app, non verso l'altro ambito
  const sc = scope === 'tutto' ? null : scope;
  outside = db.get<{ s: number }>(
    `SELECT COALESCE(SUM(t.amount_cents),0) AS s FROM transactions t JOIN accounts a ON a.id = t.account_id
     WHERE t.is_transfer = 1 AND t.transfer_peer_id IS NULL AND t.plan_ref IS NULL AND t.date BETWEEN ? AND ? ${sc ? 'AND a.scope = ?' : ''}`,
    sc ? [from, to, sc] : [from, to],
  )!.s;
  const change = db.get<{ s: number }>(
    `SELECT COALESCE(SUM(t.amount_cents),0) AS s FROM transactions t JOIN accounts a ON a.id = t.account_id
     WHERE t.date BETWEEN ? AND ? ${sc ? 'AND a.scope = ?' : ''}`,
    sc ? [from, to, sc] : [from, to],
  )!.s;
  return { income, expense, result: income - expense, from_other: sc ? ext - outside : 0, ext_other: outside, account_change: change };
}

export interface Quadratura {
  casa: ScopeSummary;
  impresa: ScopeSummary;
  insieme: ScopeSummary;
  ok_sum: boolean; // Casa + Impresa = Insieme
  ok_balance: boolean; // per ogni ambito: risultato + passaggi + esterni = variazione dei conti
  unmatched_transfers: number; // giroconti con una gamba sola
  owner_net: number; // conto del titolare: quanto l'impresa ha dato alla famiglia, al netto degli apporti
}

export function quadratura(db: Db, from: string, to: string): Quadratura {
  const casa = scopeSummary(db, from, to, 'casa');
  const impresa = scopeSummary(db, from, to, 'impresa');
  const insieme = scopeSummary(db, from, to, 'tutto');
  const okSum = casa.income + impresa.income === insieme.income && casa.expense + impresa.expense === insieme.expense;
  const bal = (s: ScopeSummary) => s.result + s.from_other + s.ext_other === s.account_change;
  return {
    casa,
    impresa,
    insieme,
    ok_sum: okSum,
    ok_balance: bal(casa) && bal(impresa) && bal(insieme),
    unmatched_transfers: casa.ext_other !== 0 || impresa.ext_other !== 0 ? db.get<{ n: number }>(
      'SELECT COUNT(*) AS n FROM transactions WHERE is_transfer = 1 AND transfer_peer_id IS NULL AND plan_ref IS NULL AND date BETWEEN ? AND ?', [from, to])!.n : 0,
    owner_net: casa.from_other,
  };
}
