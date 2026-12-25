// 1.6.0: import più comodo. Unisci tutti i doppioni sicuri, movimento spostato riconosciuto al reimport,
// riepilogo esatto prima di confermare. Solo dati inventati.
import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import { autoMerge } from '../src/domain/autoMerge';
import type { ParsedRow } from '../src/import/mapping';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

const bal = (db: Db, id: number) => repo.listAccounts(db, true).find((a) => a.id === id)!.balance_cents;
const count = (db: Db, acc: number) => db.get<{ n: number }>('SELECT COUNT(*) AS n FROM transactions WHERE account_id = ?', [acc])!.n;
const row = (date: string, amount: number, desc: string, n = 1): ParsedRow => ({
  date, amount_cents: amount, description: desc, currency: null, import_hash: `${date}|${amount}|${desc.toLowerCase()}|${n}`, sourceRow: 1,
});

function setup() {
  const db = Db.create(SQL);
  const a = repo.createAccount(db, { name: 'Conto prova', kind: 'conto', opening_balance_cents: 100000 });
  const b = repo.createAccount(db, { name: 'Carta prova', kind: 'conto', opening_balance_cents: 0 });
  return { db, a, b };
}

describe('unisci tutti i doppioni sicuri', () => {
  it('spese scritte a mano e poi trovate nel file: si uniscono tutte con un tocco', () => {
    const { db, a } = setup();
    repo.addTransaction(db, { account_id: a, date: '2026-11-03', amount_cents: -4250, description: 'Spesa', category_id: null });
    repo.addTransaction(db, { account_id: a, date: '2026-11-10', amount_cents: -1800, description: 'Benzina', category_id: null });
    const s = repo.importRows(db, a, [row('2026-11-04', -4250, 'POS SUPERMERCATO ESEMPIO'), row('2026-11-12', -1800, 'POS DISTRIBUTORE ESEMPIO'), row('2026-11-15', -999, 'Abbonamento esempio')], 'f.csv');
    expect(repo.safeDuplicates(db, s.batchId)).toHaveLength(2);
    expect(repo.mergeSafeDuplicates(db, s.batchId)).toBe(2);
    expect(count(db, a)).toBe(3);
    expect(bal(db, a)).toBe(100000 - 4250 - 1800 - 999);
    expect(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM transactions WHERE review = 'doppione'")!.n).toBe(0);
    // il file si può reimportare: niente di nuovo
    const again = repo.importRows(db, a, [row('2026-11-04', -4250, 'POS SUPERMERCATO ESEMPIO'), row('2026-11-12', -1800, 'POS DISTRIBUTORE ESEMPIO'), row('2026-11-15', -999, 'Abbonamento esempio')], 'f.csv');
    expect(again.inserted).toBe(0);
  });

  it('casi dubbi restano da guardare: due spese uguali a mano per una sola riga, o date diverse tra due file', () => {
    const { db, a } = setup();
    repo.addTransaction(db, { account_id: a, date: '2026-11-03', amount_cents: -150, description: 'Caffè', category_id: null });
    repo.addTransaction(db, { account_id: a, date: '2026-11-04', amount_cents: -150, description: 'Caffè', category_id: null });
    const s1 = repo.importRows(db, a, [row('2026-11-04', -150, 'BAR ESEMPIO')], 'f1.csv');
    expect(repo.safeDuplicates(db, s1.batchId)).toHaveLength(0);
    // due file con lo stesso movimento ma date diverse (es. data contabile e data valuta)
    repo.importRows(db, a, [row('2026-11-20', -5000, 'BONIFICO ESEMPIO')], 'f2.csv');
    const s3 = repo.importRows(db, a, [row('2026-11-21', -5000, 'Bonifico esempio SEPA')], 'f3.csv');
    expect(db.get<{ r: string }>('SELECT review AS r FROM transactions WHERE import_batch_id = ?', [s3.batchId])!.r).toBe('doppione');
    expect(repo.safeDuplicates(db, s3.batchId)).toHaveLength(0);
    expect(repo.mergeSafeDuplicates(db)).toBe(0);
  });

  it('stesso movimento in due file, stesso giorno: sicuro', () => {
    const { db, a } = setup();
    repo.importRows(db, a, [row('2026-11-20', -5000, 'BONIFICO ESEMPIO')], 'f2.csv');
    repo.importRows(db, a, [row('2026-11-20', -5000, 'Bonifico SEPA a Esempio')], 'f3.csv');
    expect(repo.mergeSafeDuplicates(db)).toBe(1);
    expect(count(db, a)).toBe(1);
    expect(bal(db, a)).toBe(95000);
  });

  it('con il saldo del file il conto resta sul saldo della banca dopo aver unito tutto', () => {
    const { db, a } = setup();
    repo.addTransaction(db, { account_id: a, date: '2026-11-03', amount_cents: -4250, description: 'Spesa', category_id: null });
    repo.addTransaction(db, { account_id: a, date: '2026-11-10', amount_cents: -1800, description: 'Benzina', category_id: null });
    repo.importRows(db, a, [row('2026-11-04', -4250, 'POS A'), row('2026-11-12', -1800, 'POS B')], 'f.csv', { date: '2026-11-30', balance_cents: 70000 });
    repo.mergeSafeDuplicates(db);
    expect(repo.balanceAt(db, a, '2026-11-30')).toBe(70000);
    expect(count(db, a)).toBe(2);
  });
});

describe('movimento spostato su un altro conto', () => {
  it('reimportando il file del conto di origine non ricompare lì', () => {
    const { db, a, b } = setup();
    const rows = [row('2026-11-04', -4250, 'POS SUPERMERCATO'), row('2026-11-05', -3000, 'POS PIZZERIA')];
    repo.importRows(db, a, rows, 'f.csv');
    const pizza = db.get<{ id: number }>("SELECT id FROM transactions WHERE description = 'POS PIZZERIA'")!.id;
    repo.moveTransaction(db, pizza, b);
    const again = repo.importRows(db, a, rows, 'f.csv');
    expect(again.inserted).toBe(0);
    expect(again.moved).toBe(1);
    expect(count(db, a)).toBe(1);
    expect(count(db, b)).toBe(1);
    // anche passando per un terzo conto vale il conto del file
    const c = repo.createAccount(db, { name: 'Terzo prova', kind: 'conto', opening_balance_cents: 0 });
    repo.moveTransaction(db, pizza, c);
    expect(repo.importRows(db, a, rows, 'f.csv').inserted).toBe(0);
    // rimesso sul conto del file: il segno si toglie e un reimport non crea doppioni (stessa impronta)
    repo.moveTransaction(db, pizza, a);
    expect(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM moved_imports')!.n).toBe(0);
    expect(repo.importRows(db, a, rows, 'f.csv').inserted).toBe(0);
    expect(count(db, a)).toBe(2);
  });

  it('se il movimento spostato viene eliminato, reimportando torna sul conto del file', () => {
    const { db, a, b } = setup();
    const rows = [row('2026-11-05', -3000, 'POS PIZZERIA')];
    repo.importRows(db, a, rows, 'f.csv');
    const id = db.get<{ id: number }>('SELECT id FROM transactions')!.id;
    repo.moveTransaction(db, id, b);
    repo.deleteTransaction(db, id);
    expect(repo.importRows(db, a, rows, 'f.csv').inserted).toBe(1);
  });

  it('un movimento scritto a mano spostato non lascia segni', () => {
    const { db, a, b } = setup();
    const id = repo.addTransaction(db, { account_id: a, date: '2026-11-05', amount_cents: -3000, description: 'Pizza', category_id: null });
    repo.moveTransaction(db, id, b);
    expect(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM moved_imports')!.n).toBe(0);
  });
});

describe('riepilogo prima di confermare', () => {
  it('numeri uguali a quelli dell’import vero e nessun dato toccato', () => {
    const { db, a, b } = setup();
    repo.addTransaction(db, { account_id: a, date: '2026-11-03', amount_cents: -4250, description: 'Spesa', category_id: null });
    const first = [row('2026-11-01', 200000, 'STIPENDIO ESEMPIO'), row('2026-11-05', -3000, 'POS PIZZERIA')];
    repo.importRows(db, a, first, 'f0.csv');
    const pizza = db.get<{ id: number }>("SELECT id FROM transactions WHERE description = 'POS PIZZERIA'")!.id;
    repo.moveTransaction(db, pizza, b);
    const rows = [...first, row('2026-11-04', -4250, 'POS SUPERMERCATO'), row('2026-11-20', -1000, 'Altro esempio')];
    const snapshot = db.export();
    const balBefore = bal(db, a);
    const p = repo.previewImport(db, a, rows, null);
    expect(Buffer.from(db.export()).equals(Buffer.from(snapshot))).toBe(true);
    expect(p).toMatchObject({ total: 4, inserted: 1, already: 1, moved: 1, merged: 1, duplicates: 0, safeDuplicates: 0, older: 0, balanceBefore: balBefore, balanceAfter: balBefore - 1000 });
    const s = repo.importRows(db, a, rows, 'f1.csv');
    const m = autoMerge(db, s.batchId);
    expect(s.inserted - m.bankRows).toBe(p.inserted);
    expect(bal(db, a)).toBe(p.balanceAfter);
  });

  it('con saldo fissato: righe solo storico e saldo che segue il file', () => {
    const { db, a } = setup();
    repo.setBalanceOn(db, a, '2026-11-15', 80000);
    const rows = [row('2026-11-10', -2000, 'Vecchio esempio'), row('2026-11-20', -500, 'Nuovo esempio')];
    const p = repo.previewImport(db, a, rows, null);
    expect(p.older).toBe(1);
    expect(p.balanceBefore).toBe(80000);
    expect(p.balanceAfter).toBe(79500);
    const p2 = repo.previewImport(db, a, rows, { date: '2026-11-30', balance_cents: 90000 });
    expect(p2.balanceAfter).toBe(90000);
    expect(p2.fileBalance).toEqual({ date: '2026-11-30', cents: 90000 });
  });

  it('anteprima dentro una transazione aperta non chiude né annulla quella', () => {
    const { db, a } = setup();
    db.transaction(() => {
      repo.addTransaction(db, { account_id: a, date: '2026-11-03', amount_cents: -100, description: 'Dentro', category_id: null });
      repo.previewImport(db, a, [row('2026-11-04', -50, 'X')], null);
    });
    expect(count(db, a)).toBe(1);
  });
});

describe('doppioni a catena', () => {
  it('riga doppione di una riga che è a sua volta doppione: non si unisce da sola, niente errori', () => {
    const { db, a } = setup();
    repo.addTransaction(db, { account_id: a, date: '2026-11-03', amount_cents: -700, description: 'Pranzo', category_id: null });
    repo.importRows(db, a, [row('2026-11-04', -700, 'POS RISTORANTE')], 'f1.csv');
    repo.importRows(db, a, [row('2026-11-04', -700, 'Pagamento ristorante')], 'f2.csv');
    expect(() => repo.mergeSafeDuplicates(db)).not.toThrow();
    expect(count(db, a)).toBeGreaterThanOrEqual(1);
    // il saldo resta coerente con quello che è rimasto
    const sum = db.get<{ s: number }>('SELECT SUM(amount_cents) AS s FROM transactions WHERE account_id = ?', [a])!.s;
    expect(bal(db, a)).toBe(100000 + sum);
  });
});
