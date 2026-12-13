// 1.12.0: rate segnate a mano, doppioni in Scadenze, report completo, "In arrivo" diviso. Solo dati inventati.
import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as plan from '../src/domain/planRepo';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

const TODAY = '2026-12-13';

function setup() {
  const db = Db.create(SQL);
  const a = repo.createAccount(db, { name: 'Conto prova', kind: 'conto', opening_balance_cents: 300000, opening_date: '2026-01-01' });
  return { db, a };
}
const rates = (db: Db) => plan.agenda(db, TODAY, '2027-12-31').filter((i) => i.source === 'rata');
const loan = (db: Db, account_id: number | null) =>
  plan.saveLoan(db, { name: 'Tablet prova', kind: 'prestito', lender: null, principal_cents: 60000, annual_rate: 0, first_date: '2026-12-20', months: 2, method: 'francese', account_id, notes: null });

describe('rata segnata come pagata', () => {
  it('senza movimento: sparisce e resta la seconda', () => {
    const { db } = setup();
    const id = loan(db, null);
    plan.completeInstallment(db, rates(db)[0]);
    expect(rates(db).map((i) => i.key)).toEqual([`l${id}-2`]);
    expect(plan.paidInstallments(db, id)).toEqual(new Set([1]));
  });

  it('con movimento: lo registra una volta sola', () => {
    const { db, a } = setup();
    loan(db, a);
    const first = rates(db)[0];
    plan.completeInstallment(db, first, { record: true, date: TODAY });
    plan.completeInstallment(db, first, { record: true, date: TODAY });
    expect(repo.listTransactions(db, {}).map((t) => t.amount_cents)).toEqual([-30000]);
    expect(rates(db)).toHaveLength(1);
  });
});

describe('doppioni in Scadenze', () => {
  it('trova la spesa d’affitto scritta a mano, non le altre', () => {
    const { db } = setup();
    const base = { due_date: '2027-01-05', recurrence: 'mensile' as const, category_id: null, account_id: null, notice_days: 7, notes: null };
    plan.saveReminder(db, { ...base, title: 'Canone casa', amount_cents: -45000 });
    plan.saveReminder(db, { ...base, title: 'Palestra', amount_cents: -3000 });
    const found = plan.similarReminders(db, { title: 'Affitto via Roma', amounts: [50000], home: true, excludeId: 0 });
    expect(found.map((r) => r.title)).toEqual(['Canone casa']);
  });
});

describe('report completo', () => {
  it('periodo, situazione di oggi e panoramica nel PDF', async () => {
    const { fullReportSheets } = await import('../src/domain/periodReport');
    const { overview } = await import('../src/domain/overview');
    const { sheetsToPdf } = await import('../src/domain/exportPdf');
    const { db, a } = setup();
    repo.addTransaction(db, { account_id: a, date: '2025-03-01', amount_cents: 150000, description: 'Stipendio prova', category_id: null, notes: null });
    repo.addTransaction(db, { account_id: a, date: '2026-12-05', amount_cents: -4000, description: 'Spesa prova', category_id: null, notes: null });
    loan(db, a);
    const sheets = fullReportSheets(db, 'TUTTO', TODAY);
    expect(sheets.map((s) => s.name)).toEqual(expect.arrayContaining(['Riepilogo', 'Conti', 'Finanziamenti', 'Scadenze', 'Movimenti']));
    const o = overview(db, 'TUTTO', TODAY);
    expect([o.income_cents, o.expense_cents]).toEqual([150000, 4000]);
    expect(o.conti).toHaveLength(1);
    const pdf = await sheetsToPdf(sheets, { title: 'Panoramica', period: 'prova', today: TODAY, overview: o });
    expect(pdf.length).toBeGreaterThan(2000);
  });
});

describe('correzioni della revisione', () => {
  it('"Fatto" su una rata si annulla: la rata torna da pagare', () => {
    const { db } = setup();
    const id = loan(db, null);
    plan.completeInstallment(db, rates(db)[0]);
    expect(plan.markedInstallments(db, id)).toEqual([1]);
    plan.unmarkInstallment(db, id, 1);
    expect(plan.paidInstallments(db, id).size).toBe(0);
    expect(rates(db)).toHaveLength(2);
  });

  it('report con dei conti scelti: le tabelle di oggi mostrano solo quei conti', async () => {
    const { fullReportSheets } = await import('../src/domain/periodReport');
    const { db, a } = setup();
    const b = repo.createAccount(db, { name: 'Altro conto prova', kind: 'conto', opening_balance_cents: 1000, opening_date: '2026-01-01' });
    loan(db, b);
    const sheets = fullReportSheets(db, 'TUTTO', TODAY, [a]);
    const conti = sheets.find((s) => s.name === 'Conti')!;
    expect(conti.rows.map((r) => r[0])).toEqual(['Conto prova']);
    expect(sheets.find((s) => s.name === 'Finanziamenti')).toBeUndefined();
    expect(sheets.find((s) => s.name === 'Scadenze')).toBeUndefined();
  });

  it('nel PDF la liquidità libera può scendere sotto zero', async () => {
    const { overview } = await import('../src/domain/overview');
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Conto prova', kind: 'conto', opening_balance_cents: 10000, opening_date: '2026-01-01' });
    plan.saveLoan(db, { name: 'Rata grande prova', kind: 'prestito', lender: null, principal_cents: 50000, annual_rate: 0, first_date: '2026-12-20', months: 1, method: 'francese', account_id: a, notes: null });
    expect(overview(db, '1M', TODAY).free_cents).toBeLessThan(0);
  });
});
