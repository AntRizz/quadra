// 1.4.2: movimenti importati con data precedente al saldo scritto nel conto (configurazione guidata
// o scheda del conto): entrano nello storico ma non cambiano il saldo di oggi. Solo dati inventati.
import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import { applySetup } from '../src/domain/onboarding';
import { netWorthHistory } from '../src/domain/history';
import { todayIso, addDays } from '../src/domain/dates';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

const row = (date: string, amount_cents: number, description: string, i: number) => ({ date, amount_cents, description, currency: 'EUR', import_hash: `h${i}`, sourceRow: i });
const today = todayIso();
const ago = (n: number) => addDays(today, -n);

function configured(balance = 100000) {
  const db = Db.create(SQL);
  repo.upgradeData(db);
  applySetup(db, { accounts: [{ name: 'Conto Esempio', kind: 'conto', color: null, balance_cents: balance }], income: null, budgets: {}, goals: [] }, today);
  const a = repo.listAccounts(db)[0].id;
  return { db, a };
}
const balance = (db: Db, a: number) => repo.listAccounts(db, true).find((x) => x.id === a)!.balance_cents;

describe('saldo inserito nella configurazione e movimenti più vecchi', () => {
  it('i movimenti precedenti non cambiano il saldo di oggi e finiscono nello storico', () => {
    const { db, a } = configured(100000);
    const s = repo.importRows(db, a, [row(ago(40), -5000, 'SPESA ESEMPIO', 1), row(ago(10), 20000, 'ENTRATA ESEMPIO', 2)], 'vecchio.csv');
    expect(s.inserted).toBe(2);
    expect(balance(db, a)).toBe(100000);
    expect(s.older).toEqual({ count: 2, date: today });
    // storico ricostruito: 10 giorni fa il conto aveva 100000 - 20000
    expect(repo.balanceAt(db, a, ago(11))).toBe(80000);
    expect(netWorthHistory(db, 3, today).at(-1)!.liquidity_cents).toBe(100000);
  });

  it('i movimenti successivi continuano a contare', () => {
    const { db, a } = configured(100000);
    repo.importRows(db, a, [row(ago(5), -5000, 'VECCHIO', 1)], 'a.csv');
    repo.addTransaction(db, { account_id: a, date: addDays(today, 1), amount_cents: -1500, description: 'Bar', category_id: null });
    expect(balance(db, a)).toBe(100000 - 1500);
    // un file con movimenti vecchi e nuovi: contano solo i nuovi
    const s = repo.importRows(db, a, [row(ago(3), -700, 'VECCHIO 2', 2), row(addDays(today, 2), -300, 'NUOVO', 3)], 'b.csv');
    expect(balance(db, a)).toBe(100000 - 1500 - 300);
    expect(s.older).toEqual({ count: 1, date: today });
  });

  it('una spesa scritta a mano il giorno della configurazione resta nel saldo', () => {
    const { db, a } = configured(100000);
    repo.addTransaction(db, { account_id: a, date: today, amount_cents: -2000, description: 'Spesa di oggi', category_id: null });
    expect(balance(db, a)).toBe(98000);
    repo.importRows(db, a, [row(ago(20), -9999, 'VECCHIO', 1)], 'v.csv');
    expect(balance(db, a)).toBe(98000);
  });

  it('annullare l\'import rimette tutto come prima', () => {
    const { db, a } = configured(100000);
    const s = repo.importRows(db, a, [row(ago(30), -5000, 'VECCHIO', 1)], 'v.csv');
    repo.undoImport(db, s.batchId);
    expect(balance(db, a)).toBe(100000);
    expect(repo.listTransactions(db, {}).length).toBe(0);
  });

  it('file vecchio con saldo: vale il saldo scritto più recente', () => {
    const { db, a } = configured(100000);
    const s = repo.importRows(db, a, [row(ago(30), -5000, 'VECCHIO', 1)], 'v.csv', { date: ago(30), balance_cents: 60000 });
    expect(balance(db, a)).toBe(100000);
    expect(s.older).toEqual({ count: 1, date: today });
  });

  it('file più recente con saldo: vale il saldo del file', () => {
    const { db, a } = configured(100000);
    const s = repo.importRows(db, a, [row(ago(2), -5000, 'VECCHIO', 1), row(addDays(today, 3), -1000, 'NUOVO', 2)], 'n.csv', { date: addDays(today, 3), balance_cents: 93000 });
    expect(balance(db, a)).toBe(93000);
    expect(s.older).toBeNull();
  });

  it('conto con data di saldo passata (scheda del conto): vale a inizio giornata', () => {
    const db = Db.create(SQL);
    repo.upgradeData(db);
    const a = repo.createAccount(db, { name: 'Conto', kind: 'conto', opening_balance_cents: 50000, opening_date: ago(30) });
    repo.importRows(db, a, [row(ago(31), -4000, 'PRIMA', 1), row(ago(30), -1000, 'STESSO GIORNO', 2), row(ago(20), 2000, 'DOPO', 3)], 'f.csv');
    expect(balance(db, a)).toBe(50000 - 1000 + 2000);
  });

  it('senza data del saldo il comportamento non cambia', () => {
    const db = Db.create(SQL);
    repo.upgradeData(db);
    const a = repo.createAccount(db, { name: 'Conto', kind: 'conto', opening_balance_cents: 50000 });
    const s = repo.importRows(db, a, [row(ago(31), -4000, 'X', 1)], 'f.csv');
    expect(balance(db, a)).toBe(46000);
    expect(s.older).toBeNull();
  });

  it('conto già toccato da un import vecchio: il tasto lo sistema e si può annullare', () => {
    const { db, a } = configured(100000);
    // come nella 1.4.1: movimenti vecchi sommati senza punto fermo
    db.run('INSERT INTO transactions (account_id, date, amount_cents, description) VALUES (?, ?, ?, ?)', [a, ago(15), -7000, 'VECCHIO']);
    expect(balance(db, a)).toBe(93000);
    expect(repo.openingAnchor(db, a)).toMatchObject({ older: 1, balance_cents: 100000 });
    const r = repo.fixOpeningAnchor(db, a);
    expect(r?.adjusted_cents).toBe(7000);
    expect(balance(db, a)).toBe(100000);
    expect(repo.openingAnchor(db, a)).toBeNull();
    const b = repo.listImportBatches(db).find((x) => x.file_name === repo.OPENING_ANCHOR_FILE)!;
    repo.undoImport(db, b.id);
    expect(balance(db, a)).toBe(93000);
  });

  it('riscrivere il saldo iniziale a mano toglie il vecchio punto fermo', () => {
    const { db, a } = configured(100000);
    repo.importRows(db, a, [row(ago(15), -7000, 'VECCHIO', 1)], 'v.csv');
    const acc = repo.getAccount(db, a)!;
    repo.updateAccount(db, a, { name: acc.name, kind: acc.kind, opening_balance_cents: 120000, opening_date: today });
    // nuovo saldo scritto: al prossimo import torna punto fermo
    repo.importRows(db, a, [row(ago(16), -100, 'ANCORA PIÙ VECCHIO', 2)], 'w.csv');
    expect(balance(db, a)).toBe(120000);
  });
});
