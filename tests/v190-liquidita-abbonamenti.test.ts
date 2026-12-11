// 1.9.0: liquidità di oggi (libera/impegnata), abbonamenti a mano collegati all'import, affitti e noleggi.
// Solo dati inventati.
import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as plan from '../src/domain/planRepo';
import * as subs from '../src/domain/subscriptions';
import * as rent from '../src/domain/rentals';
import { available, horizonEnd } from '../src/domain/available';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

const TODAY = '2026-12-11';

function setup(balance = 200000) {
  const db = Db.create(SQL);
  const a = repo.createAccount(db, { name: 'Conto Esempio', kind: 'conto', opening_balance_cents: balance, opening_date: '2026-01-01' });
  repo.createAccount(db, { name: 'Deposito Esempio', kind: 'risparmio', opening_balance_cents: 900000, opening_date: '2026-01-01' });
  const add = (date: string, cents: number, description: string) =>
    repo.addTransaction(db, { account_id: a, date, amount_cents: cents, description, category_id: null, notes: null });
  return { db, a, add };
}

describe('liquidità di oggi: libera e impegnata', () => {
  it("orizzonte che parte da oggi", () => {
    expect(horizonEnd(TODAY, '1D')).toBe('2026-12-12');
    expect(horizonEnd(TODAY, '5D')).toBe('2026-12-16');
    expect(horizonEnd(TODAY, '1M')).toBe('2027-01-11');
    expect(horizonEnd(TODAY, '1Y')).toBe('2027-12-11');
  });

  it('esclude il conto deposito e conta le scadenze nel periodo scelto', () => {
    const { db, a } = setup();
    plan.saveReminder(db, { title: 'Bolletta', amount_cents: -10000, due_date: '2026-12-20', recurrence: 'mensile', category_id: null, account_id: a, notice_days: 3, notes: null });
    plan.saveReminder(db, { title: 'Rimborso', amount_cents: 5000, due_date: '2026-12-13', recurrence: 'nessuna', category_id: null, account_id: a, notice_days: 3, notes: null });
    const d1 = available(db, '1D', TODAY);
    expect(d1.liquidity_cents).toBe(200000);
    expect(d1.committed_cents).toBe(0);
    const m1 = available(db, '1M', TODAY);
    expect(m1.committed_cents).toBe(10000); // le entrate non riducono il rosso
    expect(m1.free_cents).toBe(190000);
    expect(available(db, '3M', TODAY).committed_cents).toBe(30000);
    // il giorno dopo la scadenza il periodo si sposta
    expect(available(db, '5D', '2026-12-16').committed_cents).toBe(10000);
  });

  it('impegni oltre la liquidità: sforamento senza negativi', () => {
    const { db, a } = setup(5000);
    plan.saveReminder(db, { title: 'Assicurazione', amount_cents: -20000, due_date: '2026-12-15', recurrence: 'nessuna', category_id: null, account_id: a, notice_days: 3, notes: null });
    const r = available(db, '1M', TODAY);
    expect(r.over_cents).toBe(15000);
    expect(r.free_cents).toBe(-15000);
  });

  it('rate di mutui e finanziamenti entrano nel rosso; gli addebiti ricorrenti non confermati no', () => {
    const { db, a, add } = setup();
    plan.saveLoan(db, { name: 'Mutuo Esempio', kind: 'mutuo', lender: null, principal_cents: 1200000, annual_rate: 0, first_date: '2026-01-25', months: 120, method: 'francese', account_id: a, notes: null });
    // gli addebiti passati della rata non abbinati al mutuo: riconosciuti come spesa fissa ricorrente
    for (const d of ['2026-09-25', '2026-10-25', '2026-11-25']) add(d, -10000, 'ADDEBITO RATA MUTUO');
    const r = available(db, '1M', TODAY);
    expect(r.items.filter((i) => i.cents === 10000)).toHaveLength(1);
    expect(r.items[0].source).toBe('rata');
    expect(r.unconfirmed).toBe(1);
  });
});

describe('abbonamenti a mano', () => {
  it('entra subito nel piano e poi si collega agli addebiti importati senza doppioni', () => {
    const { db, a, add } = setup();
    const id = subs.saveManualSubscription(db, { title: 'Netflix', amount_cents: 1399, recurrence: 'mensile', account_id: a, due_date: '2026-09-03' }, undefined);
    let list = subs.detectSubscriptions(db, '2026-08-20');
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ manual_id: id, count: 0, active: true });
    expect(available(db, '1M', '2026-08-20').committed_cents).toBe(1399);
    // tre mesi dopo l'import trova gli addebiti (data diversa da quella scritta: niente abbinamento automatico)
    for (const d of ['2026-09-15', '2026-10-15', '2026-11-15']) add(d, -1399, 'NETFLIX.COM Amsterdam');
    list = subs.detectSubscriptions(db, '2026-11-20');
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ manual_id: id, name: 'Netflix', count: 3 });
    expect(subs.linkManualSubscriptions(db, '2026-11-20')).toBe(1);
    const r = db.get<{ sub_key: string; due_date: string }>('SELECT sub_key, due_date FROM reminders WHERE id = ?', [id])!;
    expect(r.sub_key).toBe(list[0].key);
    expect(r.due_date > '2026-11-15').toBe(true);
    // nella barra una sola uscita al mese
    expect(available(db, '1M', '2026-11-20').items.filter((i) => i.title === 'Netflix')).toHaveLength(1);
    expect(available(db, '1M', '2026-11-20').committed_cents).toBe(1399);
  });

  it("aggiunto alle scadenze dall'elenco riconosciuto: resta uno solo", () => {
    const { db, a, add } = setup();
    for (const d of ['2026-09-03', '2026-10-03', '2026-11-03']) add(d, -999, 'SPOTIFY AB');
    const [s] = subs.detectSubscriptions(db, '2026-11-20');
    const rid = plan.saveReminder(db, { title: s.name, amount_cents: -999, due_date: '2026-12-03', recurrence: 'mensile', category_id: null, account_id: a, notice_days: 3, notes: 'Abbonamento riconosciuto dai movimenti' });
    db.run("UPDATE reminders SET kind = 'abbonamento', sub_key = ? WHERE id = ?", [s.key, rid]);
    const list = subs.detectSubscriptions(db, '2026-11-20');
    expect(list).toHaveLength(1);
    expect(list[0].manual_id).toBe(rid);
  });

  it('interrotto: dopo l\'ultimo pagamento sparisce dal piano, il conguaglio diventa una scadenza', () => {
    const { db, a } = setup();
    const id = subs.saveManualSubscription(db, { title: 'Ricarica telefono', amount_cents: 1000, recurrence: 'mensile', account_id: a, due_date: '2026-12-20' });
    subs.stopSubscription(db, id, '2026-12-20', { cents: -500, date: '2026-12-28' });
    const r = available(db, '6M', TODAY);
    expect(r.items.map((i) => [i.title, i.date, i.cents])).toEqual([
      ['Ricarica telefono', '2026-12-20', 1000],
      ['Conguaglio Ricarica telefono', '2026-12-28', 500],
    ]);
    const s = subs.detectSubscriptions(db, TODAY).find((x) => x.manual_id === id)!;
    expect(s.ended_on).toBe('2026-12-20');
    // ripreso: di nuovo ogni mese
    subs.resumeSubscription(db, id, '2027-02-01');
    expect(available(db, '1M', '2027-02-01').items.filter((i) => i.title === 'Ricarica telefono')).toHaveLength(1);
  });
});

describe('affitti e noleggi', () => {
  it('affitto con fine contratto: canoni nel piano, promemoria disdetta e cauzione', () => {
    const { db, a } = setup();
    const id = rent.saveRental(db, {
      title: 'Casa Esempio', amount_cents: 60000, recurrence: 'mensile', account_id: a, due_date: '2027-01-05', end_date: '2027-06-30',
      details: { ...rent.emptyDetails('casa'), tacit_renewal: false, notice_months: 3, deposit_cents: 120000, extra_cents: 5000 },
    });
    const r = rent.getRental(db, id)!;
    expect(r.kind).toBe('affitto');
    expect(rent.rentPerPayment(r)).toBe(65000);
    expect(rent.noticeDate(r)).toBe('2027-03-30');
    expect(rent.remainingCost(r, TODAY)).toEqual({ payments: 6, cents: 6 * 65000 });
    const y = available(db, '1Y', TODAY);
    expect(y.items.filter((i) => i.source === 'canone')).toHaveLength(6);
    expect(y.committed_cents).toBe(6 * 65000); // cauzione (entrata) e disdetta (promemoria) fuori dal rosso
    const titles = plan.listReminders(db).map((x) => x.title);
    expect(titles).toContain('Disdetta Casa Esempio: ultimo giorno per mandarla');
    expect(titles).toContain('Restituzione cauzione Casa Esempio');
    // modifica: i promemoria collegati si rifanno, non si duplicano
    rent.saveRental(db, { title: 'Casa Esempio', amount_cents: 60000, recurrence: 'mensile', account_id: a, due_date: '2027-01-05', end_date: '2027-06-30', details: { ...rent.emptyDetails('casa'), tacit_renewal: false, notice_months: 3, deposit_cents: 120000 } }, id);
    expect(plan.listReminders(db)).toHaveLength(3);
    rent.deleteRental(db, id);
    expect(plan.listReminders(db)).toHaveLength(0);
  });

  it('noleggio auto con rinnovo tacito e riscatto previsto', () => {
    const { db, a } = setup();
    const id = rent.saveRental(db, {
      title: 'Auto Esempio', amount_cents: 40000, recurrence: 'mensile', account_id: a, due_date: '2026-12-20', end_date: '2027-02-20',
      details: { ...rent.emptyDetails('auto'), tacit_renewal: false, km_year: 15000, extra_km_cents: 10, buyout_cents: 800000, buyout_planned: true },
    });
    const y = available(db, '6M', TODAY);
    expect(y.items.filter((i) => i.source === 'canone').map((i) => i.date)).toEqual(['2026-12-20', '2027-01-20', '2027-02-20']);
    expect(y.items.some((i) => i.title === 'Riscatto Auto Esempio' && i.cents === 800000)).toBe(true);
    // chiuso in anticipo
    rent.closeRental(db, id, '2027-01-20', null);
    const z = available(db, '6M', TODAY);
    expect(z.items.filter((i) => i.source === 'canone')).toHaveLength(2);
    expect(z.items.some((i) => i.title.startsWith('Riscatto'))).toBe(false);
    // con rinnovo tacito il canone continua oltre la fine
    const id2 = rent.saveRental(db, { title: 'Box Esempio', amount_cents: 8000, recurrence: 'mensile', account_id: a, due_date: '2026-12-15', end_date: '2027-01-31', details: { ...rent.emptyDetails('casa'), tacit_renewal: true, notice_months: 1 } });
    expect(available(db, '6M', TODAY).items.filter((i) => i.title === 'Box Esempio')).toHaveLength(6);
    expect(rent.noticeDate(rent.getRental(db, id2)!)).toBe('2026-12-31');
  });
});
