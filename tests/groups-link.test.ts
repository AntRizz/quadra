import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as gr from '../src/domain/groups';
import * as repo from '../src/domain/repo';
import { totals } from '../src/domain/stats';
import { addDays } from '../src/domain/dates';
import { planNotifications } from '../src/domain/notifyPlan';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

const R = { from: '2026-08-01', to: '2026-08-31' };

describe('spese di gruppo collegate al conto', () => {
  it('collega: la parte degli altri esce dalle mie spese; scollega: torna tutto', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Conto', kind: 'conto' });
    const tx = repo.addTransaction(db, { account_id: a, date: '2026-08-02', amount_cents: -9000, description: 'Ristorante', category_id: null, notes: null });
    const id = gr.saveGroup(db, { name: 'Cena', kind: 'spese', members: ['Luca', 'Sara'] });
    const eid = gr.addExpense(db, id, { date: '2026-08-01', description: 'Cena', amount_cents: 9000, payer: gr.ME, mode: 'uguale', shares: {} });
    const e = gr.getGroup(db, id)!.expenses[0];
    expect(gr.expenseCandidates(db, e).map((t) => t.id)).toEqual([tx]);
    expect(totals(db, R).expense_cents).toBe(9000);

    gr.linkExpense(db, id, eid, tx);
    expect(totals(db, R).expense_cents).toBe(3000);
    expect(gr.getGroup(db, id)!.expenses[0].tx_id).toBe(tx);
    expect(gr.expenseCandidates(db, e)).toEqual([]);

    gr.unlinkExpense(db, id, eid);
    expect(totals(db, R).expense_cents).toBe(9000);
    expect(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM transactions')!.n).toBe(1);
    expect(gr.getGroup(db, id)!.expenses[0].tx_id).toBeNull();
  });

  it('spesa tutta per gli altri: il movimento intero esce dalle spese', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Conto', kind: 'conto' });
    const tx = repo.addTransaction(db, { account_id: a, date: '2026-08-05', amount_cents: -2000, description: 'Biglietti', category_id: null, notes: null });
    const id = gr.saveGroup(db, { name: 'Gita', kind: 'spese', members: ['Luca'] });
    const eid = gr.addExpense(db, id, { date: '2026-08-05', description: 'Biglietti', amount_cents: 2000, payer: gr.ME, mode: 'importi', shares: { io: 0, Luca: 2000 } });
    gr.linkExpense(db, id, eid, tx);
    expect(totals(db, R).expense_cents).toBe(0);
  });

  it('promemoria 7 giorni dopo la richiesta, finché non paga', () => {
    const db = Db.create(SQL);
    const id = gr.saveGroup(db, { name: 'Cena', kind: 'spese', members: ['Luca'] });
    gr.addExpense(db, id, { date: '2026-08-01', description: 'Cena', amount_cents: 4000, payer: gr.ME, mode: 'uguale', shares: {} });
    gr.noteRequest(db, id, 'Luca', 2000, '2026-08-02');
    const r = gr.requestReminders(db, addDays);
    expect(r).toHaveLength(1);
    expect(r[0].date).toBe('2026-08-09');
    expect(r[0].title).not.toMatch(/€|20/);
    const plan = planNotifications(r, new Date(2026, 7, 3));
    expect(plan).toHaveLength(1);
    expect(plan[0].at.getDate()).toBe(9);
    gr.addPayment(db, id, { date: '2026-08-04', from: 'Luca', to: gr.ME, amount_cents: 2000 });
    expect(gr.requestReminders(db, addDays)).toEqual([]);
  });
});
