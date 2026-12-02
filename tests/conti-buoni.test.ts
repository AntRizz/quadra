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
