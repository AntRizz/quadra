// Flussi del periodo per il grafico a nastri (Sankey): da dove arrivano i soldi e dove vanno.
// A sinistra le entrate per gruppo di categoria, a destra le spese per gruppo, più il risparmio
// (giroconti verso conti che non contano nella liquidità, o con l'etichetta Deposito / Conto deposito /
// Piano d'accumulo) e quello che resta sui conti. Se esce più di quanto entra, la differenza arriva
// a sinistra come "Dal saldo dei conti".
import type { Db } from '../db/database';
import { breakdown, type Range } from './stats';
import { isLiquid } from './types';

export const SAVING_TAGS = ['Deposito', 'Conto deposito', "Piano d'accumulo"];

export interface FlowNode {
  key: string;
  label: string;
  cents: number;
  /** id del gruppo di categoria, se c'è */
  id: number | null;
  kind: 'entrata' | 'uscita' | 'risparmio' | 'resta' | 'saldo';
}

export interface Flows {
  sources: FlowNode[];
  targets: FlowNode[];
  /** totale che passa nel nodo centrale (uguale a sinistra e a destra) */
  total_cents: number;
  income_cents: number;
  expense_cents: number;
  saving_cents: number;
}

/** Raggruppa le voci oltre le prime `max` in "Altro". */
function top(nodes: FlowNode[], max: number, kind: FlowNode['kind'], prefix: string): FlowNode[] {
  if (nodes.length <= max) return nodes;
  const head = nodes.slice(0, max - 1);
  const rest = nodes.slice(max - 1).reduce((s, n) => s + n.cents, 0);
  return [...head, { key: `${prefix}-altro`, label: 'Altro', cents: rest, id: null, kind }];
}

/** Giroconti in uscita dai conti liquidi verso il risparmio, nel periodo e nei conti scelti, per destinazione. */
export function savingsByTarget(db: Db, r: Range): { label: string; cents: number }[] {
  const accounts = db.all<{ id: number; name: string; kind: string; liquid: number | null }>('SELECT id, name, kind, liquid FROM accounts');
  const liquid = new Set(accounts.filter((a) => isLiquid(a)).map((a) => a.id));
  const names = new Map(accounts.map((a) => [a.id, a.name]));
  const sel = r.accounts?.length ? new Set(r.accounts) : null;
  const rows = db.all<{ account_id: number; amount_cents: number; peer_account: number | null; tag: string | null }>(
    `SELECT t.account_id, t.amount_cents, p.account_id AS peer_account,
            (SELECT g.name FROM tx_tags x JOIN tags g ON g.id = x.tag_id WHERE x.tx_id = t.id AND g.name IN (${SAVING_TAGS.map(() => '?').join(',')}) LIMIT 1) AS tag
       FROM transactions t LEFT JOIN transactions p ON p.id = t.transfer_peer_id
      WHERE t.is_transfer = 1 AND t.amount_cents < 0 AND t.date BETWEEN ? AND ? AND (t.plan_ref IS NULL OR t.plan_ref NOT LIKE 'p:%')`,
    [...SAVING_TAGS, r.from, r.to],
  );
  const by = new Map<string, number>();
  for (const t of rows) {
    if (!liquid.has(t.account_id) || (sel && !sel.has(t.account_id))) continue;
    // verso un conto che non conta nella liquidità (deposito, investimenti, fondo) o con l'etichetta di risparmio
    const toSavingAccount = t.peer_account != null && !liquid.has(t.peer_account);
    if (!toSavingAccount && !t.tag) continue;
    const label = toSavingAccount ? names.get(t.peer_account!) ?? 'Risparmio' : t.tag!;
    by.set(label, (by.get(label) ?? 0) - t.amount_cents);
  }
  return [...by.entries()].map(([label, cents]) => ({ label, cents })).sort((a, b) => b.cents - a.cents);
}

export function savingsOut(db: Db, r: Range): number {
  return savingsByTarget(db, r).reduce((s, x) => s + x.cents, 0);
}

export function flows(db: Db, r: Range, maxSources = 5, maxTargets = 9): Flows {
  const inc = breakdown(db, r, 'entrate', null).map<FlowNode>((s) => ({ key: `in-${s.id ?? 'x'}`, label: s.label, cents: s.cents, id: s.id, kind: 'entrata' }));
  const exp = breakdown(db, r, 'uscite', null).map<FlowNode>((s) => ({ key: `out-${s.id ?? 'x'}`, label: s.label, cents: s.cents, id: s.id, kind: 'uscita' }));
  const income = inc.reduce((s, n) => s + n.cents, 0);
  const expense = exp.reduce((s, n) => s + n.cents, 0);
  const sav = savingsByTarget(db, r).slice(0, 5);
  const saving = savingsOut(db, r);
  const savNodes: FlowNode[] = sav.map((x, i) => ({ key: `sav-${i}`, label: x.label, cents: x.cents, id: null, kind: 'risparmio' }));
  if (saving > sav.reduce((s, x) => s + x.cents, 0)) savNodes.push({ key: 'sav-altro', label: 'Altro risparmio', cents: saving - sav.reduce((s, x) => s + x.cents, 0), id: null, kind: 'risparmio' });
  const sources = top(inc, maxSources, 'entrata', 'in');
  const targets = [...top(exp, maxTargets, 'uscita', 'out'), ...savNodes];
  const gap = income - expense - saving;
  if (gap > 0) targets.push({ key: 'resta', label: 'Resta sui conti', cents: gap, id: null, kind: 'resta' });
  else if (gap < 0) sources.push({ key: 'saldo', label: 'Dal saldo dei conti', cents: -gap, id: null, kind: 'saldo' });
  return { sources, targets, total_cents: Math.max(income, expense + saving), income_cents: income, expense_cents: expense, saving_cents: saving };
}
