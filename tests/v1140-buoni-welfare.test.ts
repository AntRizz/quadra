// 1.14: conti a buoni. Buoni pasto contati in buoni interi con valore modificabile nel tempo,
// welfare in € speso a voucher di taglio variabile. Solo dati inventati.
import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as v from '../src/domain/vouchers';
import { netWorth } from '../src/domain/planRepo';
import { tagIdsOf, listTags } from '../src/domain/extras';
import { applySetup } from '../src/domain/onboarding';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

const D = '2026-03-10';
const balance = (db: Db, id: number) => repo.listAccounts(db, true).find((a) => a.id === id)!.balance_cents;
const catOf = (db: Db, txId: number) =>
  db.get<{ p: string; c: string }>('SELECT p.name AS p, c.name AS c FROM transactions t JOIN categories c ON c.id = t.category_id JOIN categories p ON p.id = c.parent_id WHERE t.id = ?', [txId])!;
const tagNames = (db: Db, txId: number) => listTags(db).filter((t) => tagIdsOf(db, txId).includes(t.id)).map((t) => t.name);

function pasto(count = 0, unit = 700) {
  const db = Db.create(SQL);
  const id = repo.createAccount(db, { name: 'Buoni pasto', kind: 'buoni', opening_balance_cents: count * unit, opening_date: '2026-03-01' });
  v.setOpeningVouchers(db, id, 'pasto', unit, count);
  return { db, id };
}

describe('buoni pasto', () => {
  it('carico per quantità: N buoni al valore attuale, categoria ed etichetta automatiche', () => {
    const { db, id } = pasto(3);
    const tx = v.addVoucherMove(db, { account_id: id, date: D, count: 12, direction: 'carico' });
    const st = v.voucherStock(db, id)!;
    expect(st.count).toBe(15);
    expect(st.balance_cents).toBe(15 * 700);
    expect(st.loose_cents).toBe(0);
    expect(balance(db, id)).toBe(10500);
    expect(catOf(db, tx)).toEqual({ p: 'Entrate da lavoro', c: 'Buoni pasto' });
    expect(tagNames(db, tx)).toEqual(['Buoni pasto']);
  });

  it('spesa solo a buoni interi e mai più di quelli in mano', () => {
    const { db, id } = pasto(4);
    const tx = v.addVoucherMove(db, { account_id: id, date: D, count: 2, direction: 'spesa' });
    expect(v.voucherStock(db, id)!.count).toBe(2);
    expect(catOf(db, tx)).toEqual({ p: 'Spese con buoni', c: 'Buoni pasto' });
    expect(() => v.addVoucherMove(db, { account_id: id, date: D, count: 3, direction: 'spesa' })).toThrow(/solo 2 buoni/);
    expect(() => v.addVoucherMove(db, { account_id: id, date: D, lines: [{ v: 700, n: 1.5 }], direction: 'spesa' })).toThrow(/interi/);
    expect(balance(db, id)).toBe(1400);
  });

  it('il valore cambia nel tempo: i buoni già presi tengono il loro', () => {
    const { db, id } = pasto(5, 700);
    v.setUnitValue(db, id, 900);
    v.addVoucherMove(db, { account_id: id, date: D, count: 10, direction: 'carico' });
    let st = v.voucherStock(db, id)!;
    expect(st.lines).toEqual([{ v: 700, n: 5 }, { v: 900, n: 10 }]);
    expect(st.count).toBe(15);
    expect(st.balance_cents).toBe(5 * 700 + 10 * 900);
    // si spendono prima i vecchi
    const pick = v.pickToSpend(st, 6);
    expect(pick).toEqual([{ v: 700, n: 5 }, { v: 900, n: 1 }]);
    v.addVoucherMove(db, { account_id: id, date: D, lines: pick, direction: 'spesa' });
    st = v.voucherStock(db, id)!;
    expect(st.lines).toEqual([{ v: 900, n: 9 }]);
    expect(v.pickToSpend(st, 10)).toEqual([]);
  });

  it('contano nel patrimonio e non nella liquidità', () => {
    const { db, id } = pasto(10, 600);
    repo.createAccount(db, { name: 'Conto', kind: 'conto', opening_balance_cents: 50000 });
    v.addVoucherMove(db, { account_id: id, date: D, count: 1, direction: 'spesa' });
    const nw = netWorth(db, D);
    expect(nw.vouchers_cents).toBe(5400);
    expect(nw.liquidity_cents).toBe(50000);
  });
});

describe('conto già esistente che passa a buoni', () => {
  it('saldo divisibile: propone i buoni e non corregge niente', () => {
    const db = Db.create(SQL);
    const id = repo.createAccount(db, { name: 'Buoni', kind: 'buoni', opening_balance_cents: 3000, opening_date: '2026-01-01' });
    repo.addTransaction(db, { account_id: id, date: '2026-02-01', amount_cents: 1500, description: 'ricarica', category_id: null });
    expect(v.suggestCount(4500, 500)).toEqual({ count: 9, rest_cents: 0 });
    expect(v.setupVoucherAccount(db, id, { mode: 'pasto', unit_cents: 500, count: 9 }, D)).toBe(0);
    const st = v.voucherStock(db, id)!;
    expect(st).toMatchObject({ count: 9, balance_cents: 4500, loose_cents: 0 });
    // i movimenti vecchi restano com'erano
    expect(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM transactions WHERE account_id = ?', [id])!.n).toBe(1);
  });

  it('saldo che non torna: si allinea al numero di buoni scritto, senza movimenti nei report', () => {
    const db = Db.create(SQL);
    const id = repo.createAccount(db, { name: 'Ticket', kind: 'prepagata', opening_balance_cents: 3350, opening_date: '2026-01-01' });
    expect(v.suggestCount(3350, 500)).toEqual({ count: 6, rest_cents: 350 });
    const adj = v.setupVoucherAccount(db, id, { mode: 'pasto', unit_cents: 500, count: 7 }, D);
    expect(adj).toBe(150);
    expect(balance(db, id)).toBe(3500);
    expect(repo.getAccount(db, id)!.kind).toBe('buoni');
    expect(v.voucherStock(db, id)).toMatchObject({ count: 7, loose_cents: 0 });
    expect(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM transactions WHERE account_id = ?', [id])!.n).toBe(0);
  });

  it('conta i buoni già caricati a buoni e rifare l’impostazione non li raddoppia', () => {
    const { db, id } = pasto(2, 500);
    v.addVoucherMove(db, { account_id: id, date: D, count: 4, direction: 'carico' });
    v.setupVoucherAccount(db, id, { mode: 'pasto', unit_cents: 500, count: 6 }, D);
    expect(v.voucherStock(db, id)).toMatchObject({ count: 6, balance_cents: 3000, loose_cents: 0 });
  });

  it('movimento in € cambiato a mano: la differenza si vede come avanzo', () => {
    const { db, id } = pasto(2, 500);
    repo.addTransaction(db, { account_id: id, date: D, amount_cents: -120, description: 'resto', category_id: null });
    expect(v.voucherStock(db, id)).toMatchObject({ count: 2, loose_cents: -120 });
  });
});

describe('welfare', () => {
  function welfare() {
    const db = Db.create(SQL);
    const id = repo.createAccount(db, { name: 'Welfare', kind: 'buoni', opening_balance_cents: 0, opening_date: '2026-01-01' });
    v.setupVoucherAccount(db, id, { mode: 'welfare' }, D);
    return { db, id };
  }

  it('entrata in €, spesa a voucher di taglio variabile con nota', () => {
    const { db, id } = welfare();
    const inId = v.addVoucherMove(db, { account_id: id, date: D, amount_cents: 30000, direction: 'carico' });
    expect(catOf(db, inId)).toEqual({ p: 'Entrate da lavoro', c: 'Welfare aziendale' });
    const out = v.addVoucherMove(db, { account_id: id, date: D, lines: [{ v: 2500, n: 1 }, { v: 5000, n: 3 }], direction: 'spesa', notes: 'Buono carburante' });
    expect(catOf(db, out)).toEqual({ p: 'Spese con buoni', c: 'Welfare' });
    expect(tagNames(db, out)).toEqual(['Welfare']);
    const t = db.get<{ amount_cents: number; description: string; notes: string }>('SELECT amount_cents, description, notes FROM transactions WHERE id = ?', [out])!;
    expect(t).toEqual({ amount_cents: -17500, description: 'Voucher welfare: Buono carburante', notes: 'Buono carburante' });
    const st = v.voucherStock(db, id)!;
    expect(st.balance_cents).toBe(12500);
    expect(st.used_values).toEqual([2500, 5000]);
    expect(v.describeLines(v.parseLines(db.get<{ vouchers: string }>('SELECT vouchers FROM transactions WHERE id = ?', [out])!.vouchers))).toBe('1 da 25 € + 3 da 50 €');
  });

  it('non si spende più del credito', () => {
    const { db, id } = welfare();
    v.addVoucherMove(db, { account_id: id, date: D, amount_cents: 4000, direction: 'carico' });
    expect(() => v.addVoucherMove(db, { account_id: id, date: D, lines: [{ v: 5000, n: 1 }], direction: 'spesa' })).toThrow(/non basta/);
  });
});

describe('configurazione guidata', () => {
  it('buoni pasto scritti come valore e quantità', () => {
    const db = Db.create(SQL);
    applySetup(db, { accounts: [{ name: 'Buoni pasto', kind: 'buoni', color: null, balance_cents: 0, voucher: { mode: 'pasto', unit_cents: 750, count: 8 } }], income: null, budgets: {}, goals: [] }, D);
    const a = repo.listAccounts(db)[0];
    expect(a.balance_cents).toBe(6000);
    expect(v.voucherStock(db, a.id)).toMatchObject({ count: 8, unit_cents: 750 });
  });
});

describe('aggiornamento di un archivio già esistente', () => {
  it('aggiunge le categorie Spese con buoni una volta sola', () => {
    const db = Db.create(SQL);
    repo.upgradeData(db);
    db.run("DELETE FROM categories WHERE name = 'Spese con buoni'");
    db.setMeta('data_version', '5');
    repo.upgradeData(db);
    repo.upgradeData(db);
    const n = db.get<{ n: number }>("SELECT COUNT(*) AS n FROM categories c JOIN categories p ON p.id = c.parent_id WHERE p.name = 'Spese con buoni'")!.n;
    expect(n).toBe(2);
  });
});

describe('buoni pasto con le altre funzioni (collaudo 16/12)', () => {
  it('niente giroconto in € da o verso un conto di buoni pasto', () => {
    const { db, id } = pasto(10);
    const bank = repo.createAccount(db, { name: 'Banca', kind: 'conto', opening_balance_cents: 50000, opening_date: '2026-03-01' });
    expect(() => repo.addTransfer(db, { from: bank, to: id, amount_cents: 1234, date: D })).toThrow(repo.TransferError);
    expect(() => repo.addTransfer(db, { from: id, to: bank, amount_cents: 1400, date: D })).toThrow(repo.TransferError);
    expect(v.voucherStock(db, id)!.loose_cents).toBe(0);
  });

  it('modificare un movimento a buoni non cambia importo né verso', () => {
    const { db, id } = pasto(10);
    const tx = v.addVoucherMove(db, { account_id: id, date: D, count: 2, direction: 'spesa' });
    const t = db.get<{ date: string; amount_cents: number; description: string; category_id: number }>('SELECT * FROM transactions WHERE id = ?', [tx])!;
    repo.updateTransaction(db, tx, { date: t.date, amount_cents: -t.amount_cents, description: 'Pranzo', category_id: t.category_id, notes: null });
    const st = v.voucherStock(db, id)!;
    expect(st.count).toBe(8);
    expect(st.loose_cents).toBe(0);
    expect(balance(db, id)).toBe(8 * 700);
  });

  it('un movimento a buoni non si sposta su un altro conto', () => {
    const { db, id } = pasto(10);
    const bank = repo.createAccount(db, { name: 'Banca', kind: 'conto', opening_balance_cents: 0, opening_date: '2026-03-01' });
    const tx = v.addVoucherMove(db, { account_id: id, date: D, count: 1, direction: 'spesa' });
    expect(() => repo.moveTransaction(db, tx, bank)).toThrow(repo.MoveError);
  });

  it("all'import un movimento a buoni non diventa la metà di un giroconto", () => {
    const { db, id } = pasto(0);
    const bank = repo.createAccount(db, { name: 'Banca', kind: 'conto', opening_balance_cents: 50000, opening_date: '2026-03-01' });
    v.addVoucherMove(db, { account_id: id, date: D, count: 8, direction: 'carico' });
    const out = repo.addTransaction(db, { account_id: bank, date: D, amount_cents: -5600, description: 'Ristorante', category_id: null });
    expect(repo.detectTransfers(db, [out])).toBe(0);
  });
});
