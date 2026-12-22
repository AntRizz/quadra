// Buoni pasto scalati da soli durante l'import Satispay. Solo dati inventati.
import { beforeAll, describe, expect, it } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as v from '../src/domain/vouchers';
import { composeLines, importVoucherRows, previewVoucherRows, suggestVoucherAccount } from '../src/domain/voucherImport';
import { applyMapping, detectMapping, type Grid } from '../src/import/mapping';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

const HEAD = ['Date', 'Name', 'Description', 'Amount', 'Type', 'Status', 'Balance', 'Meal Vouchers', 'Balance after transaction', 'ID'];
type Move = [date: string, name: string, balance: number | null, meal: number | null, type?: string, status?: string];
const read = (...moves: Move[]) => {
  const g: Grid = [HEAD, ...moves.map(([d, n, b, m, type, st], i) => [d, n, null, (b ?? 0) + (m ?? 0), type ?? 'to a Store', st ?? 'Approved', b, m, null, `id${i}`])];
  return applyMapping(g, detectMapping(g)!);
};

/** Satispay + conto con `count` buoni contati a fine 28/02. */
function setup(count = 10, unit = 800) {
  const db = Db.create(SQL);
  const sat = repo.createAccount(db, { name: 'Satispay', kind: 'pagamenti' });
  const meal = repo.createAccount(db, { name: 'Buoni pasto', kind: 'buoni', opening_balance_cents: count * unit, opening_date: '2026-03-01' });
  v.setOpeningVouchers(db, meal, 'pasto', unit, count);
  const run = (p: ReturnType<typeof read>) => {
    const s = repo.importRows(db, sat, p.rows, 's.xlsx', null);
    return { batch: s.batchId, s: importVoucherRows(db, meal, p.vouchers, s.batchId) };
  };
  return { db, sat, meal, run, stock: () => v.voucherStock(db, meal)! };
}

describe('lettura del file', () => {
  it('separa euro e buoni, ignora le operazioni annullate', () => {
    const p = read(['02/03/2026', 'Pizzeria', null, -16], ['03/03/2026', 'Market', -4.5, -24], ['04/03/2026', 'Bar', -2, null], ['05/03/2026', 'Market', null, -8, undefined, 'Canceled']);
    expect(p.rows.map((r) => r.amount_cents)).toEqual([-450, -200]);
    expect(p.vouchers.map((r) => r.cents)).toEqual([-1600, -2400]);
  });

  it('saldo scritto 0 invece che vuoto: niente movimento da 0 €', () => {
    const p = read(['02/03/2026', 'Pizzeria', 0, -16]);
    expect(p.rows).toEqual([]);
    expect(p.vouchers).toHaveLength(1);
  });
});

describe('scalare i buoni', () => {
  it('pagamento solo a buoni e misto: buoni interi con nome del negozio, euro sul conto Satispay', () => {
    const { db, sat, meal, run, stock } = setup();
    const { s } = run(read(['02/03/2026', 'Pizzeria', null, -16], ['03/03/2026', 'Market', -4.5, -24]));
    expect(s).toMatchObject({ spent: { rows: 2, count: 5 }, before: 10, after: 5, failed: [] });
    expect(stock()).toMatchObject({ count: 5, balance_cents: 4000, loose_cents: 0 });
    expect(repo.balanceAt(db, sat, '2026-12-31')).toBe(-450);
    expect(db.all('SELECT t.description AS d, c.name AS c FROM transactions t JOIN categories c ON c.id = t.category_id WHERE account_id = ? ORDER BY date', [meal]))
      .toEqual([{ d: 'Pizzeria', c: 'Buoni pasto' }, { d: 'Market', c: 'Buoni pasto' }]);
  });

  it('reimportare lo stesso file non scala due volte', () => {
    const { run, stock } = setup();
    const p = read(['02/03/2026', 'Pizzeria', null, -16], ['02/03/2026', 'Pizzeria', null, -16]);
    run(p);
    expect(stock().count).toBe(6);
    expect(run(p).s).toMatchObject({ already: 2, spent: { rows: 0 } });
    expect(stock().count).toBe(6);
  });

  it('Annulla import restituisce anche i buoni', () => {
    const { db, run, stock } = setup();
    const { batch } = run(read(['03/03/2026', 'Market', -4.5, -24]));
    repo.undoImport(db, batch);
    expect(stock()).toMatchObject({ count: 10, balance_cents: 8000 });
  });

  it('già segnato a mano: si collega e non si scala di nuovo, uno a uno', () => {
    const { db, meal, run, stock } = setup();
    v.addVoucherMove(db, { account_id: meal, date: '2026-03-03', count: 2, direction: 'spesa' });
    const p = read(['02/03/2026', 'Pizzeria', null, -16], ['04/03/2026', 'Trattoria', null, -16]);
    const { s, batch } = run(p);
    expect(s).toMatchObject({ matched: 1, spent: { rows: 1, count: 2 } });
    expect(stock().count).toBe(6);
    // annullando l'import quello scritto a mano resta
    repo.undoImport(db, batch);
    expect(stock().count).toBe(8);
  });

  it('righe fino al giorno del conteggio: già comprese', () => {
    const { run, stock } = setup();
    expect(run(read(['28/02/2026', 'Pizzeria', null, -16], ['01/03/2026', 'Bar', null, -8])).s).toMatchObject({ older: { rows: 1, date: '2026-02-28' }, spent: { count: 1 } });
    expect(stock().count).toBe(9);
  });

  it('"Ricontali" fissa la data anche se il numero tornava già', () => {
    const { db, meal, run, stock } = setup();
    expect(v.setupVoucherAccount(db, meal, { mode: 'pasto', unit_cents: 800, count: 10 }, '2026-03-10')).toBe(0);
    expect(run(read(['05/03/2026', 'Pizzeria', null, -16], ['11/03/2026', 'Bar', null, -8])).s).toMatchObject({ older: { rows: 1 }, spent: { rows: 1 } });
    expect(stock().count).toBe(9);
  });

  it('conto creato senza data: i buoni valgono dal giorno di creazione', () => {
    const db = Db.create(SQL);
    const id = repo.createAccount(db, { name: 'Buoni', kind: 'buoni', opening_balance_cents: 8000 });
    v.setOpeningVouchers(db, id, 'pasto', 800, 10);
    expect(importVoucherRows(db, id, read(['02/03/2020', 'Pizzeria', null, -16]).vouchers, null)).toMatchObject({ older: { rows: 1 }, after: 10 });
  });

  it('buoni arrivati nel file: si caricano prima delle spese dello stesso giorno', () => {
    const { db, meal, run } = setup(0);
    const { s } = run(read(['02/03/2026', 'Pizzeria', null, -16], ['02/03/2026', 'Azienda', null, 80, 'Meal vouchers top-up']));
    expect(s).toMatchObject({ loaded: { count: 10 }, spent: { count: 2 }, after: 8, failed: [] });
    expect(db.get('SELECT c.kind AS k FROM transactions t JOIN categories c ON c.id = t.category_id WHERE account_id = ? AND amount_cents > 0', [meal])).toEqual({ k: 'entrata' });
  });

  it('rimborso: i buoni tornano ma non sono un’entrata', () => {
    const { db, meal, run, stock } = setup();
    run(read(['02/03/2026', 'Pizzeria', null, -16], ['03/03/2026', 'Pizzeria', null, 16, 'Refund']));
    expect(stock().count).toBe(10);
    expect(db.get('SELECT c.kind AS k FROM transactions t JOIN categories c ON c.id = t.category_id WHERE account_id = ? AND amount_cents > 0', [meal])).toEqual({ k: 'uscita' });
  });

  it('buoni che non bastano o importo non intero: li segnala, e dopo il carico basta reimportare', () => {
    const { db, meal, run, stock } = setup(1);
    const p = read(['02/03/2026', 'Pizzeria', null, -16], ['03/03/2026', 'Market', null, -5]);
    expect(run(p).s.failed.map((f) => f.reason)).toEqual(['pochi', 'valore']);
    expect(stock().count).toBe(1);
    v.addVoucherMove(db, { account_id: meal, date: '2026-03-01', count: 5, direction: 'carico' });
    expect(run(p).s).toMatchObject({ spent: { count: 2 }, after: 4 });
  });

  it('due valori in mano: prima i buoni vecchi, ma solo se il totale torna', () => {
    const { db, meal, run, stock } = setup(2, 700);
    v.setUnitValue(db, meal, 800);
    v.addVoucherMove(db, { account_id: meal, date: '2026-03-01', count: 5, direction: 'carico' });
    run(read(['02/03/2026', 'Market', null, -15], ['03/03/2026', 'Bar', null, -16]));
    expect(stock().lines).toEqual([{ v: 700, n: 1 }, { v: 800, n: 2 }]);
    expect(composeLines(100, [{ v: 700, n: 3 }])).toBeNull();
  });

  it('l’anteprima non cambia niente e non avvisa le schermate (si ridisegnerebbero all’infinito)', () => {
    const { db, meal, stock } = setup();
    let calls = 0;
    db.onChange(() => calls++);
    expect(previewVoucherRows(db, meal, read(['02/03/2026', 'Pizzeria', null, -16]).vouchers)).toMatchObject({ before: 10, after: 8 });
    expect(calls).toBe(0);
    expect(stock().count).toBe(10);
  });

  it('un negozio pagato a buoni non insegna la categoria alle spese in euro', () => {
    const { db, sat, run } = setup();
    run(read(['02/03/2026', 'Zyxwv Qrst', null, -16]));
    run(read(['05/03/2026', 'Zyxwv Qrst', -3, null]));
    expect(db.get('SELECT category_id AS c FROM transactions WHERE account_id = ?', [sat])).toEqual({ c: null });
  });
});

it('propone il conto: l’unico, o quello con lo stesso nome; se è ambiguo non sceglie', () => {
  const { db, sat, meal } = setup();
  expect(suggestVoucherAccount(db, sat)).toBe(meal);
  const other = repo.createAccount(db, { name: 'Ticket', kind: 'buoni' });
  v.setOpeningVouchers(db, other, 'pasto', 800, 3);
  expect(suggestVoucherAccount(db, sat)).toBeNull();
  const same = repo.createAccount(db, { name: 'Buoni Satispay', kind: 'buoni' });
  v.setOpeningVouchers(db, same, 'pasto', 800, 3);
  expect(suggestVoucherAccount(db, sat)).toBe(same);
});
