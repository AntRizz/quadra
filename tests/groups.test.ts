import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as gr from '../src/domain/groups';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

describe('spese condivise', () => {
  it('divide, calcola chi deve cosa e semplifica i passaggi', () => {
    const db = Db.create(SQL);
    const id = gr.saveGroup(db, { name: 'Casa al mare', kind: 'spese', members: ['Luca', 'Sara'] });
    gr.addExpense(db, id, { date: '2026-08-01', description: 'Affitto', amount_cents: 90000, payer: gr.ME, mode: 'uguale', shares: {} });
    gr.addExpense(db, id, { date: '2026-08-02', description: 'Spesa', amount_cents: 10000, payer: 'Luca', mode: 'uguale', shares: {} });
    gr.addExpense(db, id, { date: '2026-08-03', description: 'Cena', amount_cents: 10000, payer: 'Sara', mode: 'percentuali', shares: { io: 50, Luca: 50, Sara: 0 } });
    const g = gr.getGroup(db, id)!;
    const b = gr.balances(g);
    expect(b.io + b.Luca + b.Sara).toBe(0);
    expect(b).toEqual({ io: 90000 - 30000 - 3334 - 5000, Luca: 10000 - 30000 - 3333 - 5000, Sara: 10000 - 30000 - 3333 });
    const s = gr.settle(g);
    expect(s.every((x) => x.to === gr.ME)).toBe(true);
    expect(s.reduce((t, x) => t + x.amount_cents, 0)).toBe(b.io);
    gr.addPayment(db, id, { date: '2026-08-10', from: 'Sara', to: gr.ME, amount_cents: -b.Sara });
    expect(gr.settle(gr.getGroup(db, id)!)).toEqual([{ from: 'Luca', to: gr.ME, amount_cents: -b.Luca }]);
  });

  it('controlla importi e percentuali, divide i centesimi senza perderne', () => {
    const e = { amount_cents: 1000, mode: 'quote' as const, shares: { io: 1, A: 2 } };
    const s = gr.shareOf(e, ['io', 'A']);
    expect(s.io + s.A).toBe(1000);
    expect(gr.splitError({ amount_cents: 1000, mode: 'importi', shares: { io: 400, A: 500 } }, ['io', 'A'])).toMatch(/invece di/);
    expect(gr.splitError({ amount_cents: 1000, mode: 'percentuali', shares: { io: 30, A: 70 } }, ['io', 'A'])).toBeNull();
  });

  it('colletta, IBAN, QR del bonifico e causale riconosciuta', () => {
    const db = Db.create(SQL);
    const id = gr.saveGroup(db, { name: 'Regalo Marta', kind: 'colletta', members: ['Anna', 'Bea', 'Carlo'], target_cents: 6000, iban: 'IT60 X054 2811 1010 0000 0123 456', holder: 'Mario Rossi' });
    expect(gr.validIban('IT60X0542811101000000123456')).toBe(true);
    expect(gr.validIban('IT61X0542811101000000123456')).toBe(false);
    const g = gr.getGroup(db, id)!;
    expect(gr.collection(g)).toEqual({ collected: 0, per_head: 2000, missing: ['Anna', 'Bea', 'Carlo'] });
    const ref = gr.requestRef(id, 'Bea');
    expect(gr.requestText(g, 'Bea', 2000)).toContain(ref);
    expect(gr.epcPayload({ name: 'Mario Rossi', iban: g.iban!, amount_cents: 2000, text: ref }).split('\n')).toEqual(['BCD', '002', '1', 'SCT', '', 'Mario Rossi', 'IT60X0542811101000000123456', 'EUR20.00', '', '', ref]);
    expect(gr.matchRequestPayments(db, [{ id: 7, date: '2026-12-01', amount_cents: 2000, description: `BONIFICO DA BEA ${ref} REGALO` }])).toBe(1);
    expect(gr.matchRequestPayments(db, [{ id: 7, date: '2026-12-01', amount_cents: 2000, description: `BONIFICO DA BEA ${ref}` }])).toBe(0);
    expect(gr.collection(gr.getGroup(db, id)!).missing).toEqual(['Anna', 'Carlo']);
    expect(gr.paypalLink('https://paypal.me/mariorossi', 2000)).toBe('https://paypal.me/mariorossi/20.00EUR');
  });

  it('si condivide con un file e chi lo importa vede le persone giuste', () => {
    const a = Db.create(SQL);
    const id = gr.saveGroup(a, { name: 'Viaggio', kind: 'spese', members: ['Luca'] });
    gr.addExpense(a, id, { date: '2026-07-01', description: 'Treno', amount_cents: 8000, payer: gr.ME, mode: 'uguale', shares: {} });
    const file = gr.exportGroup(gr.getGroup(a, id)!, 'Mario');
    const b = Db.create(SQL);
    expect(gr.importGroup(b, file, 'Luca')).toEqual({ id, added: 1 });
    const g = gr.getGroup(b, id)!;
    expect(g.members).toEqual(['Mario']);
    expect(gr.balances(g)).toEqual({ io: -4000, Mario: 4000 });
    expect(gr.importGroup(b, file, 'Luca').added).toBe(0);
  });
});
