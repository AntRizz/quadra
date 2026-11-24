import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as inv from '../src/domain/investRepo';
import * as plan from '../src/domain/planRepo';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

describe('investimenti', () => {
  it('XIRR: 1000 € che diventano 1100 € in un anno = 10%', () => {
    expect(inv.xirr([{ date: '2025-01-01', amount: -1000 }, { date: '2026-01-01', amount: 1100 }])).toBeCloseTo(0.1, 4);
  });

  it('XIRR con versamenti a metà periodo (piano di accumulo)', () => {
    // 1000 a inizio anno + 1000 a metà, finale 2150: rendimento circa 10%
    const r = inv.xirr([{ date: '2025-01-01', amount: -1000 }, { date: '2025-07-02', amount: -1000 }, { date: '2026-01-01', amount: 2150 }])!;
    expect(r).toBeGreaterThan(0.09);
    expect(r).toBeLessThan(0.11);
    expect(inv.xirr([{ date: '2025-01-01', amount: -1000 }])).toBeNull();
  });

  it('stato del conto: versato, valore, guadagno, patrimonio a valore di mercato', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Scalable', kind: 'investimenti', opening_balance_cents: 0 });
    repo.addTransaction(db, { account_id: a, date: '2025-01-10', amount_cents: 500000, description: 'Versamento', category_id: null, notes: null });
    repo.addTransaction(db, { account_id: a, date: '2025-06-10', amount_cents: 500000, description: 'Versamento', category_id: null, notes: null });
    const acc = () => repo.listAccounts(db).find((x) => x.id === a)!;
    expect(inv.investmentStatus(db, acc(), '2026-01-10').valued_at).toBeNull();
    inv.setValuation(db, a, '2026-01-10', 1_080_000);
    const s = inv.investmentStatus(db, acc(), '2026-01-10');
    expect([s.contributed_cents, s.value_cents, s.gain_cents]).toEqual([1_000_000, 1_080_000, 80_000]);
    expect(s.gain_pct).toBeCloseTo(0.08, 5);
    expect(s.annual_return!).toBeGreaterThan(0.08); // parte dei soldi è stata investita meno di un anno
    // versamento dopo la valutazione: il valore lo include
    repo.addTransaction(db, { account_id: a, date: '2026-02-01', amount_cents: 100000, description: 'Versamento', category_id: null, notes: null });
    expect(inv.marketValue(db, acc())).toBe(1_180_000);
    expect(plan.netWorth(db, '2026-02-02').investments_cents).toBe(1_180_000);
    // stessa data: aggiorna invece di duplicare
    inv.setValuation(db, a, '2026-01-10', 1_090_000);
    expect(inv.listValuations(db, a)).toHaveLength(1);
  });
});
