// Doppioni riconosciuti da soli dopo l'import: importi arrotondati, sommati, divisi. Solo dati inventati.
import { beforeAll, describe, expect, it } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as extras from '../src/domain/extras';
import { answerMergeDoubt, autoMerge, listMergeDoubts, listMerges, undoAllMerges, undoMerge } from '../src/domain/autoMerge';
import type { ParsedRow } from '../src/import/mapping';

let SQL: SqlJsStatic;
beforeAll(async () => { SQL = await initSqlJs(); });

const row = (date: string, amount: number, desc: string, n = 1): ParsedRow => ({
  date, amount_cents: amount, description: desc, currency: null, import_hash: `${date}|${amount}|${desc.toLowerCase()}|${n}`, sourceRow: 1,
});
const START = 100000;
function setup() {
  const db = Db.create(SQL);
  const a = repo.createAccount(db, { name: 'Conto prova', kind: 'conto', opening_balance_cents: START });
  const cat = (name: string) => db.get<{ id: number }>('SELECT id FROM categories WHERE name = ?', [name])!.id;
  const hand = (date: string, amount: number, description: string, category_id: number | null = null, notes?: string) =>
    repo.addTransaction(db, { account_id: a, date, amount_cents: amount, description, category_id, notes });
  const run = (rows: ParsedRow[], end?: { date: string; balance_cents: number }) => {
    const s = repo.importRows(db, a, rows, 'f.csv', end);
    return { ...autoMerge(db, s.batchId), batchId: s.batchId };
  };
  return { db, a, cat, hand, run };
}
const dump = (db: Db) => JSON.stringify([
  db.all('SELECT id, account_id, date, amount_cents, description, category_id, category_source, is_transfer, notes, import_hash, split_of, plan_ref, review FROM transactions ORDER BY id'),
  db.all('SELECT * FROM tx_tags ORDER BY tx_id, tag_id'), db.all('SELECT id, opening_balance_cents FROM accounts')]);
const bal = (db: Db, id: number) => repo.listAccounts(db, true).find((x) => x.id === id)!.balance_cents;
const list = (db: Db) => db.all<{ amount_cents: number; description: string; category_id: number | null; notes: string | null; split_of: number | null }>('SELECT amount_cents, description, category_id, notes, split_of FROM transactions ORDER BY id');

describe('unione automatica', () => {
  it('stesso importo: resta la voce a mano con categoria e nota', () => {
    const { db, a, cat, hand, run } = setup();
    const c = cat('Ristoranti e bar');
    hand('2026-11-03', -4250, 'Cena', c, 'con amici');
    expect(run([row('2026-11-04', -4250, 'POS TRATTORIA ESEMPIO')])).toMatchObject({ merged: 1, doubts: 0 });
    expect(list(db)).toMatchObject([{ amount_cents: -4250, description: 'Cena', category_id: c, notes: 'con amici\nIn banca: POS TRATTORIA ESEMPIO' }]);
    expect(bal(db, a)).toBe(START - 4250);
  });

  it('importo arrotondato: vale quello della banca', () => {
    const { db, a, cat, hand, run } = setup();
    hand('2026-11-14', -21700, 'Abbigliamento', cat('Abbigliamento'));
    expect(run([row('2026-11-16', -21655, 'NEGOZIO ESEMPIO MILANO')])).toMatchObject({ merged: 1, doubts: 0 });
    expect(list(db)[0]).toMatchObject({ amount_cents: -21655, description: 'Abbigliamento', category_id: cat('Abbigliamento') });
    expect(bal(db, a)).toBe(START - 21655);
  });

  it('una voce a mano pari a più addebiti dello stesso negozio', () => {
    const { db, a, cat, hand, run } = setup();
    const c = cat('Abbigliamento');
    const id = hand('2026-11-03', -6147, 'Librocity', c);
    const tag = extras.ensureTag(db, 'Regali');
    extras.setTxTags(db, id, [tag]);
    const r = run([row('2026-11-03', -2399, 'LIBROCITY* AB12'), row('2026-11-04', -1249, 'LIBROCITY* CD34'), row('2026-11-04', -2499, 'LIBROCITY* EF56'), row('2026-11-05', -990, 'Farmacia esempio')]);
    expect(r).toMatchObject({ merged: 1, doubts: 0 });
    expect(bal(db, a)).toBe(START - 6147 - 990);
    const same = list(db).filter((t) => t.category_id === c);
    expect(same.map((t) => t.amount_cents).sort()).toEqual([-1249, -2399, -2499]);
    expect(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM tx_tags WHERE tag_id = ?', [tag])!.n).toBe(3);
  });

  it('un addebito diviso a mano in due: la spesa mia e la parte di un amico', () => {
    const { db, a, cat, hand, run } = setup();
    const mine = hand('2026-11-03', -1500, 'Pizza', cat('Ristoranti e bar'));
    const other = hand('2026-11-03', -1500, 'Pizza');
    db.run('UPDATE transactions SET is_transfer = 1 WHERE id = ?', [other]);
    expect(run([row('2026-11-05', -3000, 'EUROPIZZA ESEMPIO')])).toMatchObject({ merged: 1, doubts: 0 });
    expect(bal(db, a)).toBe(START - 3000);
    expect(db.all('SELECT id, split_of, is_transfer, amount_cents, date FROM transactions ORDER BY id')).toEqual([
      { id: mine, split_of: null, is_transfer: 0, amount_cents: -1500, date: '2026-11-05' },
      { id: other, split_of: mine, is_transfer: 1, amount_cents: -1500, date: '2026-11-05' },
    ]);
  });

  it('reimportare lo stesso file non aggiunge niente', () => {
    const { db, a, hand, run } = setup();
    hand('2026-11-14', -21700, 'Scarpe');
    hand('2026-11-03', -1500, 'Pizza');
    hand('2026-11-03', -1500, 'Pizza');
    const rows = [row('2026-11-16', -21655, 'NEGOZIO ESEMPIO'), row('2026-11-05', -3000, 'EUROPIZZA')];
    expect(run(rows).merged).toBe(2);
    const before = dump(db);
    expect(repo.importRows(db, a, rows, 'f.csv').inserted).toBe(0);
    expect(dump(db)).toBe(before);
  });
});

describe('nel dubbio chiede', () => {
  it('importo vicino senza altri indizi: domanda, e il Sì unisce', () => {
    const { db, a, hand, run } = setup();
    hand('2026-11-23', -8500, 'Visita');
    expect(run([row('2026-11-24', -8200, 'STUDIO ESEMPIO')])).toMatchObject({ merged: 0, doubts: 1 });
    expect(bal(db, a)).toBe(START - 16700);
    const [d] = listMergeDoubts(db);
    expect(answerMergeDoubt(db, d, true)).toBe(true);
    expect(bal(db, a)).toBe(START - 8200);
    expect(listMergeDoubts(db)).toHaveLength(0);
  });
  it('il No lascia due spese e non richiede', () => {
    const { db, a, hand, run } = setup();
    hand('2026-11-23', -8500, 'Visita');
    run([row('2026-11-24', -8200, 'STUDIO ESEMPIO')]);
    answerMergeDoubt(db, listMergeDoubts(db)[0], false);
    expect(listMergeDoubts(db)).toHaveLength(0);
    expect(bal(db, a)).toBe(START - 16700);
  });
  it('due spese a mano diverse per una riga sola: non sceglie', () => {
    const { db, cat, hand, run } = setup();
    hand('2026-11-03', -2000, 'Regalo', cat('Abbigliamento'));
    hand('2026-11-03', -2000, 'Aperitivo', cat('Ristoranti e bar'));
    expect(run([row('2026-11-04', -2000, 'POS 8871')]).merged).toBe(0);
    expect(list(db)).toHaveLength(3);
  });
  it('se il nome distingue, sceglie quella giusta', () => {
    const { db, cat, hand, run } = setup();
    hand('2026-11-03', -2000, 'Regalo', cat('Abbigliamento'));
    hand('2026-11-03', -2000, 'Bar Sirena', cat('Ristoranti e bar'));
    expect(run([row('2026-11-04', -2000, 'POS BAR SIRENA')]).merged).toBe(1);
    expect(list(db).filter((t) => t.notes).map((t) => t.description)).toEqual(['Bar Sirena']);
  });
  it('somme che tornano per caso tra negozi diversi: nessuna unione', () => {
    const { db, hand, run } = setup();
    hand('2026-11-03', -5000, 'Idraulico');
    expect(run([row('2026-11-03', -3000, 'Alfa negozio'), row('2026-11-04', -2000, 'Beta negozio')])).toMatchObject({ merged: 0, doubts: 0 });
    expect(list(db)).toHaveLength(3);
  });
});

describe('spese davvero ripetute', () => {
  it('due caffè a mano e due in banca: restano due', () => {
    const { db, a, hand, run } = setup();
    hand('2026-11-03', -120, 'Caffè'); hand('2026-11-03', -120, 'Caffè');
    expect(run([row('2026-11-03', -120, 'BAR ESEMPIO', 1), row('2026-11-03', -120, 'BAR ESEMPIO', 2)]).merged).toBe(2);
    expect(bal(db, a)).toBe(START - 240);
  });
  it('un caffè a mano e due in banca: il secondo è nuovo', () => {
    const { db, a, hand, run } = setup();
    hand('2026-11-03', -120, 'Caffè');
    expect(run([row('2026-11-03', -120, 'BAR ESEMPIO', 1), row('2026-11-03', -120, 'BAR ESEMPIO', 2)]).merged).toBe(1);
    expect(bal(db, a)).toBe(START - 240);
  });
  it('file rifatto più tardi con un secondo caffè uguale: non lo scambia per il primo', () => {
    const { db, a, run } = setup();
    run([row('2026-11-03', -120, 'BAR ESEMPIO', 1)]);
    expect(run([row('2026-11-03', -120, 'BAR ESEMPIO', 1), row('2026-11-03', -120, 'BAR ESEMPIO', 2)]).merged).toBe(0);
    expect(bal(db, a)).toBe(START - 240);
  });
  it('stesso movimento in due formati di file, stesso giorno: ne resta uno', () => {
    const { db, a, run } = setup();
    run([row('2026-11-20', -5000, 'BONIFICO ESEMPIO')]);
    const r = run([row('2026-11-20', -5000, 'Bonifico SEPA a Esempio')]);
    expect(r.merged).toBe(1);
    expect(bal(db, a)).toBe(START - 5000);
    expect(undoMerge(db, listMerges(db, r.batchId)[0].id)).toBe(true);
    expect(bal(db, a)).toBe(START - 10000);
  });
});

describe('annullare', () => {
  const world = () => {
    const w = setup();
    const { db, cat, hand } = w;
    const l = hand('2026-11-03', -6147, 'Librocity', cat('Abbigliamento'), 'nota mia');
    extras.setTxTags(db, l, [extras.ensureTag(db, 'Regali')]);
    hand('2026-11-14', -21700, 'Scarpe', cat('Abbigliamento'));
    hand('2026-11-08', -1500, 'Pizza', cat('Ristoranti e bar'));
    hand('2026-11-08', -1500, 'Pizza', cat('Ristoranti e bar'));
    hand('2026-11-20', -999, 'Penna');
    const rows = [row('2026-11-03', -2399, 'LIBROCITY* AB12'), row('2026-11-04', -3748, 'LIBROCITY* CD34'), row('2026-11-16', -21655, 'NEGOZIO ESEMPIO'), row('2026-11-09', -3000, 'EUROPIZZA'), row('2026-11-21', -999, 'CARTOLERIA'), row('2026-11-25', -700, 'ALTRO')];
    return { ...w, rows };
  };
  for (const end of [undefined, { date: '2026-11-30', balance_cents: 50000 }]) {
    it(`annullare l'import rimette tutto com'era${end ? ', anche con il saldo del file' : ''}`, () => {
      const { db, rows, run } = world();
      const before = dump(db);
      const r = run(rows, end);
      expect(r.merged).toBe(4);
      if (end) expect(repo.balanceAt(db, 1, end.date)).toBe(end.balance_cents);
      repo.undoImport(db, r.batchId);
      expect(dump(db)).toBe(before);
      expect(db.all('SELECT * FROM merge_log')).toHaveLength(0);
    });
    it(`annullare le unioni equivale a non averle fatte${end ? ', anche con il saldo del file' : ''}`, () => {
      const { db, a, rows, run } = world();
      const r = run(rows, end);
      expect(undoAllMerges(db, r.batchId)).toBe(4);
      const w2 = world();
      repo.importRows(w2.db, w2.a, w2.rows, 'f.csv', end);
      const cols = "SELECT date, amount_cents, description, category_id, notes, import_hash FROM transactions ORDER BY 1, 2, 3, 6";
      expect(db.all(cols)).toEqual(w2.db.all(cols));
      expect(bal(db, a)).toBe(bal(w2.db, w2.a));
    });
  }
  it('una nota scritta dopo l’unione non si perde', () => {
    const { db, a, hand, run } = setup();
    const id = hand('2026-11-14', -21700, 'Scarpe');
    const r = run([row('2026-11-16', -21655, 'NEGOZIO ESEMPIO')]);
    db.run('UPDATE transactions SET notes = ? WHERE id = ?', ['garanzia 2 anni', id]);
    expect(undoMerge(db, listMerges(db, r.batchId)[0].id)).toBe(true);
    expect(db.get('SELECT amount_cents, notes FROM transactions WHERE id = ?', [id])).toEqual({ amount_cents: -21700, notes: 'garanzia 2 anni' });
    expect(bal(db, a)).toBe(START - 21700 - 21655);
  });
  it('movimento cancellato dopo l’unione: annullare non inventa niente', () => {
    const { db, hand, run } = setup();
    const id = hand('2026-11-14', -21700, 'Scarpe');
    const r = run([row('2026-11-16', -21655, 'NEGOZIO ESEMPIO')]);
    repo.deleteTransaction(db, id);
    expect(undoMerge(db, listMerges(db, r.batchId)[0].id)).toBe(false);
    expect(list(db)).toHaveLength(0);
  });
});

it('anteprima: conta le unioni e non tocca i dati', () => {
  const { db, a, hand } = setup();
  hand('2026-11-14', -21700, 'Scarpe');
  const before = dump(db);
  const p = repo.previewImport(db, a, [row('2026-11-16', -21655, 'NEGOZIO ESEMPIO'), row('2026-11-18', -500, 'ALTRO')]);
  expect(p).toMatchObject({ total: 2, inserted: 1, merged: 1, doubts: 0, balanceAfter: START - 21655 - 500 });
  expect(dump(db)).toBe(before);
});
