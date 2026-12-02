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
