// 1.5.1: spostare un movimento su un altro conto (conto sbagliato) senza eliminarlo e rifarlo. Solo dati inventati.
import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as people from '../src/domain/peopleRepo';
import * as splits from '../src/domain/splits';
import { applySetup } from '../src/domain/onboarding';
import { todayIso, addDays } from '../src/domain/dates';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

const bal = (db: Db, id: number) => repo.listAccounts(db, true).find((a) => a.id === id)!.balance_cents;
const accOf = (db: Db, id: number) => db.get<{ a: number }>('SELECT account_id AS a FROM transactions WHERE id = ?', [id])!.a;
const today = todayIso();

function twoAccounts() {
  const db = Db.create(SQL);
  const a = repo.createAccount(db, { name: 'Conto A prova', kind: 'conto', opening_balance_cents: 50000 });
  const b = repo.createAccount(db, { name: 'Carta B prova', kind: 'conto', opening_balance_cents: 20000 });
  return { db, a, b };
}

describe('spostare un movimento su un altro conto', () => {
  it('spesa scritta sul conto sbagliato: i due saldi si aggiornano', () => {
    const { db, a, b } = twoAccounts();
    const tx = repo.addTransaction(db, { account_id: a, date: '2026-12-05', amount_cents: -1250, description: 'Bar esempio', category_id: null });
    expect(bal(db, a)).toBe(48750);
    const r = repo.moveTransaction(db, tx, b);
    expect(r).toEqual({ moved: 1, history: false });
    expect(accOf(db, tx)).toBe(b);
    expect(bal(db, a)).toBe(50000);
    expect(bal(db, b)).toBe(18750);
    // di nuovo sullo stesso conto: niente da fare
    expect(repo.moveTransaction(db, tx, b).moved).toBe(0);
  });

  it('scontrino diviso: si sposta tutto, anche partendo da una parte', () => {
    const { db, a, b } = twoAccounts();
    const tx = repo.addTransaction(db, { account_id: a, date: '2026-12-05', amount_cents: -6000, description: 'Supermercato esempio', category_id: null });
    const [part] = splits.splitTransaction(db, tx, [{ amount_cents: 2000, category_id: null }]);
    repo.moveTransaction(db, part, b);
    expect(accOf(db, tx)).toBe(b);
    expect(accOf(db, part)).toBe(b);
    expect(bal(db, a)).toBe(50000);
    expect(bal(db, b)).toBe(14000);
    expect(splits.splitTotal(db, tx)).toBe(-6000);
  });

  it('spesa condivisa: le quote degli altri seguono la spesa, il credito resta', () => {
    const { db, a, b } = twoAccounts();
    const tx = repo.addTransaction(db, { account_id: a, date: '2026-12-05', amount_cents: -3000, description: 'Pizzeria esempio', category_id: null });
    const [loan] = people.shareExpense(db, tx, [{ person: 'Amico prova', amount_cents: 1500 }]);
    repo.moveTransaction(db, tx, b);
    expect(bal(db, a)).toBe(50000);
    expect(bal(db, b)).toBe(17000);
    expect(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM transactions WHERE account_id = ?', [a])!.n).toBe(0);
    expect(people.sharedCredits(db, tx).map((c) => c.loan.id)).toEqual([loan]);
    expect(people.peopleTotals(db).credits_cents).toBe(1500);
  });

  it('giroconto: non sul conto dell\'altra metà, sì su un terzo conto', () => {
    const { db, a, b } = twoAccounts();
    const c = repo.createAccount(db, { name: 'Conto C prova', kind: 'conto' });
    const out = repo.addTransaction(db, { account_id: a, date: '2026-12-05', amount_cents: -10000, description: 'Giroconto esempio', category_id: null });
    const inn = repo.addTransaction(db, { account_id: b, date: '2026-12-05', amount_cents: 10000, description: 'Giroconto esempio', category_id: null });
    repo.linkTransfer(db, out, inn);
    expect(() => repo.moveTransaction(db, out, b)).toThrow(repo.MoveError);
    expect(accOf(db, out)).toBe(a);
    repo.moveTransaction(db, out, c);
    expect(bal(db, a)).toBe(50000);
    expect(bal(db, c)).toBe(-10000);
    expect(db.get<{ p: number }>('SELECT transfer_peer_id AS p FROM transactions WHERE id = ?', [out])!.p).toBe(inn);
  });

  it('valute diverse: non si sposta', () => {
    const { db, a } = twoAccounts();
    const usd = repo.createAccount(db, { name: 'Conto USD prova', kind: 'conto', currency: 'USD' });
    const tx = repo.addTransaction(db, { account_id: a, date: '2026-12-05', amount_cents: -500, description: 'Esempio', category_id: null });
    expect(() => repo.moveTransaction(db, tx, usd)).toThrow(/USD/);
    expect(bal(db, a)).toBe(49500);
  });

  it('saldo fissato: un movimento importato più vecchio resta nello storico, i saldi fissati non cambiano', () => {
    const db = Db.create(SQL);
    repo.upgradeData(db);
    applySetup(db, { accounts: [{ name: 'Banca prova', kind: 'conto', color: null, balance_cents: 100000 }, { name: 'Contanti prova', kind: 'contanti', color: null, balance_cents: 5000 }], income: null, budgets: {}, goals: [] }, today);
    const [banca, cash] = ['Banca prova', 'Contanti prova'].map((n) => repo.listAccounts(db).find((x) => x.name === n)!.id);
    repo.importRows(db, banca, [{ date: addDays(today, -10), amount_cents: -4000, description: 'PRELIEVO ESEMPIO', currency: 'EUR', import_hash: 'h1', sourceRow: 1 }], 'esempio.csv');
    expect(bal(db, banca)).toBe(100000);
    const tx = db.get<{ id: number }>("SELECT id FROM transactions WHERE description = 'PRELIEVO ESEMPIO'")!.id;
    const r = repo.moveTransaction(db, tx, cash);
    expect(r.history).toBe(true);
    expect(bal(db, banca)).toBe(100000);
    expect(bal(db, cash)).toBe(5000);
    expect(repo.balanceAt(db, cash, addDays(today, -11))).toBe(9000);
  });

  it('spesa scritta a mano il giorno della configurazione: i saldi si aggiornano', () => {
    const db = Db.create(SQL);
    repo.upgradeData(db);
    applySetup(db, { accounts: [{ name: 'Banca prova', kind: 'conto', color: null, balance_cents: 100000 }, { name: 'Carta prova', kind: 'carta', color: null, balance_cents: 30000 }], income: null, budgets: {}, goals: [] }, today);
    const [banca, carta] = ['Banca prova', 'Carta prova'].map((n) => repo.listAccounts(db).find((x) => x.name === n)!.id);
    const tx = repo.addTransaction(db, { account_id: banca, date: today, amount_cents: -2500, description: 'Spesa esempio', category_id: null });
    expect(repo.moveTransaction(db, tx, carta).history).toBe(false);
    expect(bal(db, banca)).toBe(100000);
    expect(bal(db, carta)).toBe(27500);
  });
});
