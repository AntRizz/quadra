// Import in cui comanda la banca: le voci a mano che il file non ha vanno via, il saldo torna, tutto si annulla. Solo dati inventati.
import { beforeAll, describe, expect, it } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as extras from '../src/domain/extras';
import { guessAccount, listSetAside, looksPartial, restoreSetAside, runBankImport } from '../src/domain/bankImport';
import { headerSignature, type Grid, type ParsedRow } from '../src/import/mapping';

let SQL: SqlJsStatic;
beforeAll(async () => { SQL = await initSqlJs(); });

const row = (date: string, amount: number, desc: string): ParsedRow => ({
  date, amount_cents: amount, description: desc, currency: null, import_hash: `${date}|${amount}|${desc.toLowerCase()}|1`, sourceRow: 1,
});
const START = 100000;
function setup() {
  const db = Db.create(SQL);
  const a = repo.createAccount(db, { name: 'Banca Prova', kind: 'conto', opening_balance_cents: START });
  const hand = (date: string, amount: number, description: string, acc = a) => repo.addTransaction(db, { account_id: acc, date, amount_cents: amount, description, category_id: null });
  const run = (rows: ParsedRow[], end?: { date: string; balance_cents: number }, replace = true) => runBankImport(db, a, rows, 'f.csv', end, replace);
  const bal = (id = a) => repo.listAccounts(db, true).find((x) => x.id === id)!.balance_cents;
  const names = () => db.all<{ d: string }>('SELECT description AS d FROM transactions ORDER BY date, id').map((r) => r.d);
  return { db, a, hand, run, bal, names };
}
const dump = (db: Db) => JSON.stringify([
  db.all('SELECT account_id, date, amount_cents, description, category_id, is_transfer, notes, import_hash, review FROM transactions ORDER BY date, description, amount_cents'),
  db.all('SELECT t.description, x.tag_id FROM tx_tags x JOIN transactions t ON t.id = x.tx_id ORDER BY 1, 2'),
  db.all('SELECT id, opening_balance_cents FROM accounts'),
]);
const NOV = [row('2026-11-01', -1000, 'POS BAR'), row('2026-11-10', -5000, 'POS MERCATO'), row('2026-11-30', 150000, 'STIPENDIO')];

describe('voci a mano e file della banca', () => {
  it('toglie quelle che la banca non ha, unisce quelle che ha, e il saldo è quello dei movimenti della banca', () => {
    const { hand, run, bal, names } = setup();
    hand('2026-11-10', -5000, 'Spesa');
    hand('2026-11-12', -7777, 'Inventata');
    const r = run(NOV);
    expect(r.auto.merged).toBe(1);
    expect(r.replaced!.removed.map((x) => x.description)).toEqual(['Inventata']);
    expect(names()).toEqual(['POS BAR', 'Spesa', 'STIPENDIO']);
    expect(bal()).toBe(START - 1000 - 5000 + 150000);
  });

  it('con il saldo nel file il conto segna quello', () => {
    const { hand, run, bal } = setup();
    hand('2026-11-12', -7777, 'Inventata');
    run(NOV, { date: '2026-11-30', balance_cents: 333333 });
    expect(bal()).toBe(333333);
  });

  it('annullare l’import rimette tutto com’era, etichette comprese', () => {
    const { db, hand, run } = setup();
    hand('2026-11-10', -5000, 'Spesa');
    const x = hand('2026-11-12', -7777, 'Inventata');
    extras.setTxTags(db, x, [extras.ensureTag(db, 'Regali')]);
    for (const end of [undefined, { date: '2026-11-30', balance_cents: 333333 }]) {
      const before = dump(db);
      const r = run(NOV, end);
      expect(dump(db)).not.toBe(before);
      repo.undoImport(db, r.summary.batchId);
      expect(dump(db)).toBe(before);
    }
  });

  it('l’anteprima dice gli stessi numeri e non tocca i dati', () => {
    const { db, a, hand, run, bal } = setup();
    hand('2026-11-12', -7777, 'Inventata');
    const before = dump(db);
    const p = repo.previewImport(db, a, NOV, null, true);
    expect(dump(db)).toBe(before);
    const r = run(NOV);
    expect(p.replaced).toEqual(r.replaced);
    expect(p.inserted).toBe(r.summary.inserted);
    expect(p.balanceAfter).toBe(bal());
  });

  it('non tocca gli altri conti, gli altri periodi e le voci collegate', () => {
    const { db, a, hand, run, names } = setup();
    const cash = repo.createAccount(db, { name: 'Contanti', kind: 'contanti', opening_balance_cents: 0 });
    hand('2026-11-12', -300, 'Caffè in contanti', cash);
    hand('2026-10-20', -400, 'Ottobre');
    hand('2026-12-02', -500, 'Dicembre');
    repo.addTransfer(db, { from: a, to: cash, amount_cents: 2000, date: '2026-11-15', description: 'Prelievo' });
    const r = run(NOV);
    expect(r.replaced!.removed).toEqual([]);
    expect(r.replaced!.linked).toHaveLength(1);
    expect(names().filter((n) => n === 'Prelievo')).toHaveLength(2);
    for (const n of ['Caffè in contanti', 'Ottobre', 'Dicembre']) expect(names()).toContain(n);
  });

  it('le spese degli ultimi giorni aspettano la banca; l’import dopo le trova o le toglie', () => {
    const { hand, run, names, bal } = setup();
    hand('2026-11-28', -2500, 'Cena');
    hand('2026-11-29', -9900, 'Mai addebitata');
    expect(run(NOV).replaced!.pending.map((x) => x.description)).toEqual(['Cena', 'Mai addebitata']);
    const r = run([row('2026-12-01', -2500, 'POS TRATTORIA'), row('2026-12-20', -100, 'POS EDICOLA')]);
    expect(r.auto.merged).toBe(1);
    expect(r.replaced!.removed.map((x) => x.description)).toEqual(['Mai addebitata']);
    expect(names()).toContain('Cena');
    expect(bal()).toBe(START - 1000 - 5000 + 150000 - 2500 - 100);
  });

  it('un mese mai importato non viene svuotato dal file di quello dopo', () => {
    const { hand, run, names } = setup();
    run([row('2026-09-30', -100, 'POS EDICOLA')]);
    hand('2026-10-15', -400, 'Ottobre');
    run(NOV);
    expect(names()).toContain('Ottobre');
  });

  it('una voce rimessa non viene più tolta', () => {
    const { db, hand, run, names } = setup();
    hand('2026-11-12', -7777, 'Vera');
    const r = run(NOV);
    expect(restoreSetAside(db, listSetAside(db, r.summary.batchId)[0].id)).toBe(true);
    expect(listSetAside(db, r.summary.batchId)).toEqual([]);
    expect(run(NOV).replaced!.removed).toEqual([]);
    expect(names()).toContain('Vera');
  });

  it('nel dubbio vale la banca: nessuna domanda e nessun doppione', () => {
    const { hand, run, bal } = setup();
    hand('2026-11-10', -5150, 'Regalo'); // simile ma non chiaro
    const r = run(NOV);
    expect(r.auto.doubts).toBe(0);
    expect(bal()).toBe(START - 1000 - 5000 + 150000);
  });

  it('scelta spenta: resta tutto', () => {
    const { hand, run, names } = setup();
    hand('2026-11-12', -7777, 'Inventata');
    expect(run(NOV, undefined, false).replaced).toBeNull();
    expect(names()).toContain('Inventata');
  });

  it('un elenco di soli bonifici è parziale', () => {
    expect(looksPartial([row('2026-11-01', -1000, 'Bonifico a favore di Tizio'), row('2026-11-02', -10, 'Postagiro')])).toBe(true);
    expect(looksPartial(NOV)).toBe(false);
  });
});

describe('conto riconosciuto dal file', () => {
  const grid: Grid = [['Data', 'Descrizione', 'Importo'], ['01/11/2026', 'POS BAR', '-10,00']];
  const two = () => {
    const s = setup();
    const b = repo.createAccount(s.db, { name: 'Carta Esempio', kind: 'carta', opening_balance_cents: 0 });
    return { ...s, b };
  };
  const profile = (db: Db, id: number) => repo.saveImportProfile(db, id, { headerRow: 0, date: 0, description: [1], amount: 2, debit: null, credit: null, fee: null, currency: null, status: null, dateOrder: 'dmy', invertSign: false, headerSig: headerSignature(grid, 0) });

  it('dalle colonne dell’ultimo file, dal nome del file, dal nome del conto', () => {
    const { db, a, b } = two();
    expect(guessAccount(db, { name: 'export.csv', grid })).toBeNull();
    expect(guessAccount(db, { name: 'carta_esempio_11.csv', grid })).toBe(b);
    profile(db, a);
    expect(guessAccount(db, { name: 'export.csv', grid })).toBe(a);
    runBankImport(db, b, [row('2026-10-01', -5, 'x')], 'lista movimenti ottobre 2026.xml', null, true);
    expect(guessAccount(db, { name: 'lista movimenti novembre 2026.xml', rows: NOV })).toBe(b);
  });

  it('stesse colonne su due conti: decidono i movimenti già importati, altrimenti chiede', () => {
    const { db, a, b } = two();
    profile(db, a);
    profile(db, b);
    expect(guessAccount(db, { name: 'export.csv', grid })).toBeNull();
    runBankImport(db, b, [{ ...row('2026-11-01', -1000, 'POS BAR'), import_hash: '2026-11-01|-1000|pos bar|1' }], 'x.csv', null, true);
    expect(guessAccount(db, { name: 'export.csv', grid })).toBe(b);
  });
});
