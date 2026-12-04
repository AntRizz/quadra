// Spesa condivisa (dati inventati): pizza pagata da me, quota dell'amico come credito, saldo su un conto.
import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as plan from '../src/domain/planRepo';
import * as people from '../src/domain/peopleRepo';
import * as splits from '../src/domain/splits';
import { monthlyFlows } from '../src/domain/reports';
import { calendarMonth } from '../src/domain/calendar';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

const bal = (db: Db, id: number) => repo.listAccounts(db).find((a) => a.id === id)!.balance_cents;
const spent = (db: Db, m: string) => monthlyFlows(db, [m])[0]?.expense_cents ?? 0;
const earned = (db: Db, m: string) => monthlyFlows(db, [m])[0]?.income_cents ?? 0;

describe('spesa condivisa', () => {
  it('pizza 30 € pagata da me, 15 € li deve Marco: credito, saldo su un altro conto, tutto a posto', () => {
    const db = Db.create(SQL);
    const carta = repo.createAccount(db, { name: 'Carta prova', kind: 'conto', opening_balance_cents: 10000 });
    const altro = repo.createAccount(db, { name: 'Altro prova', kind: 'conto' });
    const tx = repo.addTransaction(db, { account_id: carta, date: '2026-12-03', amount_cents: -3000, description: 'Pizzeria', category_id: null, notes: null });
    const [loan] = people.shareExpense(db, tx, [{ person: 'Marco', amount_cents: 1500 }]);

    // il conto ha pagato 30 €, ma la mia spesa è 15 €; Marco mi deve 15 €
    expect(bal(db, carta)).toBe(7000);
    expect(spent(db, '2026-12')).toBe(1500);
    expect(splits.splitTotal(db, tx)).toBe(-3000);
    expect(people.peopleTotals(db).credits_cents).toBe(1500);
    expect(people.sharedCredits(db, tx).map((c) => c.loan.person)).toEqual(['Marco']);
    expect(splits.splitParts(db, tx)).toHaveLength(0); // la quota non è una "parte di categoria"
    expect(people.creditMessage(people.getPersonLoan(db, loan)!, 'Profilo Prova', '2026-12-04')).toBe(
      "Ciao Marco, ieri ci siamo divertiti! Ricordati poi di mandarmi 15,00\u00a0€ per Pizzeria. Grazie,\nDall'app Quadra di Profilo Prova",
    );
    expect(people.whenWords('2026-12-04', '2026-12-04')).toBe('oggi');
    expect(people.whenWords('2026-11-08', '2026-12-04')).toBe("l'8 novembre");
    expect(people.whenWords('2025-12-30', '2026-01-04')).toBe('il 30 dicembre 2025');

    // Marco paga: scelgo il conto, entrata scritta, credito chiuso, nessun guadagno finto
    people.settleOnAccount(db, loan, altro, '2026-12-05');
    expect(bal(db, altro)).toBe(1500);
    expect(people.getPersonLoan(db, loan)!.closed).toBe(1);
    expect(earned(db, '2026-12')).toBe(0);
    expect(people.peopleTotals(db).credits_cents).toBe(0);

    // togliere la condivisione rimette tutto com'era (anche l'entrata scritta da Quadra sparisce)
    people.deletePersonLoan(db, loan);
    expect(db.get<{ amount_cents: number }>('SELECT amount_cents FROM transactions WHERE id = ?', [tx])!.amount_cents).toBe(-3000);
    expect(bal(db, altro)).toBe(0);
    expect(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM transactions')!.n).toBe(1);
  });

  it('più persone, parti uguali, divisione per categorie che non tocca le quote', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Conto prova', kind: 'conto' });
    const tx = repo.addTransaction(db, { account_id: a, date: '2026-12-01', amount_cents: -4000, description: 'Cena', category_id: null, notes: null });
    const each = people.equalShares(4000, 3);
    expect(each).toBe(1000);
    people.shareExpense(db, tx, [{ person: 'Anna', amount_cents: each }, { person: 'Luca', amount_cents: each }, { person: 'Sara', amount_cents: each }]);
    expect(spent(db, '2026-12')).toBe(1000);
    // dividere la mia parte in categorie non cancella le quote degli altri
    splits.splitTransaction(db, tx, [{ category_id: null, amount_cents: 400 }]);
    expect(people.sharedCredits(db, tx)).toHaveLength(3);
    expect(splits.splitTotal(db, tx)).toBe(-4000);
    splits.mergeSplit(db, tx);
    expect(people.sharedCredits(db, tx)).toHaveLength(3);
    expect(db.get<{ amount_cents: number }>('SELECT amount_cents FROM transactions WHERE id = ?', [tx])!.amount_cents).toBe(-1000);
    // le quote non possono superare la spesa
    expect(() => people.shareExpense(db, tx, [{ person: 'Paolo', amount_cents: 1000 }])).toThrow();
  });

  it('una sola persona per tutto: il movimento intero diventa il credito; pagamento già importato si collega', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Conto prova', kind: 'conto' });
    const tx = repo.addTransaction(db, { account_id: a, date: '2026-12-01', amount_cents: -2000, description: 'Regalo', category_id: null, notes: null });
    const [loan] = people.shareExpense(db, tx, [{ person: 'Giulia', amount_cents: 2000 }]);
    expect(spent(db, '2026-12')).toBe(0);
    const inc = repo.addTransaction(db, { account_id: a, date: '2026-12-04', amount_cents: 2000, description: 'Bonifico', category_id: null, notes: null });
    expect(people.settleCandidates(db, loan).map((c) => c.id)).toEqual([inc]);
    people.addRepayment(db, loan, 2000, '2026-12-04', null, inc);
    expect(people.getPersonLoan(db, loan)!.closed).toBe(1);
    expect(earned(db, '2026-12')).toBe(0);
  });
});

describe('calendario per conto', () => {
  it('con un conto scelto, scadenze e rate di altri conti (o senza conto) non compaiono', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'A prova', kind: 'conto' });
    const b = repo.createAccount(db, { name: 'B prova', kind: 'conto' });
    plan.saveReminder(db, { title: 'Bolletta A', amount_cents: -1000, due_date: '2026-12-20', recurrence: 'nessuna', category_id: null, account_id: a, notice_days: 3, notes: null });
    plan.saveReminder(db, { title: 'Bolletta B', amount_cents: -2000, due_date: '2026-12-21', recurrence: 'nessuna', category_id: null, account_id: b, notice_days: 3, notes: null });
    plan.saveReminder(db, { title: 'Senza conto', amount_cents: -4000, due_date: '2026-12-22', recurrence: 'nessuna', category_id: null, account_id: null, notice_days: 3, notes: null });
    expect(calendarMonth(db, '2026-12', '2026-12-04').planned_cents).toBe(-7000);
    expect(calendarMonth(db, '2026-12', '2026-12-04', [a]).planned_cents).toBe(-1000);
    expect(calendarMonth(db, '2026-12', '2026-12-04', [a, b]).planned_cents).toBe(-3000);
  });
});
