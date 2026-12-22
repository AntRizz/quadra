// Rate da pagare, voci scadute nella previsione, giorno e conto del pagamento. Solo dati inventati.
import { beforeAll, describe, expect, it } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as plan from '../src/domain/planRepo';
import { netWorthHistory } from '../src/domain/history';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

function setup() {
  const db = Db.create(SQL);
  const a = repo.createAccount(db, { name: 'Conto prova', kind: 'conto', opening_balance_cents: 200000, opening_date: '2026-01-01' });
  const b = repo.createAccount(db, { name: 'Carta prova', kind: 'prepagata', opening_balance_cents: 50000, opening_date: '2026-01-01' });
  return { db, a, b };
}
function loan(db: Db, account_id: number | null, first_date = '2026-05-20', months = 3, created = '2026-05-01 10:00:00') {
  const id = plan.saveLoan(db, { name: 'Bici prova', kind: 'finanziamento', lender: null, principal_cents: 30000, annual_rate: 0, first_date, months, method: 'francese', account_id, notes: null });
  db.run('UPDATE loans SET created_at = ? WHERE id = ?', [created, id]);
  return id;
}
const status = (db: Db, today: string) => plan.loansWithStatus(db, today)[0].status;
const rates = (db: Db, today: string) => plan.agenda(db, today, '2026-12-31').filter((i) => i.source === 'rata');
const reminder = (due_date: string, amount_cents: number, account_id: number | null, recurrence: 'mensile' | 'nessuna' = 'mensile') =>
  ({ title: 'Voce prova', amount_cents, due_date, recurrence, category_id: null, account_id, notice_days: 3, notes: null });

describe('debito residuo e rate', () => {
  it('la rata di oggi non segnata non abbassa il debito, segnata sì', () => {
    const { db, a } = setup();
    loan(db, a);
    expect(status(db, '2026-05-20').residual_cents).toBe(30000);
    expect(plan.alerts(db, '2026-05-20').some((x) => x.text.includes('oggi'))).toBe(true);
    const before = plan.netWorth(db, '2026-05-20').net_cents;
    plan.completeInstallment(db, rates(db, '2026-05-20')[0], { record: true, date: '2026-05-20' });
    expect(status(db, '2026-05-20').residual_cents).toBe(20000);
    // pagare una rata a tasso zero non cambia il patrimonio
    expect(plan.netWorth(db, '2026-05-20').net_cents).toBe(before);
  });

  it('una rata pagata in anticipo abbassa subito il debito', () => {
    const { db, a } = setup();
    loan(db, a);
    plan.completeInstallment(db, rates(db, '2026-05-10')[0]);
    const s = status(db, '2026-05-10');
    expect([s.paid, s.residual_cents, s.next!.n]).toEqual([1, 20000, 2]);
  });

  it('passata e non segnata resta scaduta, poi si dà per addebitata', () => {
    const { db, a } = setup();
    loan(db, a);
    expect(rates(db, '2026-05-25')[0].date).toBe('2026-05-20');
    expect(plan.alerts(db, '2026-05-25')[0].text).toContain('scaduta da 5 giorni');
    expect(rates(db, '2026-06-30').map((i) => i.date)).toEqual(['2026-06-20', '2026-07-20']);
    expect(status(db, '2026-06-30').residual_cents).toBe(20000);
  });

  it('le rate precedenti all’inserimento del finanziamento valgono pagate', () => {
    const { db, a } = setup();
    loan(db, a, '2026-03-20', 6, '2026-05-25 10:00:00');
    expect(status(db, '2026-05-25').paid).toBe(3);
    expect(rates(db, '2026-05-25')[0].date).toBe('2026-06-20');
  });

  it('lo storico di oggi coincide con il debito di oggi', () => {
    const { db, a } = setup();
    loan(db, a);
    repo.addTransaction(db, { account_id: a, date: '2026-05-02', amount_cents: -100, description: 'Prova', category_id: null, notes: null });
    expect(netWorthHistory(db, 3, '2026-05-25').at(-1)!.debts_cents).toBe(plan.netWorth(db, '2026-05-25').debts_cents);
  });
});

describe('previsione di cassa', () => {
  it('le voci scadute o di oggi non ancora segnate contano nel mese in corso, una volta sola', () => {
    const { db, a } = setup();
    plan.saveReminder(db, reminder('2026-05-15', -40000, a));
    plan.saveReminder(db, reminder('2026-05-22', -1000, a, 'nessuna'));
    const f = plan.forecast(db, 2, '2026-05-22');
    expect(f.months.map((m) => m.known_cents)).toEqual([-41000, -40000]);
  });

  it('una rata già pagata in anticipo non si conta di nuovo', () => {
    const { db, a } = setup();
    loan(db, a);
    plan.completeInstallment(db, rates(db, '2026-05-10')[0]);
    expect(plan.forecast(db, 2, '2026-05-10').months.map((m) => m.known_cents)).toEqual([0, -10000]);
  });
});

describe('giorno e conto del pagamento', () => {
  it('scadenza senza conto: si registra sul conto e nel giorno scelti', () => {
    const { db, b } = setup();
    const id = plan.saveReminder(db, reminder('2026-05-18', -10000, null, 'nessuna'));
    plan.completeReminder(db, id, { record: true, date: '2026-05-18', account_id: b });
    expect(repo.listTransactions(db, {}).map((t) => [t.account_id, t.date, t.amount_cents])).toEqual([[b, '2026-05-18', -10000]]);
  });

  it('rata: il conto scelto vale più di quello del finanziamento', () => {
    const { db, a, b } = setup();
    loan(db, a);
    plan.completeInstallment(db, rates(db, '2026-05-25')[0], { record: true, date: '2026-05-20', account_id: b });
    expect(repo.listTransactions(db, {}).map((t) => [t.account_id, t.date])).toEqual([[b, '2026-05-20']]);
  });
});
