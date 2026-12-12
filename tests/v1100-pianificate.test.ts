// 1.10.0: conto di ogni voce pianificata (serie intera o solo quella voce). Solo dati inventati.
import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as plan from '../src/domain/planRepo';
import * as fisco from '../src/domain/fisco';
import { available } from '../src/domain/available';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

const TODAY = '2026-12-12';

function setup() {
  const db = Db.create(SQL);
  const a = repo.createAccount(db, { name: 'Conto Uno', kind: 'conto', opening_balance_cents: 300000, opening_date: '2026-01-01' });
  const b = repo.createAccount(db, { name: 'Conto Due', kind: 'conto', opening_balance_cents: 100000, opening_date: '2026-01-01' });
  return { db, a, b };
}

const items = (db: Db) => plan.agenda(db, TODAY, '2027-12-31');

describe('conto delle voci pianificate', () => {
  it('rate di un finanziamento: tutte o solo una', () => {
    const { db, a, b } = setup();
    plan.saveLoan(db, { name: 'Prestito prova', kind: 'prestito', lender: null, principal_cents: 60000, annual_rate: 0, first_date: '2027-01-10', months: 2, method: 'francese', account_id: null, notes: null });
    let rate = items(db).filter((i) => i.source === 'rata');
    expect(rate).toHaveLength(2);
    expect(rate.every((r) => r.account_id == null)).toBe(true);

    plan.setPlannedAccount(db, rate[0], a, true);
    rate = items(db).filter((i) => i.source === 'rata');
    expect(rate.map((r) => r.account_id)).toEqual([a, a]);

    // solo la seconda rata dall'altro conto
    plan.setPlannedAccount(db, rate[1], b, false);
    rate = items(db).filter((i) => i.source === 'rata');
    expect(rate.map((r) => r.account_id)).toEqual([a, b]);
    expect(rate[1].account_own).toBe(true);
    expect(plan.plannedOverridesInSeries(db, rate[0])).toBe(1);

    // la liquidità per conto segue la scelta
    expect(available(db, '3M', TODAY, [b]).committed_cents).toBe(30000);
    expect(available(db, '3M', TODAY, [a]).committed_cents).toBe(30000);

    // cambiando tutta la serie la scelta singola sparisce
    plan.setPlannedAccount(db, rate[0], b, true);
    rate = items(db).filter((i) => i.source === 'rata');
    expect(rate.map((r) => r.account_id)).toEqual([b, b]);
    expect(rate.some((r) => r.account_own)).toBe(false);
  });

  it('scadenza ripetuta: conto solo per questa volta, usato quando si segna pagata', () => {
    const { db, a, b } = setup();
    plan.saveReminder(db, { title: 'Assicurazione prova', amount_cents: -20000, due_date: '2026-12-20', recurrence: 'semestrale', category_id: null, account_id: a, notice_days: 3, notes: null });
    const first = items(db).find((i) => i.reminder)!;
    plan.setPlannedAccount(db, first, b, false);
    const r = plan.listReminders(db)[0];
    expect(plan.reminderAccount(db, r)).toBe(b);
    plan.completeReminder(db, r.id, { record: true, date: '2026-12-20' });
    const tx = db.get<{ account_id: number }>("SELECT account_id FROM transactions WHERE description = 'Assicurazione prova'");
    expect(tx?.account_id).toBe(b);
    // la volta dopo torna al conto della serie
    const next = plan.listReminders(db)[0];
    expect(next.due_date).toBe('2027-06-20');
    expect(plan.reminderAccount(db, next)).toBe(a);
    expect(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM plan_accounts')?.n).toBe(0);
  });

  it('F24 IMU: acconto e saldo prendono il conto scelto', () => {
    const { db, a } = setup();
    fisco.saveProperty(db, { name: 'Casa prova', kind: 'fabbricato', cat_class: 'A/2', value_cents: 90000, rate_permille: 10.6, share_pct: 100, months: 12, exempt: 0, scope: 'casa', notes: null });
    let imu = items(db).filter((i) => i.source === 'fisco');
    expect(imu.length).toBeGreaterThanOrEqual(2);
    plan.setPlannedAccount(db, imu[0], a, true);
    imu = items(db).filter((i) => i.source === 'fisco');
    expect(imu.every((i) => i.account_id === a)).toBe(true);
    plan.setPlannedAccount(db, imu[0], null, false);
    imu = items(db).filter((i) => i.source === 'fisco');
    expect(imu[0].account_id).toBeNull();
    expect(imu[1].account_id).toBe(a);
  });

  it('cancellando il conto la voce torna al conto della serie', () => {
    const { db, a, b } = setup();
    plan.saveLoan(db, { name: 'Prestito due', kind: 'prestito', lender: null, principal_cents: 20000, annual_rate: 0, first_date: '2027-01-10', months: 2, method: 'francese', account_id: a, notes: null });
    const r = items(db).filter((i) => i.source === 'rata');
    plan.setPlannedAccount(db, r[1], b, false);
    db.run('DELETE FROM accounts WHERE id = ?', [b]);
    expect(items(db).filter((i) => i.source === 'rata').map((x) => x.account_id)).toEqual([a, a]);
  });
});

describe('periodi e filtro dei movimenti', () => {
  it('1M, 2M, 3M, 5M, 1A partono dallo stesso giorno di N mesi fa (escluso)', async () => {
    const { periodFrom } = await import('../src/domain/periods');
    expect(periodFrom('1M', '2026-12-12')).toBe('2026-11-13');
    expect(periodFrom('5M', '2026-12-12')).toBe('2026-07-13');
    expect(periodFrom('1A', '2026-12-12')).toBe('2025-12-13');
  });
  it('listTransactions con from tiene solo i movimenti dal giorno indicato', () => {
    const { db, a } = setup();
    for (const [d, c] of [['2026-10-01', -100], ['2026-11-20', -200], ['2026-12-10', -300]] as const)
      repo.addTransaction(db, { account_id: a, date: d, amount_cents: c, description: 'Prova', category_id: null, notes: null });
    expect(repo.listTransactions(db, { from: '2026-11-13' }).map((t) => t.amount_cents)).toEqual([-300, -200]);
  });
  it('nota del risparmio: niente percentuali assurde', async () => {
    const { savingsNote } = await import('../src/domain/stats');
    expect(savingsNote(0.25)).toBe('25% delle entrate');
    expect(savingsNote(-0.3)).toBe('speso il 130% delle entrate');
    expect(savingsNote(-7.51)).toBe('uscite più che doppie delle entrate');
  });
});

describe('report del periodo', () => {
  it('riepilogo, categorie e movimenti del periodo, anche in Excel', async () => {
    const { reportSheets } = await import('../src/domain/periodReport');
    const { sheetsToXlsx } = await import('../src/domain/exportData');
    const { db, a } = setup();
    repo.addTransaction(db, { account_id: a, date: '2026-12-01', amount_cents: 150000, description: 'Stipendio prova', category_id: null, notes: null });
    repo.addTransaction(db, { account_id: a, date: '2026-12-05', amount_cents: -4000, description: 'Spesa prova', category_id: null, notes: null });
    repo.addTransaction(db, { account_id: a, date: '2026-09-05', amount_cents: -9999, description: 'Fuori periodo', category_id: null, notes: null });
    const sheets = reportSheets(db, '1M', TODAY);
    const sum = sheets.find((s) => s.name === 'Riepilogo')!;
    expect(sum.rows[0][1]).toBe(150000);
    expect(sum.rows[1][1]).toBe(4000);
    expect(sum.rows[2][1]).toBe(146000);
    expect(sheets.find((s) => s.name === 'Movimenti')!.rows.map((r) => r[2])).toEqual(['Stipendio prova', 'Spesa prova']);
    expect(sheetsToXlsx(sheets).length).toBeGreaterThan(1000);
  });
});
