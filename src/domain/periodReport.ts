// Report del periodo (Altro › Report del periodo): le stesse cifre della torta del cruscotto,
// in tabelle pronte per PDF ed Excel. Periodi 1M, 2M, 3M, 5M, 1A (domain/periods.ts).
import type { Db } from '../db/database';
import * as st from './stats';
import { periodFrom, PERIOD_LABEL, type Period } from './periods';
import { exportSheets } from './exportData';
import { todayIso } from './dates';
import type { Column, ColKind, Sheet } from './exportData';

const C = (title: string, kind: ColKind = 'text', width?: number): Column => ({ title, kind, width });

/** Il report ha anche "Tutto": dal primo movimento a oggi. */
export type ReportPeriod = Period | 'TUTTO';

export function reportRange(p: ReportPeriod, today = todayIso(), accounts?: number[] | null, db?: Db): st.Range {
  const from = p === 'TUTTO' ? (db ? st.firstDate(db) ?? today : today) : periodFrom(p, today);
  return { from, to: today, scope: 'tutto', accounts: accounts ?? null };
}

/** Tabelle del report: riepilogo, spese e entrate per categoria, mese per mese, dove spendi, spese più grandi, movimenti. */
export function reportSheets(db: Db, p: ReportPeriod, today = todayIso(), accounts?: number[] | null): Sheet[] {
  const r = reportRange(p, today, accounts, db);
  const tot = st.totals(db, r);
  const prev = st.totals(db, st.previousRange(r));
  const net = tot.income_cents - tot.expense_cents;
  const share = (c: number, all: number) => (all ? Math.round((c / all) * 1000) / 10 : 0);
  const sheets: Sheet[] = [
    {
      name: 'Riepilogo',
      columns: [C('Voce', 'text', 30), C('Periodo', 'eur', 15), C('Periodo prima', 'eur', 15)],
      rows: [
        ['Entrate', tot.income_cents, prev.income_cents],
        ['Spese', tot.expense_cents, prev.expense_cents],
        ['Totale (entrate − spese)', net, prev.income_cents - prev.expense_cents],
        ['Spesa media al mese', tot.avg_month_expense_cents, prev.avg_month_expense_cents],
        ['Ricariche dai tuoi conti', tot.ext_in_cents, prev.ext_in_cents],
        ['Verso altri tuoi conti', tot.ext_out_cents, prev.ext_out_cents],
      ],
    },
  ];
  const out = st.breakdown(db, r, 'uscite');
  const outSum = out.reduce((s, x) => s + x.cents, 0);
  sheets.push({ name: 'Spese per categoria', columns: [C('Categoria', 'text', 30), C('Importo', 'eur', 15), C('%', 'num', 8), C('Movimenti', 'num', 10)], rows: out.map((x) => [x.label, x.cents, share(x.cents, outSum), x.count]) });
  const inc = st.breakdown(db, r, 'entrate');
  const incSum = inc.reduce((s, x) => s + x.cents, 0);
  sheets.push({ name: 'Entrate per categoria', columns: [C('Categoria', 'text', 30), C('Importo', 'eur', 15), C('%', 'num', 8), C('Movimenti', 'num', 10)], rows: inc.map((x) => [x.label, x.cents, share(x.cents, incSum), x.count]) });
  const months = st.flowSeries(db, r, 'month');
  sheets.push({ name: 'Mese per mese', columns: [C('Mese', 'text', 12), C('Entrate', 'eur', 15), C('Spese', 'eur', 15), C('Totale', 'eur', 15)], rows: months.map((m) => [m.key, m.income_cents, m.expense_cents, m.income_cents - m.expense_cents]) });
  const merchants = st.topMerchants(db, r, 15);
  if (merchants.length) sheets.push({ name: 'Dove spendi', columns: [C('Esercente', 'text', 34), C('Importo', 'eur', 15), C('Volte', 'num', 8)], rows: merchants.map((m) => [m.name, m.cents, m.count]) });
  const big = st.largestExpenses(db, r, 15);
  if (big.length) sheets.push({ name: 'Spese più grandi', columns: [C('Data', 'date', 11), C('Descrizione', 'text', 40), C('Importo', 'eur', 15)], rows: big.map((b) => [b.date, b.description, b.cents]) });
  const accFilter = r.accounts?.length ? ` AND t.account_id IN (${r.accounts.map(() => '?').join(',')})` : '';
  const tx = db.all<{ date: string; account: string; description: string; amount_cents: number; category: string | null; is_transfer: number }>(
    `SELECT t.date, a.name AS account, t.description, t.amount_cents, t.is_transfer,
            CASE WHEN c.id IS NULL THEN NULL WHEN p.id IS NULL THEN c.name ELSE p.name || ' > ' || c.name END AS category
       FROM transactions t JOIN accounts a ON a.id = t.account_id
       LEFT JOIN categories c ON c.id = t.category_id LEFT JOIN categories p ON p.id = c.parent_id
      WHERE t.date >= ? AND t.date <= ?${accFilter}
      ORDER BY t.date, t.id`,
    [r.from, r.to, ...(r.accounts ?? [])],
  );
  sheets.push({ name: 'Movimenti', columns: [C('Data', 'date', 11), C('Conto', 'text', 18), C('Descrizione', 'text', 40), C('Importo', 'eur', 13), C('Categoria', 'text', 26), C('Giroconto')], rows: tx.map((t) => [t.date, t.account, t.description, t.amount_cents, t.category ?? '', t.is_transfer ? 'sì' : '']) });
  return sheets;
}

/** Il report completo: il periodo più la situazione di oggi (conti, finanziamenti, scadenze, obiettivi). */
export function fullReportSheets(db: Db, p: ReportPeriod, today = todayIso(), accounts?: number[] | null): Sheet[] {
  const now = exportSheets(db, { from: null, to: null, label: '' }, today, accounts).filter((s) => s.name !== 'Movimenti');
  const period = reportSheets(db, p, today, accounts);
  return [...period.slice(0, -1), ...now, period[period.length - 1]];
}

export function reportTitle(p: ReportPeriod): string {
  return p === 'TUTTO' ? 'Panoramica, tutti i movimenti' : `Panoramica, ${PERIOD_LABEL[p]}`;
}
