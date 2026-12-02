import type { Db } from '../db/database';
import { listAccounts, type AccountWithBalance } from './repo';
import { daysBetween, todayIso } from './dates';
import { marketValue } from './investRepo';
import * as st from './stats';
import type { Scope } from './types';

export interface MonthFlow {
  month: string;
  income_cents: number;
  expense_cents: number;
  /** Giroconti con un tuo conto che non è nell'app (es. ricariche Revolut dalla banca): soldi che entrano o escono davvero. */
  ext_in_cents: number;
  ext_out_cents: number;
}

export interface CategorySpend {
  category_id: number | null;
  label: string;
  cents: number;
}

export interface Dashboard {
  accounts: AccountWithBalance[];
  liquidity_cents: number;
  investments_cents: number;
  months: MonthFlow[];
  topCategories: CategorySpend[];
  uncategorized: number;
  lastBackupDays: number | null;
  currentMonth: string;
}

const LIQUID = new Set(['conto', 'carta', 'prepagata', 'contanti', 'pagamenti', 'risparmio']);

/** Ultimi n mesi (incluso il corrente) come "AAAA-MM". */
export function lastMonths(n: number, today = todayIso()): string[] {
  const [y, m] = today.split('-').map(Number);
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

export function monthlyFlows(db: Db, months: string[]): MonthFlow[] {
  const rows = db.all<MonthFlow>(
    `SELECT substr(date, 1, 7) AS month,
            SUM(CASE WHEN is_transfer = 0 AND amount_cents > 0 THEN amount_cents ELSE 0 END) AS income_cents,
            SUM(CASE WHEN is_transfer = 0 AND amount_cents < 0 THEN -amount_cents ELSE 0 END) AS expense_cents,
            SUM(CASE WHEN is_transfer = 1 AND amount_cents > 0 THEN amount_cents ELSE 0 END) AS ext_in_cents,
            SUM(CASE WHEN is_transfer = 1 AND amount_cents < 0 THEN -amount_cents ELSE 0 END) AS ext_out_cents
       FROM transactions
      WHERE (is_transfer = 0 OR (transfer_peer_id IS NULL AND plan_ref IS NULL)) AND substr(date, 1, 7) BETWEEN ? AND ?
      GROUP BY month`,
    [months[0], months[months.length - 1]],
  );
  return months.map((m) => rows.find((r) => r.month === m) ?? { month: m, income_cents: 0, expense_cents: 0, ext_in_cents: 0, ext_out_cents: 0 });
}

/** Spese del mese per gruppo di categoria (le voci figlie sono sommate al gruppo). */
export function spendByGroup(db: Db, month: string): CategorySpend[] {
  return db.all<CategorySpend>(
    `SELECT COALESCE(p.id, c.id) AS category_id,
            COALESCE(p.name, c.name, 'Da categorizzare') AS label,
            SUM(-t.amount_cents) AS cents
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id
       LEFT JOIN categories p ON p.id = c.parent_id
      WHERE t.is_transfer = 0 AND t.amount_cents < 0 AND substr(t.date, 1, 7) = ?
      GROUP BY COALESCE(p.id, c.id)
      ORDER BY cents DESC`,
    [month],
  );
}

const monthRange = (m: string, scope: Scope | 'tutto', accounts?: number[] | null): st.Range => {
  const [y, mm] = m.split('-').map(Number);
  return { from: `${m}-01`, to: `${m}-${String(new Date(Date.UTC(y, mm, 0)).getUTCDate()).padStart(2, '0')}`, scope, accounts };
};

/** Flussi mensili visti da un ambito (stessa regola delle statistiche: categoria prima del conto). */
export function scopedFlows(db: Db, months: string[], scope: Scope | 'tutto', accounts?: number[] | null): MonthFlow[] {
  return months.map((m) => {
    const t = st.totals(db, monthRange(m, scope, accounts));
    return { month: m, income_cents: t.income_cents, expense_cents: t.expense_cents, ext_in_cents: t.ext_in_cents, ext_out_cents: t.ext_out_cents };
  });
}

export function buildDashboard(db: Db, today = todayIso(), scope?: Scope | 'tutto' | null, selected?: number[] | null): Dashboard {
  const sc = scope && scope !== 'tutto' ? scope : null;
  const sel = selected && selected.length ? selected : null;
  const accounts = listAccounts(db).filter((a) => (!sc || (a.scope ?? 'casa') === sc) && (!sel || sel.includes(a.id)));
  // Se nel mese in corso non c'è ancora nulla (es. estratto conto di mesi passati), mostra l'ultimo mese con dati.
  const latest = db.get<{ d: string | null }>('SELECT MAX(date) AS d FROM transactions')?.d ?? null;
  const anchor = latest && latest.slice(0, 7) < today.slice(0, 7) ? latest : today;
  const months = lastMonths(6, anchor);
  const currentMonth = months[months.length - 1];
  const liquidity = accounts.filter((a) => LIQUID.has(a.kind) && a.currency === 'EUR').reduce((s, a) => s + a.balance_cents, 0);
  const investments = accounts.filter((a) => a.kind === 'investimenti' && a.currency === 'EUR').reduce((s, a) => s + marketValue(db, a), 0);
  const uncategorized = Number(
    db.get<{ n: number }>('SELECT COUNT(*) AS n FROM transactions WHERE category_id IS NULL AND is_transfer = 0')?.n ?? 0,
  );
  const lastBackup = db.getMeta('last_backup_at');
  return {
    accounts,
    liquidity_cents: liquidity,
    investments_cents: investments,
    months: sc || sel ? scopedFlows(db, months, sc ?? 'tutto', sel) : monthlyFlows(db, months),
    topCategories: sc || sel ? st.breakdown(db, monthRange(currentMonth, sc ?? 'tutto', sel), 'uscite').map((x) => ({ category_id: x.id, label: x.label, cents: x.cents })) : spendByGroup(db, currentMonth),
    uncategorized,
    lastBackupDays: lastBackup ? daysBetween(lastBackup.slice(0, 10), today) : null,
    currentMonth,
  };
}

/** Esporta tutti i movimenti in CSV (separatore ";" e virgola decimale, si apre bene in Excel italiano). */
export function exportTransactionsCsv(db: Db): string {
  const rows = db.all<{
    date: string;
    account: string;
    description: string;
    amount_cents: number;
    category: string | null;
    is_transfer: number;
    notes: string | null;
  }>(
    `SELECT t.date, a.name AS account, t.description, t.amount_cents,
            CASE WHEN c.id IS NULL THEN NULL WHEN p.id IS NULL THEN c.name ELSE p.name || ' > ' || c.name END AS category,
            t.is_transfer, t.notes
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       LEFT JOIN categories c ON c.id = t.category_id
       LEFT JOIN categories p ON p.id = c.parent_id
      ORDER BY t.date, t.id`,
  );
  const esc = (v: string) => (/[";\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = ['Data;Conto;Descrizione;Importo;Categoria;Giroconto;Note'];
  for (const r of rows) {
    lines.push(
      [
        r.date,
        esc(r.account),
        esc(r.description),
        (r.amount_cents / 100).toFixed(2).replace('.', ','),
        esc(r.category ?? ''),
        r.is_transfer ? 'sì' : '',
        esc(r.notes ?? ''),
      ].join(';'),
    );
  }
  return '﻿' + lines.join('\r\n');
}
