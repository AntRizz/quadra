import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { amortization, loanStatus, occurrences, nextDue, buildIcs } from '../src/domain/plans';
import { addMonths } from '../src/domain/dates';
import { Db } from '../src/db/database';
import { MIGRATIONS } from '../src/db/schema';
import * as repo from '../src/domain/repo';
import * as plan from '../src/domain/planRepo';
import { parseCsvText } from '../src/import/readers';
import { applyMapping, detectMapping } from '../src/import/mapping';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

describe('ammortamento', () => {
  it('francese: 100.000 € al 3% per 20 anni → rata 554,60 €, chiude a zero', () => {
    const s = amortization({ principal_cents: 10_000_000, annual_rate: 3, first_date: '2026-01-31', months: 240, method: 'francese' });
    expect(s).toHaveLength(240);
    expect(s[0].payment_cents).toBe(55460);
    expect(s[0].interest_cents).toBe(25000);
    expect(s.at(-1)!.residual_cents).toBe(0);
    expect(s.reduce((t, r) => t + r.principal_cents, 0)).toBe(10_000_000);
    expect(s[1].date).toBe('2026-02-28');
    expect(s[2].date).toBe('2026-03-31');
  });
  it('italiano: quota capitale costante, rata decrescente', () => {
    const s = amortization({ principal_cents: 1_200_000, annual_rate: 6, first_date: '2026-01-10', months: 12, method: 'italiano' });
    expect(s[0]).toMatchObject({ principal_cents: 100000, interest_cents: 6000, payment_cents: 106000 });
    expect(s.at(-1)!.payment_cents).toBeLessThan(s[0].payment_cents);
    expect(s.at(-1)!.residual_cents).toBe(0);
  });
  it('tasso zero e stato a una data', () => {
    const loan = { id: 1, name: 'Tasso zero', kind: 'finanziamento' as const, lender: null, principal_cents: 120000, annual_rate: 0, first_date: '2026-01-15', months: 12, method: 'francese' as const, account_id: null, notes: null, archived: 0 };
    const st = loanStatus(loan, '2026-03-20');
    expect(st.paid).toBe(3);
    expect(st.residual_cents).toBe(90000);
    expect(st.next!.date).toBe('2026-04-15');
  });
});

describe('scadenze', () => {
  it('ricorrenze e scadenza successiva', () => {
    const r = { due_date: '2026-01-31', recurrence: 'mensile' as const, done: 0 };
    expect(occurrences(r, '2026-01-01', '2026-04-30')).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
    expect(nextDue({ due_date: '2026-06-16', recurrence: 'annuale' })).toBe('2027-06-16');
    expect(nextDue({ due_date: '2026-06-16', recurrence: 'nessuna' })).toBeNull();
    expect(addMonths('2024-02-29', 12)).toBe('2025-02-28');
  });
  it('completare una scadenza ricorrente la sposta avanti e registra il movimento', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Conto', kind: 'conto' });
    const id = plan.saveReminder(db, { title: 'Bollo auto', amount_cents: -21000, due_date: '2026-12-01', recurrence: 'annuale', category_id: null, account_id: a, notice_days: 7, notes: null });
    expect(plan.alerts(db, '2026-11-26').some((x) => x.text.startsWith('Bollo auto'))).toBe(true);
    plan.completeReminder(db, id, { record: true, date: '2026-11-28' });
    expect(plan.listReminders(db)[0].due_date).toBe('2027-12-01');
    expect(repo.listAccounts(db)[0].balance_cents).toBe(-21000);
  });
  it('file calendario valido', () => {
    const ics = buildIcs([{ uid: 'a', date: '2026-12-01', title: 'IMU, saldo', rrule: 'FREQ=YEARLY', alarmDays: 3 }], new Date('2026-11-24T10:00:00Z'));
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261201');
    expect(ics).toContain('SUMMARY:IMU\\, saldo');
    expect(ics).toContain('TRIGGER:-P3DT0H');
    expect(ics.split('\r\n').filter((l) => l === 'BEGIN:VEVENT')).toHaveLength(1);
  });
});

describe('patrimonio, budget, salvadanai, previsione', () => {
  it('patrimonio netto sottrae il debito residuo', () => {
    const db = Db.create(SQL);
    repo.createAccount(db, { name: 'Conto', kind: 'conto', opening_balance_cents: 500000 });
    plan.saveLoan(db, { name: 'Auto', kind: 'finanziamento', lender: null, principal_cents: 120000, annual_rate: 0, first_date: '2026-01-15', months: 12, method: 'francese', account_id: null, notes: null });
    const g = plan.saveGoal(db, { name: 'Vacanze', target_cents: 100000, target_date: '2027-06-30' });
    plan.addGoalMove(db, g, 20000, '2026-11-01');
    const nw = plan.netWorth(db, '2026-03-20');
    expect(nw.debts_cents).toBe(90000);
    expect(nw.net_cents).toBe(500000 - 90000);
    expect(nw.goals_cents).toBe(20000);
    expect(plan.monthlyNeeded(plan.listGoals(db)[0], '2026-11-24')).toBe(Math.ceil(80000 / 7));
  });
  it('budget di gruppo somma le voci figlie e avvisa', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Conto', kind: 'conto' });
    const opts = repo.categoryOptions(repo.listCategories(db));
    const spesa = opts.find((o) => o.label === 'Alimentari › Spesa')!.id;
    const group = repo.listCategories(db).find((c) => c.name === 'Alimentari' && c.parent_id == null)!.id;
    repo.addTransaction(db, { account_id: a, date: '2026-11-05', amount_cents: -46000, description: 'Spesa', category_id: spesa });
    plan.setBudget(db, group, 50000);
    expect(plan.budgetStatus(db, '2026-11')[0]).toMatchObject({ spent_cents: 46000, budget_cents: 50000 });
    expect(plan.alerts(db, '2026-11-24').some((x) => x.text.includes('quasi finito'))).toBe(true);
  });
  it('previsione: con poco storico usa scadenze e rate', () => {
    const db = Db.create(SQL);
    repo.createAccount(db, { name: 'Conto', kind: 'conto', opening_balance_cents: 100000 });
    plan.saveReminder(db, { title: 'Assicurazione', amount_cents: -60000, due_date: '2027-01-10', recurrence: 'annuale', category_id: null, account_id: null, notice_days: 3, notes: null });
    plan.saveLoan(db, { name: 'Prestito', kind: 'prestito', lender: null, principal_cents: 120000, annual_rate: 0, first_date: '2026-12-15', months: 12, method: 'francese', account_id: null, notes: null });
    const f = plan.forecast(db, 3, '2026-11-24');
    expect(f.method).toBe('scadenze');
    expect(f.months.map((m) => m.balance_cents)).toEqual([100000, 90000, 20000]);
  });
});

describe('giroconti verso se stessi e aggiornamento dati', () => {
  it('riconosce il proprio nome in entrambi gli ordini', () => {
    expect(repo.isSelfTransfer('To Mario Rossi', 'Mario Rossi')).toBe(true);
    expect(repo.isSelfTransfer('Pagamento da ROSSI MARIO', 'Mario Rossi')).toBe(true);
    expect(repo.isSelfTransfer('Pagamento da Mario Bianchi', 'Mario Rossi')).toBe(false);
    const db = Db.create(SQL);
    db.setMeta('owner_name', 'Mario Rossi');
    const a = repo.createAccount(db, { name: 'Revolut', kind: 'prepagata' });
    const g = parseCsvText('Data;Descrizione;Importo\n01/11/2026;To Mario Rossi;-50,00\n');
    expect(repo.importRows(db, a, applyMapping(g, detectMapping(g)!).rows, 'r.csv').transfers + repo.listTransactions(db, {}).filter((t) => t.is_transfer).length).toBeGreaterThan(0);
  });
  it('un archivio della versione precedente viene aggiornato senza perdere dati', () => {
    const raw = new SQL.Database();
    raw.exec(MIGRATIONS[0]);
    raw.run("INSERT INTO meta (key, value) VALUES ('schema_version', '1')");
    raw.run("INSERT INTO accounts (name, kind, opening_balance_cents) VALUES ('Vecchio', 'conto', 1234)");
    const db = Db.create(SQL, raw.export());
    expect(db.getMeta('schema_version')).toBe(String(MIGRATIONS.length));
    expect(repo.listAccounts(db)[0].balance_cents).toBe(1234);
    expect(plan.listLoans(db)).toEqual([]);
  });
});

describe('abbinamento automatico', () => {
  it('riconosce rata e scadenza nei movimenti importati', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Conto', kind: 'conto' });
    const loanId = plan.saveLoan(db, { name: 'Mutuo casa', kind: 'mutuo', lender: null, principal_cents: 10_000_000, annual_rate: 3, first_date: '2026-10-31', months: 240, method: 'francese', account_id: a, notes: null });
    const rid = plan.saveReminder(db, { title: 'Luce', amount_cents: -8000, due_date: '2026-11-10', recurrence: 'bimestrale', category_id: null, account_id: a, notice_days: 3, notes: null });
    const g = parseCsvText('Data;Descrizione;Importo\n31/10/2026;ADDEBITO RATA MUTUO;-554,60\n12/11/2026;SDD FORNITORE ENERGIA;-81,20\n15/11/2026;Cena;-81,20\n');
    const s = repo.importRows(db, a, applyMapping(g, detectMapping(g)!).rows, 'f.csv');
    const ids = db.all<{ id: number }>('SELECT id FROM transactions WHERE import_batch_id = ?', [s.batchId]).map((r) => r.id);
    expect(plan.matchPlans(db, ids)).toEqual({ reminders: 1, installments: 1, doubts: 0 });
    expect(plan.listReminders(db).find((r) => r.id === rid)!.due_date).toBe('2027-01-10');
    expect([...plan.paidInstallments(db, loanId)]).toEqual([1]);
    const mutuo = repo.listTransactions(db, {}).find((t) => t.description.includes('MUTUO'))!;
    expect(mutuo.category_label).toBe('Casa › Mutuo');
    // reimportare non abbina di nuovo
    expect(plan.matchPlans(db, ids)).toEqual({ reminders: 0, installments: 0, doubts: 0 });
  });
});
