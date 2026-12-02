import 'fake-indexeddb/auto';
import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as st from '../src/domain/stats';
import { netWorth, saveGoal, listGoals, saveReminder } from '../src/domain/planRepo';
import { buildDashboard } from '../src/domain/reports';
import { applyGoalPlans, goalProjection, leftToSpend, setGoalPlan, setIncomePlan } from '../src/domain/month';
import { applySetup } from '../src/domain/onboarding';
import { pensionStatements, positionTotal, savePensionStatement } from '../src/domain/pension';
import { marketValue } from '../src/domain/investRepo';
import { simulate } from '../src/domain/scenarios';
import { addOp, priceHistory, setPrice } from '../src/domain/holdings';
import { generateRecoveryCode, normalizeCode, pinFromRecovery, sealPin, WrongRecoveryCodeError } from '../src/crypto/recovery';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

const tx = (db: Db, account_id: number, date: string, amount_cents: number, description = 'x') => repo.addTransaction(db, { account_id, date, amount_cents, description, category_id: null });

describe('conti scelti in alto', () => {
  it('statistiche, cruscotto e patrimonio si ricalcolano solo sui conti scelti', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Banca', kind: 'conto', opening_balance_cents: 100000 });
    const b = repo.createAccount(db, { name: 'Prepagata', kind: 'prepagata', opening_balance_cents: 5000 });
    tx(db, a, '2026-12-01', 200000, 'stipendio');
    tx(db, a, '2026-12-02', -3000, 'spesa');
    tx(db, b, '2026-12-02', -1000, 'bar');
    // ricarica della prepagata dalla banca: giroconto tra due conti
    const out = tx(db, a, '2026-12-03', -2000, 'ricarica');
    const inn = tx(db, b, '2026-12-03', 2000, 'ricarica');
    repo.linkTransfer(db, out, inn);

    const r = { from: '2026-12-01', to: '2026-12-31' };
    expect(st.totals(db, r)).toMatchObject({ income_cents: 200000, expense_cents: 4000, ext_in_cents: 0 });
    // solo la prepagata: la ricarica arriva da un conto non scelto, quindi è un'entrata "da altri tuoi conti"
    expect(st.totals(db, { ...r, accounts: [b] })).toMatchObject({ income_cents: 0, expense_cents: 1000, ext_in_cents: 2000 });
    expect(buildDashboard(db, '2026-12-05', null, [b]).liquidity_cents).toBe(5000 - 1000 + 2000);
    expect(netWorth(db, '2026-12-05', null, [a]).liquidity_cents).toBe(100000 + 200000 - 3000 - 2000);
    expect(st.accountShares(db, 'tutto', [b]).map((s) => s.id)).toEqual([b]);
  });
});

describe('obiettivi con quota mensile e ti restano', () => {
  it('accantona le quote maturate una volta sola e stima quando ci arrivi', () => {
    const db = Db.create(SQL);
    const g = saveGoal(db, { name: 'Auto', target_cents: 100000, target_date: '2027-06-30' });
    setGoalPlan(db, g, { monthly_cents: 20000, day: 15, since: '2026-10' });
    expect(applyGoalPlans(db, '2026-12-20')).toBe(3); // ottobre, novembre, dicembre
    expect(applyGoalPlans(db, '2026-12-20')).toBe(0);
    const goal = listGoals(db)[0];
    expect(goal.saved_cents).toBe(60000);
    const pr = goalProjection(goal, { monthly_cents: 20000, day: 15, since: '2026-10' }, '2026-12-20');
    expect(pr.eta).toBe('2027-02-15'); // mancano 400 €: gennaio e febbraio
    expect(pr.late_months).toBe(-4);
  });

  it('ti restano = entrate (o quella attesa) − spese − scadenze del mese − quote da mettere da parte', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Banca', kind: 'conto' });
    setIncomePlan(db, { amount_cents: 200000, day: 27, freq: 'mensile' });
    tx(db, a, '2026-12-03', -30000, 'spesa');
    saveReminder(db, { title: 'Affitto', amount_cents: -38000, due_date: '2026-12-10', recurrence: 'mensile', category_id: null, account_id: a, notice_days: 3, notes: null });
    const g = saveGoal(db, { name: 'Viaggio', target_cents: 50000, target_date: null });
    setGoalPlan(db, g, { monthly_cents: 10000, day: 27, since: '2026-12' });
    const l = leftToSpend(db, '2026-12-05');
    expect(l.income_expected).toBe(true);
    expect(l.left_cents).toBe(200000 - 30000 - 38000 - 10000);
    expect(l.days_left).toBe(27);
  });
});

describe('prima configurazione', () => {
  it('crea conti con saldi, valore del fondo e degli investimenti, entrata, tetti e obiettivi', () => {
    const db = Db.create(SQL);
    repo.upgradeData(db);
    const spesa = repo.listCategories(db).find((c) => c.name === 'Spesa')!.id;
    const r = applySetup(db, {
      accounts: [
        { name: 'BancoPosta', kind: 'conto', color: '#1d4f91', balance_cents: 120000 },
        { name: 'Directa', kind: 'investimenti', color: null, balance_cents: 250000 },
        { name: 'Fondo pensione', kind: 'previdenza', color: null, balance_cents: 500000 },
      ],
      income: { amount_cents: 200000, day: 27, freq: 'mensile' },
      budgets: { [spesa]: 40000 },
      goals: [{ name: 'Fondo emergenze', target_cents: 600000, monthly_cents: 50000, day: 15 }],
    }, '2026-12-02');
    expect(r).toEqual({ accounts: 3, budgets: 1, goals: 1 });
    const nw = netWorth(db, '2026-12-02');
    expect(nw.liquidity_cents).toBe(120000);
    expect(nw.investments_cents).toBe(250000);
    expect(nw.pension_cents).toBe(500000);
  });
});

describe('fondo pensione come nel rendiconto', () => {
  it('il totale della posizione diventa il valore, il lordo versamenti il versato', () => {
    const db = Db.create(SQL);
    const f = repo.createAccount(db, { name: 'Fondo', kind: 'previdenza', opening_date: '2026-01-01' });
    const s = { date: '2026-09-30', aderente_cents: 50000, azienda_cents: 100000, tfr_cents: 320000, rendimento_cents: 30000, trasferimenti_cents: 0, anticipi_cents: 0, riscatti_cents: 0, rita_cents: 0, lordo_versamenti_cents: 470000, spese_cents: 2000, azioni_pct: 60 };
    savePensionStatement(db, f, s);
    expect(positionTotal(s)).toBe(500000);
    const acc = repo.listAccounts(db).find((a) => a.id === f)!;
    expect(marketValue(db, acc)).toBe(500000);
    expect(acc.balance_cents).toBe(470000);
    expect(pensionStatements(db, f)).toHaveLength(1);
  });
});

describe('scenari e titolo nel tempo', () => {
  it('la simulazione è ripetibile e senza volatilità segue il rendimento composto', () => {
    const a = simulate({ start_cents: 100000, monthly_cents: 10000, years: 10, ret: 0.05, vol: 0.15 });
    const b = simulate({ start_cents: 100000, monthly_cents: 10000, years: 10, ret: 0.05, vol: 0.15 });
    expect(a.p50).toEqual(b.p50);
    expect(a.p10[120]).toBeLessThan(a.p50[120]);
    expect(a.p90[120]).toBeGreaterThan(a.p50[120]);
    expect(a.invested[120]).toBe(100000 + 10000 * 120);
    const flat = simulate({ start_cents: 100000, monthly_cents: 0, years: 1, ret: 0.05, vol: 0, runs: 10 });
    expect(flat.p50[12]).toBeCloseTo(105000, -1);
    const crash = simulate({ start_cents: 100000, monthly_cents: 0, years: 1, ret: 0, vol: 0, shock: 'covid2020', runs: 5 });
    expect(crash.p50[1]).toBeCloseTo(67000, -2);
  });

  it('storico prezzi da operazioni e aggiornamenti a mano', () => {
    const db = Db.create(SQL);
    const acc = repo.createAccount(db, { name: 'Directa', kind: 'investimenti' });
    addOp(db, { account_id: acc, date: '2026-01-10', kind: 'acquisto', symbol: 'VWCE', quantity: 10, price: 100 });
    setPrice(db, 'VWCE', 110, '2026-06-01');
    setPrice(db, 'VWCE', 120, '2026-12-01');
    expect(priceHistory(db, 'VWCE')).toEqual([
      { date: '2026-01-10', price: 100 },
      { date: '2026-06-01', price: 110 },
      { date: '2026-12-01', price: 120 },
    ]);
  });
});

describe('codice di recupero del PIN', () => {
  it('riapre il PIN solo con il codice giusto', async () => {
    const code = generateRecoveryCode();
    expect(normalizeCode(code)).toHaveLength(20);
    await sealPin('135790', code);
    expect(await pinFromRecovery(code.toLowerCase().replace(/-/g, ' '))).toBe('135790');
    await expect(pinFromRecovery('AAAA-AAAA-AAAA-AAAA-AAAA')).rejects.toBeInstanceOf(WrongRecoveryCodeError);
  });
});
