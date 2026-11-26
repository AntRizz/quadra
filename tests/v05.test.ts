import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as plan from '../src/domain/planRepo';
import { monthPace } from '../src/domain/stats';
import { calendarMonth } from '../src/domain/calendar';
import * as subs from '../src/domain/subscriptions';
import * as att from '../src/domain/attachments';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

function setup() {
  const db = Db.create(SQL);
  const a = repo.createAccount(db, { name: 'Conto', kind: 'conto', opening_balance_cents: 100000 });
  const add = (date: string, cents: number, description: string) =>
    repo.addTransaction(db, { account_id: a, date, amount_cents: cents, description, category_id: null, notes: null });
  return { db, a, add };
}

describe('ritmo di spesa del mese', () => {
  it('cumulata del mese, del mese scorso e media di 3 mesi', () => {
    const { db, add } = setup();
    add('2026-08-05', -10000, 'Spesa A');
    add('2026-09-05', -20000, 'Spesa A');
    add('2026-10-05', -30000, 'Spesa A');
    add('2026-10-31', -5000, 'Spesa B'); // ottobre ha 31 giorni, novembre 30: finisce nell'ultimo giorno
    add('2026-11-02', -1000, 'Spesa A');
    add('2026-11-03', 50000, 'Entrata'); // le entrate non contano
    add('2026-11-04', -2000, 'Spesa A');
    const p = monthPace(db, '2026-11-04');
    expect(p.days).toBe(30);
    expect(p.current).toEqual([0, 1000, 1000, 3000]);
    expect(p.prev[3]).toBe(0);
    expect(p.prev[4]).toBe(30000);
    expect(p.prev[29]).toBe(35000);
    expect(p.avg3![4]).toBe(20000);
    expect(p.avg3![29]).toBe(Math.round((10000 + 20000 + 35000) / 3));
  });
});

describe('calendario', () => {
  it('somma per giorno senza giroconti e mostra le scadenze future', () => {
    const { db, add } = setup();
    add('2026-11-03', -4000, 'Bar');
    add('2026-11-03', -1000, 'Bar');
    add('2026-11-10', 150000, 'Stipendio');
    const g = add('2026-11-11', -20000, 'Giroconto');
    repo.markTransfer(db, g, true);
    plan.saveReminder(db, { title: 'Bolletta luce', amount_cents: -8000, due_date: '2026-11-20', recurrence: 'mensile', category_id: null, account_id: null, notice_days: 3, notes: null });
    const c = calendarMonth(db, '2026-11', '2026-11-15');
    expect(c.offset).toBe(6); // 1 novembre 2026 è domenica
    expect(c.days[2]).toMatchObject({ expense_cents: 5000, count: 2 });
    expect(c.days[10]).toMatchObject({ expense_cents: 0, count: 1 });
    expect([c.income_cents, c.expense_cents]).toEqual([150000, 5000]);
    expect(c.days[19].planned.map((p) => p.title)).toEqual(['Bolletta luce']);
    expect(c.planned_cents).toBe(-8000);
    // mese passato: niente scadenze
    expect(calendarMonth(db, '2026-10', '2026-11-15').planned_cents).toBe(0);
  });
});

describe('abbonamenti', () => {
  it('riconosce mensili e annuali, ignora la spesa irregolare, segnala aumento e disdetta', () => {
    const { db, add } = setup();
    for (const d of ['2026-06-03', '2026-07-03', '2026-08-03', '2026-09-03', '2026-10-03', '2026-11-03']) add(d, d >= '2026-10' ? -1399 : -1299, 'NETFLIX.COM Amsterdam');
    for (const d of ['2026-05-15', '2026-06-15', '2026-07-15']) add(d, -999, 'SPOTIFY AB');
    add('2025-03-10', -4999, 'AMAZON PRIME annuale');
    add('2026-03-11', -4999, 'AMAZON PRIME annuale');
    for (const [d, c] of [['2026-10-02', -4523], ['2026-10-09', -8812], ['2026-10-16', -3210], ['2026-10-23', -6650], ['2026-10-30', -2999]] as const) add(d, c, 'ESSELUNGA');
    const list = subs.detectSubscriptions(db, '2026-11-20');
    const by = Object.fromEntries(list.map((s) => [s.name, s]));
    expect(Object.keys(by).sort()).toEqual(['AMAZON PRIME annuale', 'NETFLIX.COM Amsterdam', 'SPOTIFY AB']);
    expect(by['NETFLIX.COM Amsterdam']).toMatchObject({ cadence: 'mensile', amount_cents: 1399, previous_cents: 1299, changed_on: '2026-10-03', active: true, next_date: '2026-12-03', kind: 'abbonamento' });
    expect(by['SPOTIFY AB'].active).toBe(false);
    expect(by['AMAZON PRIME annuale']).toMatchObject({ cadence: 'annuale', monthly_cents: 417, active: true });
    expect(subs.subscriptionTotals(list).monthly_cents).toBe(1399 + 417);
    subs.setSubscriptionIgnored(db, by['SPOTIFY AB'].key, true);
    expect(subs.detectSubscriptions(db, '2026-11-20').some((s) => s.name === 'SPOTIFY AB')).toBe(false);
  });

  it('separa le spese fisse grosse (affitto) dagli abbonamenti', () => {
    const { db, add } = setup();
    for (const d of ['2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01']) add(d, -65000, 'AFFITTO MARIO BIANCHI');
    const [s] = subs.detectSubscriptions(db, '2026-11-20');
    expect(s.kind).toBe('fissa');
    expect(subs.subscriptionTotals([s], 'abbonamento').monthly_cents).toBe(0);
  });

  it('segnala il prezzo cambiato rispetto all\'addebito prima', () => {
    const { db, add } = setup();
    add('2026-08-05', -799, 'DAZN');
    add('2026-09-05', -799, 'DAZN');
    add('2026-10-05', -899, 'DAZN');
    expect(subs.detectSubscriptions(db, '2026-10-20')[0]).toMatchObject({ amount_cents: 899, previous_cents: 799 });
  });
});

describe('scontrini', () => {
  it('salva, legge e cancella con il movimento', () => {
    const { db, add } = setup();
    const t = add('2026-11-03', -4000, 'Ferramenta');
    const bytes = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
    const id = att.addAttachment(db, t, 'image/jpeg', bytes);
    expect(att.listAttachments(db, t)).toMatchObject([{ id, size: 7, mime: 'image/jpeg' }]);
    expect(Array.from(att.getAttachment(db, id)!.data)).toEqual(Array.from(bytes));
    expect(repo.listTransactions(db)[0].att_count).toBe(1);
    // sopravvive a export/import (backup)
    const db2 = Db.create(SQL, db.export());
    expect(att.attachmentsSize(db2)).toEqual({ count: 1, bytes: 7 });
    repo.deleteTransaction(db, t);
    expect(att.attachmentsSize(db).count).toBe(0);
  });
});
