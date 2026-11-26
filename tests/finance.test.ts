import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as plan from '../src/domain/planRepo';
import { amortization } from '../src/domain/plans';
import * as fin from '../src/domain/finance';
import { saveBusinessProfile } from '../src/domain/business';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

// solo dati inventati
function setup() {
  const db = Db.create(SQL);
  saveBusinessProfile(db, { name: 'Prova', regime: 'semplificato', inps: 'artigiani' });
  const acc = repo.createAccount(db, { name: 'Aziendale', kind: 'conto', opening_balance_cents: 1000000, scope: 'impresa' });
  const cat = (n: string) => repo.listCategories(db).find((c) => c.name === n)!.id;
  return { db, acc, cat };
}

describe('finanza dell’impresa', () => {
  it('rate semestrali: 10 anni = 20 rate, interessi al tasso del semestre', () => {
    const s = amortization({ principal_cents: 10000000, annual_rate: 4, first_date: '2026-06-30', months: 120, method: 'francese', freq: 6 });
    expect(s).toHaveLength(20);
    expect(s[0].interest_cents).toBe(200000);
    expect(s[1].date).toBe('2026-12-30');
    expect(s.at(-1)!.residual_cents).toBe(0);
  });

  it('ambito del finanziamento: esplicito o dal conto', () => {
    const { db, acc } = setup();
    plan.saveLoan(db, { name: 'Trattore', kind: 'agrario', lender: 'Banca', principal_cents: 4000000, annual_rate: 3, first_date: '2026-01-31', months: 60, method: 'francese', account_id: acc, notes: null });
    plan.saveLoan(db, { name: 'Mutuo casa', kind: 'mutuo', lender: null, principal_cents: 10000000, annual_rate: 3, first_date: '2026-01-31', months: 240, method: 'francese', account_id: null, notes: null });
    expect(fin.businessLoans(db, '2026-11-26').map((l) => l.loan.name)).toEqual(['Trattore']);
  });

  it('fido: utilizzo dal saldo negativo del conto, costo annuo', () => {
    const { db, acc } = setup();
    repo.addTransaction(db, { account_id: acc, date: '2026-11-01', amount_cents: -1300000, description: 'Pagamento', category_id: null, notes: null });
    fin.saveCredit(db, { name: 'Fido di cassa', kind: 'scoperto', bank: 'Banca', account_id: acc, limit_cents: 1000000, used_cents: null, rate: 8, fee_rate: 2, expiry: '2026-12-15', notes: null });
    const [c] = fin.listCredit(db, '2026-11-26');
    expect([c.used, c.available, c.usage]).toEqual([300000, 700000, 0.3]);
    expect(c.yearly_cost).toBe(24000 + 20000);
    expect(c.days_to_expiry).toBe(19);
  });

  it('ammortamento: primo anno a metà, fondo e residuo', () => {
    const p = fin.depreciation({ cost_cents: 5000000, rate: 9, purchase_date: '2025-03-10', sold_date: null });
    expect(p[0]).toEqual({ year: 2025, quota: 225000, fund: 225000, residual: 4775000 });
    expect(p[1].quota).toBe(450000);
    expect(p.at(-1)!.residual).toBe(0);
    expect(p.reduce((s, r) => s + r.quota, 0)).toBe(5000000);
  });

  it('cash flow e indicatori', () => {
    const { db, acc, cat } = setup();
    for (const m of ['08', '09', '10']) {
      repo.addTransaction(db, { account_id: acc, date: `2026-${m}-10`, amount_cents: 500000, description: 'Vendite', category_id: cat('Vendite'), notes: null });
      repo.addTransaction(db, { account_id: acc, date: `2026-${m}-20`, amount_cents: -200000, description: 'Merci', category_id: cat('Merci e materiali'), notes: null });
    }
    plan.saveLoan(db, { name: 'Furgone', kind: 'chirografario', lender: 'Banca', principal_cents: 2400000, annual_rate: 0, first_date: '2026-01-15', months: 24, method: 'francese', account_id: acc, notes: null });
    const f = fin.cashForecast(db, 12, '2026-11-26');
    expect(f.avg_in).toBe(500000);
    expect(f.avg_out).toBe(200000);
    expect(f.months).toHaveLength(12);
    expect(f.months[1].detail.find((d) => d.label === 'Rate dei finanziamenti')!.cents).toBe(-100000);
    const ind = fin.indicators(db, '2026-11-26');
    const dscr = ind.find((i) => i.key === 'dscr')!;
    expect(dscr.value).toBe('0,75'); // margine 900 / rate 12 mesi 1.200
    expect(dscr.level).toBe('critico');
    const worst = fin.cashForecast(db, 12, '2026-11-26', fin.scenarioOf(db, 'peggiore'));
    const best = fin.cashForecast(db, 12, '2026-11-26', fin.scenarioOf(db, 'migliore'));
    expect(worst.months[1].detail.find((d) => d.label === 'Altri incassi (media)')!.cents).toBe(400000);
    expect(worst.months[1].detail.find((d) => d.label === 'Altre spese (media)')!.cents).toBe(-220000);
    expect(worst.months[1].detail.find((d) => d.label === 'Rate dei finanziamenti')!.cents).toBe(-100000);
    expect(best.months.at(-1)!.end).toBeGreaterThan(f.months.at(-1)!.end);
    fin.saveScenario(db, 'peggiore', { in_pct: -50, out_pct: 0, delay_days: 0 });
    expect(fin.cashForecast(db, 12, '2026-11-26', fin.scenarioOf(db, 'peggiore')).months[1].detail.find((d) => d.label === 'Altri incassi (media)')!.cents).toBe(250000);
  });
});
