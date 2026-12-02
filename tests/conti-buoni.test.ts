import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import { netWorth } from '../src/domain/planRepo';
import { buildDashboard } from '../src/domain/reports';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

describe('buoni pasto e welfare, colore e uso del conto', () => {
  it('i buoni contano nel patrimonio ma non nella liquidità', () => {
    const db = Db.create(SQL);
    repo.createAccount(db, { name: 'Conto', kind: 'conto', opening_balance_cents: 100000 });
    repo.createAccount(db, { name: 'Buoni pasto', kind: 'buoni', opening_balance_cents: 1600 });
    repo.createAccount(db, { name: 'Welfare', kind: 'buoni', opening_balance_cents: 0 });
    const nw = netWorth(db, '2026-12-02');
    expect(nw.liquidity_cents).toBe(100000);
    expect(nw.vouchers_cents).toBe(1600);
    expect(nw.net_cents).toBe(101600);
    expect(buildDashboard(db, '2026-12-02').liquidity_cents).toBe(100000);
  });

  it('salva colore e uso del conto', () => {
    const db = Db.create(SQL);
    const id = repo.createAccount(db, { name: 'Prepagata', kind: 'prepagata', color: '#123456', note: ' Spese ' });
    expect(repo.listAccounts(db)[0]).toMatchObject({ color: '#123456', note: 'Spese' });
    repo.updateAccount(db, id, { name: 'Prepagata', kind: 'prepagata', color: null, note: '' });
    expect(repo.listAccounts(db)[0]).toMatchObject({ color: null, note: null });
  });
});

describe('fondo pensione', () => {
  it('conta nel patrimonio a valore del rendiconto, non nella liquidità né negli investimenti', async () => {
    const { setValuation, investmentStatus } = await import('../src/domain/investRepo');
    const db = Db.create(SQL);
    repo.createAccount(db, { name: 'Conto', kind: 'conto', opening_balance_cents: 100000 });
    const f = repo.createAccount(db, { name: 'Fondo', kind: 'previdenza', opening_date: '2026-10-30' });
    repo.setBalanceOn(db, f, '2026-10-30', 500000);
    setValuation(db, f, '2026-10-30', 530000);
    const nw = netWorth(db, '2026-12-02');
    expect(nw.liquidity_cents).toBe(100000);
    expect(nw.investments_cents).toBe(0);
    expect(nw.pension_cents).toBe(530000);
    expect(nw.debts_cents).toBe(0);
    expect(nw.net_cents).toBe(630000);
    expect(buildDashboard(db, '2026-12-02').liquidity_cents).toBe(100000);
    const acc = repo.listAccounts(db).find((a) => a.id === f)!;
    expect(investmentStatus(db, acc, '2026-12-02')).toMatchObject({ contributed_cents: 500000, value_cents: 530000, gain_cents: 30000 });
  });
});

describe('eliminare un conto titoli o un fondo', () => {
  it('si cancella con titoli, valori e scadenze collegate', async () => {
    const { setValuation } = await import('../src/domain/investRepo');
    const { addOp } = await import('../src/domain/holdings');
    const { saveReminder, saveLoan } = await import('../src/domain/planRepo');
    const db = Db.create(SQL);
    const id = repo.createAccount(db, { name: 'Cometa', kind: 'investimenti', opening_balance_cents: 100000, opening_date: '2026-10-01' });
    addOp(db, { account_id: id, date: '2026-10-01', kind: 'acquisto', symbol: 'VWCE', quantity: 2, price: 100 });
    setValuation(db, id, '2026-11-01', 110000);
    repo.setBalanceOn(db, id, '2026-11-01', 100000);
    saveReminder(db, { title: 'PAC', amount_cents: -10000, due_date: '2026-12-10', recurrence: 'mensile', category_id: null, account_id: id, notice_days: 3, notes: null });
    saveLoan(db, { name: 'x', kind: 'prestito', lender: null, principal_cents: 1000, annual_rate: 0, first_date: '2026-12-01', months: 1, method: 'francese', account_id: id, notes: null });
    repo.addTransaction(db, { account_id: id, date: '2026-10-05', amount_cents: 5000, description: 'versamento', category_id: null });
    repo.deleteAccount(db, id);
    expect(repo.listAccounts(db, true)).toHaveLength(0);
  });
});
