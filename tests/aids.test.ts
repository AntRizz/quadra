import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import { listAids, matchAids, pendingAids, saveAid } from '../src/domain/aids';
import { cashForecast } from '../src/domain/finance';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

describe('PAC e contributi attesi', () => {
  it('entrano nel cash flow finché non arrivano e si riconoscono da soli', () => {
    const db = Db.create(SQL);
    const acc = repo.createAccount(db, { name: 'Conto azienda', kind: 'conto', scope: 'impresa' });
    saveAid(db, { kind: 'pac', name: 'Anticipo PAC', amount_cents: 300000, date: '2027-01-20' });
    saveAid(db, { kind: 'psr', name: 'Misura 4.1', amount_cents: 500000, date: '2027-03-15' });
    const cf = cashForecast(db, 6, '2026-12-10');
    const jan = cf.months.find((m) => m.month === '2027-01')!;
    expect(jan.detail.find((d) => d.label === 'PAC e contributi attesi')?.cents).toBe(300000);
    // arriva in ritardo e con qualche euro in meno: lo riconosce
    repo.addTransaction(db, { account_id: acc, date: '2027-02-05', amount_cents: 296500, description: 'AGEA', category_id: null });
    expect(matchAids(db, '2027-02-06')).toBe(1);
    expect(pendingAids(db).map((a) => a.name)).toEqual(['Misura 4.1']);
    expect(listAids(db)).toHaveLength(2);
  });
});
