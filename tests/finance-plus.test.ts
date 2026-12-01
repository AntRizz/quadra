import { beforeAll, describe, expect, it } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as plan from '../src/domain/planRepo';
import { earlyRepayment, loanStatus, type Loan } from '../src/domain/plans';
import * as split from '../src/domain/splits';
import * as h from '../src/domain/holdings';
import { fire, simulatePac } from '../src/domain/fire';
import { outlook } from '../src/domain/outlook';
import { netWorthHistory } from '../src/domain/history';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

function setup(opening = 0) {
  const db = Db.create(SQL);
  repo.upgradeData(db);
  const acc = repo.createAccount(db, { name: 'Conto', kind: 'conto', opening_balance_cents: opening });
  const add = (date: string, cents: number, description: string, category_id: number | null = null) =>
    repo.addTransaction(db, { account_id: acc, date, amount_cents: cents, description, category_id, notes: '' });
  const cat = (name: string) => repo.listCategories(db).find((c) => c.name === name)!.id;
  return { db, acc, add, cat };
}

describe('scontrino diviso', () => {
  it('divide, lascia il resto all’originale, non cambia il saldo e si riunisce', () => {
    const { db, acc, add, cat } = setup(10000);
    const groceries = repo.listCategories(db).find((c) => c.parent_id != null && c.kind === 'uscita')!.id;
    const other = repo.listCategories(db).filter((c) => c.parent_id != null && c.kind === 'uscita')[3].id;
    const t = add('2026-11-10', -8000, 'Supermercato', groceries);
    void cat;
    split.splitTransaction(db, t, [{ category_id: other, amount_cents: 2500 }]);
    const parts = split.splitParts(db, t);
    expect(parts).toHaveLength(1);
    expect(parts[0].amount_cents).toBe(-2500);
    expect(db.get<{ a: number }>('SELECT amount_cents AS a FROM transactions WHERE id = ?', [t])!.a).toBe(-5500);
    expect(repo.balanceAt(db, acc, '2026-12-31')).toBe(2000);
    // ridividere sostituisce le parti
    split.splitTransaction(db, t, [{ category_id: other, amount_cents: 1000 }, { category_id: null, amount_cents: 500 }]);
    expect(split.splitParts(db, t)).toHaveLength(2);
    expect(split.splitTotal(db, t)).toBe(-8000);
    expect(() => split.splitTransaction(db, t, [{ category_id: other, amount_cents: 8000 }])).toThrow(split.SplitError);
    // cancellare una parte rimette l'importo nell'originale
    repo.deleteTransaction(db, split.splitParts(db, t)[0].id);
    expect(split.splitTotal(db, t)).toBe(-8000);
    split.mergeSplit(db, t);
    expect(split.splitParts(db, t)).toHaveLength(0);
    expect(db.get<{ a: number }>('SELECT amount_cents AS a FROM transactions WHERE id = ?', [t])!.a).toBe(-8000);
    // cancellare l'originale porta via anche le parti
    split.splitTransaction(db, t, [{ category_id: other, amount_cents: 1000 }]);
    repo.deleteTransaction(db, t);
    expect(repo.balanceAt(db, acc, '2026-12-31')).toBe(10000);
  });
});

describe('titoli e PMA', () => {
  it('costo medio ponderato con commissioni, plusvalenza realizzata, dividendi, allocazione', () => {
    const { db } = setup();
    const inv = repo.createAccount(db, { name: 'Broker', kind: 'investimenti', opening_balance_cents: 0 });
    h.addOp(db, { account_id: inv, date: '2026-02-14', kind: 'acquisto', symbol: 'vwce', name: 'ETF globale', asset_class: 'etf', quantity: 12, price: 105, fees_cents: 490 });
    h.addOp(db, { account_id: inv, date: '2026-05-25', kind: 'acquisto', symbol: 'VWCE', quantity: 8, price: 118, fees_cents: 490 });
    h.addOp(db, { account_id: inv, date: '2026-07-14', kind: 'acquisto', symbol: 'BTP', asset_class: 'titoli_stato', quantity: 10, price: 98.5, fees_cents: 300 });
    h.addOp(db, { account_id: inv, date: '2026-08-03', kind: 'dividendo', symbol: 'VWCE', quantity: 0, price: 0, amount_cents: 2460 });
    let p = h.positions(db, inv).find((x) => x.symbol === 'VWCE')!;
    // (12×105 + 4,90 + 8×118 + 4,90) / 20 = 110,69
    expect(p.quantity).toBe(20);
    expect(p.pma).toBeCloseTo(110.69, 2);
    h.addOp(db, { account_id: inv, date: '2026-09-01', kind: 'vendita', symbol: 'VWCE', quantity: 5, price: 130, fees_cents: 200 });
    p = h.positions(db, inv).find((x) => x.symbol === 'VWCE')!;
    expect(p.quantity).toBe(15);
    expect(p.pma).toBeCloseTo(110.69, 2);
    // 5×130 − 2 − 5×110,69 = 94,55
    expect(p.realized_cents).toBe(9455);
    expect(() => h.addOp(db, { account_id: inv, date: '2026-09-02', kind: 'vendita', symbol: 'VWCE', quantity: 100, price: 130 })).toThrow(h.HoldingError);
    // non si può vendere prima di aver comprato
    expect(() => h.addOp(db, { account_id: inv, date: '2026-01-01', kind: 'vendita', symbol: 'BTP', quantity: 1, price: 99 })).toThrow(h.HoldingError);
    h.setPrice(db, 'VWCE', 128.5, '2026-11-30');
    h.setPrice(db, 'BTP', 101.2, '2026-11-30');
    const s = h.portfolioSummary(db, inv);
    expect(s.value_cents).toBe(15 * 12850 + 10 * 10120);
    expect(s.dividends_cents).toBe(2460);
    expect(s.realized_cents).toBe(9455);
    expect(s.allocation.map((a) => a.asset_class)).toEqual(['etf', 'titoli_stato']);
    expect(s.allocation.reduce((t, a) => t + a.share, 0)).toBeCloseTo(1, 6);
    // togliere l'acquisto che copre una vendita non è permesso
    const first = h.listOps(db, inv).find((o) => o.date === '2026-02-14')!;
    const second = h.listOps(db, inv).find((o) => o.date === '2026-05-25')!;
    h.deleteOp(db, second.id); // restano 12 quote, ne ho vendute 5: va bene
    expect(() => h.deleteOp(db, first.id)).toThrow(h.HoldingError);
    expect(h.listOps(db, inv).some((o) => o.id === first.id)).toBe(true);
  });
});

describe('calcolatori', () => {
  it('FIRE: obiettivo dal tasso di prelievo e anni per arrivarci', () => {
    const r = fire({ annual_expenses_cents: 2_400_000, invested_cents: 0, monthly_saving_cents: 100_000, real_return: 0, withdrawal_rate: 0.04 });
    expect(r.target_cents).toBe(60_000_000);
    expect(r.months).toBe(600); // 600.000 € a 1.000 €/mese senza rendimento
    const already = fire({ annual_expenses_cents: 2_400_000, invested_cents: 70_000_000, monthly_saving_cents: 0, real_return: 0.03, withdrawal_rate: 0.04 });
    expect(already.months).toBe(0);
    expect(already.progress).toBe(1);
    const never = fire({ annual_expenses_cents: 2_400_000, invested_cents: 0, monthly_saving_cents: 0, real_return: 0.03, withdrawal_rate: 0.04 });
    expect(never.months).toBeNull();
  });
  it('PAC: senza rendimento il valore è il versato', () => {
    const r = simulatePac({ initial_cents: 0, amount_cents: 25_000, every_months: 1, years: 10, annual_return: 0 });
    expect(r.paid_cents).toBe(3_000_000);
    expect(r.value_cents).toBe(3_000_000);
    const g = simulatePac({ initial_cents: 0, amount_cents: 25_000, every_months: 1, years: 10, annual_return: 0.05 });
    expect(g.value_cents).toBeGreaterThan(3_800_000);
    expect(g.path).toHaveLength(11);
  });
});

describe('uscite in arrivo e curva di liquidità', () => {
  it('una scadenza scaduta non blocca la curva e le ricorrenze si ripetono', () => {
    const { db, acc } = setup(1_000_000);
    plan.saveReminder(db, { title: 'Affitto garage', amount_cents: -12000, due_date: '2026-11-14', recurrence: 'mensile', category_id: null, account_id: acc, notice_days: 3, notes: null });
    plan.saveReminder(db, { title: 'Assicurazione', amount_cents: -48000, due_date: '2026-12-22', recurrence: 'annuale', category_id: null, account_id: acc, notice_days: 3, notes: null });
    const o = outlook(db, '2026-12-01');
    expect(o.overdue_count).toBe(1);
    expect(o.overdue_cents).toBe(-12000);
    // affitto: 12 rate da dic 2026 a nov 2027 + assicurazione
    expect(o.out365_cents).toBe(12 * 12000 + 48000);
    expect(o.out30_cents).toBe(12000 + 48000);
    expect(o.curve).toHaveLength(366);
    expect(o.curve[0].y).toBe(1_000_000 - 12000); // la scaduta conta subito
    expect(o.curve.at(-1)!.y).toBe(1_000_000 - 12000 - 12 * 12000 - 48000);
    expect(o.min30.cents).toBe(1_000_000 - 12000 - 12000 - 48000);
    expect(o.first_negative).toBeNull();
  });
  it('interessi annui stimati dai finanziamenti', () => {
    const { db } = setup();
    plan.saveLoan(db, { name: 'Auto', kind: 'finanziamento', lender: null, principal_cents: 1_000_000, annual_rate: 6, first_date: '2027-01-10', months: 48, method: 'francese', account_id: null, notes: null });
    expect(outlook(db, '2026-12-01').interest_year_cents).toBe(60000);
  });
});

describe('patrimonio netto nel tempo', () => {
  it('ricostruisce i fine mese da saldi e debito residuo', () => {
    const { db, add } = setup(100_000);
    db.run("UPDATE accounts SET opening_date = '2026-09-01'");
    add('2026-09-10', 50_000, 'Stipendio');
    add('2026-10-10', 50_000, 'Stipendio');
    add('2026-11-05', -20_000, 'Spesa');
    plan.saveLoan(db, { name: 'Prestito', kind: 'prestito', lender: null, principal_cents: 120_000, annual_rate: 0, first_date: '2026-10-15', months: 12, method: 'francese', account_id: null, notes: null });
    const hist = netWorthHistory(db, 6, '2026-11-20');
    expect(hist.map((p) => p.date)).toEqual(['2026-09-30', '2026-10-31', '2026-11-20']);
    expect(hist[0]).toMatchObject({ liquidity_cents: 150_000, debts_cents: 120_000, net_cents: 30_000 });
    expect(hist[1]).toMatchObject({ liquidity_cents: 200_000, debts_cents: 110_000 });
    expect(hist[2]).toMatchObject({ liquidity_cents: 180_000, debts_cents: 100_000, net_cents: 80_000 });
    // l'ultimo punto coincide con il patrimonio di oggi (senza persone e salvadanai)
    const nw = plan.netWorth(db, '2026-11-20');
    expect(hist[2].net_cents).toBe(nw.liquidity_cents + nw.investments_cents - nw.debts_cents);
  });
});

describe('budget con riporto', () => {
  it('l’avanzo passa al mese dopo, lo sforamento si recupera, tetto diverso per un mese', () => {
    const { db, add } = setup();
    const c = repo.listCategories(db).find((x) => x.parent_id != null && x.kind === 'uscita')!;
    plan.setBudget(db, c.id, 30_000);
    plan.setBudgetRollover(db, c.id, true, '2026-09');
    add('2026-09-10', -20_000, 'x', c.id); // avanzo 100
    add('2026-10-10', -35_000, 'x', c.id); // sforamento 50 → riporto netto +50
    add('2026-11-05', -10_000, 'x', c.id);
    const nov = plan.budgetStatus(db, '2026-11')[0];
    expect(nov.carry_cents).toBe(5_000);
    expect(nov.budget_cents).toBe(35_000);
    expect(nov.spent_cents).toBe(10_000);
    plan.setBudgetMonth(db, c.id, '2026-11', 50_000);
    const nov2 = plan.budgetStatus(db, '2026-11')[0];
    expect(nov2).toMatchObject({ base_cents: 50_000, budget_cents: 55_000, custom_month: 1 });
    // senza riporto vale solo il tetto del mese
    plan.setBudgetRollover(db, c.id, false);
    expect(plan.budgetStatus(db, '2026-10')[0]).toMatchObject({ carry_cents: 0, budget_cents: 30_000 });
  });
});

describe('estinzione anticipata', () => {
  const loan: Loan = { id: 1, name: 'Mutuo', kind: 'mutuo', lender: null, principal_cents: 10_000_000, annual_rate: 3, first_date: '2026-01-31', months: 240, method: 'francese', account_id: null, notes: null, archived: 0 };
  it('senza cambiamenti ritrova il piano attuale', () => {
    const r = earlyRepayment(loan, {}, '2026-06-15');
    expect(r.rates_after).toBe(r.rates_before);
    expect(r.saved_cents).toBe(0);
    expect(r.end_after).toBe(r.end_before);
  });
  it('rimborso parziale: accorcia il piano o abbassa la rata', () => {
    const st = loanStatus(loan, '2026-06-15');
    const shorter = earlyRepayment(loan, { lump_cents: 2_000_000, mode: 'durata' }, '2026-06-15');
    expect(shorter.rates_after).toBeLessThan(shorter.rates_before);
    expect(shorter.payment_after_cents).toBeCloseTo(st.next!.payment_cents, -1);
    expect(shorter.saved_cents).toBeGreaterThan(0);
    const lower = earlyRepayment(loan, { lump_cents: 2_000_000, mode: 'rata' }, '2026-06-15');
    expect(lower.rates_after).toBe(lower.rates_before);
    expect(lower.payment_after_cents).toBeLessThan(st.next!.payment_cents);
    expect(shorter.saved_cents).toBeGreaterThan(lower.saved_cents);
  });
  it('100 € in più a ogni rata', () => {
    const r = earlyRepayment(loan, { extra_cents: 10_000 }, '2026-06-15');
    expect(r.rates_after).toBeLessThan(r.rates_before);
    expect(r.saved_cents).toBeGreaterThan(0);
  });
});
