import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as st from '../src/domain/stats';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

function setup() {
  const db = Db.create(SQL);
  const a = repo.createAccount(db, { name: 'Conto', kind: 'conto', opening_balance_cents: 100000 });
  const cat = (label: string) => repo.listCategories(db).find((c) => c.name === label)!.id;
  const add = (date: string, cents: number, description: string, category: string | null) =>
    repo.addTransaction(db, { account_id: a, date, amount_cents: cents, description, category_id: category ? cat(category) : null, notes: null });
  add('2026-10-27', 200000, 'Stipendio', 'Stipendio');
  add('2026-11-01', -65000, 'Affitto', 'Affitto');
  add('2026-11-03', -4000, 'ESSELUNGA 123', 'Spesa');
  add('2026-11-10', -6000, 'ESSELUNGA 456', 'Spesa');
  add('2026-11-12', -2500, 'Pizzeria', 'Ristoranti e bar');
  return { db, a };
}

describe('statistiche', () => {
  it('periodi e periodo precedente', () => {
    const db = Db.create(SQL);
    expect(st.presetRange(db, '1M', '2026-11-24')).toEqual({ from: '2026-10-25', to: '2026-11-24' });
    expect(st.presetRange(db, 'YTD', '2026-11-24').from).toBe('2026-01-01');
    expect(st.previousRange({ from: '2026-11-01', to: '2026-11-30' })).toEqual({ from: '2026-10-02', to: '2026-10-31' });
    expect(st.bucketFor({ from: '2026-11-01', to: '2026-11-30' })).toBe('day');
    expect(st.bucketFor({ from: '2026-01-01', to: '2026-11-30' })).toBe('month');
  });

  it('totali, tasso di risparmio, ripartizione con dettaglio per gruppo', () => {
    const { db } = setup();
    const r = { from: '2026-10-25', to: '2026-11-24' };
    const t = st.totals(db, r);
    expect([t.income_cents, t.expense_cents, t.net_cents]).toEqual([200000, 77500, 122500]);
    expect(t.savings_rate).toBeCloseTo(0.6125, 4);
    const groups = st.breakdown(db, r, 'uscite');
    expect(groups.map((g) => [g.label, g.cents])).toEqual([['Casa', 65000], ['Alimentari', 12500]]);
    const alim = groups.find((g) => g.label === 'Alimentari')!;
    expect(st.breakdown(db, r, 'uscite', alim.id).map((g) => [g.label, g.cents])).toEqual([['Spesa', 10000], ['Ristoranti e bar', 2500]]);
  });

  it('saldo giorno per giorno, flussi per settimana, esercenti, giorni della settimana', () => {
    const { db } = setup();
    const r = { from: '2026-10-26', to: '2026-11-15' };
    const s = st.balanceSeries(db, r);
    expect(s).toHaveLength(21);
    expect(s[0].cents).toBe(100000);
    expect(s.find((p) => p.date === '2026-10-27')!.cents).toBe(300000);
    expect(s.at(-1)!.cents).toBe(100000 + 200000 - 77500);
    const w = st.flowSeries(db, r, 'week');
    expect(w.map((x) => x.key)).toEqual(['2026-10-26', '2026-11-02', '2026-11-09']);
    expect(w[0].income_cents).toBe(200000);
    const m = st.topMerchants(db, r);
    expect(m[0]).toMatchObject({ cents: 65000, count: 1 });
    expect(m.find((x) => x.name.startsWith('ESSELUNGA'))).toMatchObject({ cents: 10000, count: 2 });
    expect(st.weekdaySpend(db, r).reduce((a, b) => a + b, 0)).toBe(77500);
    expect(st.categorySeries(db, r, repo.listCategories(db).find((c) => c.name === 'Alimentari')!.id, 'uscite', 'week').map((x) => x.cents)).toEqual([0, 4000, 8500]);
  });
});
