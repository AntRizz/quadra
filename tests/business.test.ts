import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as biz from '../src/domain/business';
import * as st from '../src/domain/stats';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

describe('spazio impresa', () => {
  it('profilo e categorie d\'impresa, senza doppioni', () => {
    const db = Db.create(SQL);
    expect(biz.businessProfile(db)).toBeNull();
    biz.saveBusinessProfile(db, { name: 'Az. agricola Esempio', regime: 'agri_art34', inps: 'cd_iap' });
    biz.saveBusinessProfile(db, { name: 'Az. agricola Esempio', regime: 'agri_art34', inps: 'cd_iap' });
    const cats = repo.listCategories(db).filter((c) => (c as { scope?: string }).scope === 'impresa');
    expect(cats.filter((c) => c.name === 'Gasolio agricolo')).toHaveLength(1);
    expect(cats.filter((c) => c.parent_id == null).map((c) => c.name).sort()).toEqual(['Impresa: costi', 'Impresa: ricavi']);
    expect(biz.isAgricultural(biz.businessProfile(db))).toBe(true);
  });

  it('statistiche per ambito: i giroconti casa↔impresa sono prelievi del titolare', () => {
    const db = Db.create(SQL);
    const casa = repo.createAccount(db, { name: 'Personale', kind: 'conto' });
    const imp = repo.createAccount(db, { name: 'Aziendale', kind: 'conto', scope: 'impresa' });
    expect(biz.hasBusinessAccounts(db)).toBe(true);
    const add = (a: number, date: string, c: number, d: string) => repo.addTransaction(db, { account_id: a, date, amount_cents: c, description: d, category_id: null, notes: null });
    add(imp, '2026-11-02', 300000, 'Vendita uva cantina');
    add(imp, '2026-11-03', -40000, 'Gasolio');
    add(casa, '2026-11-04', -8000, 'Spesa');
    const out = add(imp, '2026-11-10', -150000, 'Prelievo titolare');
    const inn = add(casa, '2026-11-10', 150000, 'Da conto aziendale');
    db.run('UPDATE transactions SET is_transfer = 1, transfer_peer_id = ? WHERE id = ?', [inn, out]);
    db.run('UPDATE transactions SET is_transfer = 1, transfer_peer_id = ? WHERE id = ?', [out, inn]);
    const r = { from: '2026-11-01', to: '2026-11-30' };
    const all = st.totals(db, r);
    expect([all.income_cents, all.expense_cents, all.ext_in_cents, all.ext_out_cents]).toEqual([300000, 48000, 0, 0]);
    const i = st.totals(db, { ...r, scope: 'impresa' });
    expect([i.income_cents, i.expense_cents, i.ext_out_cents]).toEqual([300000, 40000, 150000]);
    const c = st.totals(db, { ...r, scope: 'casa' });
    expect([c.income_cents, c.expense_cents, c.ext_in_cents]).toEqual([0, 8000, 150000]);
    expect(st.balanceSeries(db, { ...r, scope: 'impresa' }).at(-1)!.cents).toBe(110000);
    expect(st.previousRange({ ...r, scope: 'impresa' }).scope).toBe('impresa');
  });
});
