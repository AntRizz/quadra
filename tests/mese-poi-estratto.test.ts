// Flusso di tutti i mesi: durante il mese si scrivono i movimenti a mano, poi si importa l'estratto
// conto dello stesso periodo. Doppioni, saldi, saldo fissato (1.4.2) e riconciliazione. Solo dati inventati.
import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import { applySetup } from '../src/domain/onboarding';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

const row = (date: string, amount_cents: number, description: string, hash: string) => ({ date, amount_cents, description, currency: 'EUR', import_hash: hash, sourceRow: 0 });
const SETUP = '2026-10-31';

/** Conto configurato il 31/10 con 1.000,00 €; a novembre si scrivono le spese a mano. */
function month() {
  const db = Db.create(SQL);
  repo.upgradeData(db);
  applySetup(db, { accounts: [{ name: 'Conto Esempio', kind: 'conto', color: null, balance_cents: 100000 }], income: null, budgets: {}, goals: [] }, SETUP);
  const a = repo.listAccounts(db)[0].id;
  const spesa = repo.listCategories(db).find((c) => c.name === 'Spesa')!.id;
  const m1 = repo.addTransaction(db, { account_id: a, date: '2026-11-03', amount_cents: -4590, description: 'Spesa Coop', category_id: spesa });
  const m2 = repo.addTransaction(db, { account_id: a, date: '2026-11-10', amount_cents: -120, description: 'Caffè', category_id: null });
  const m3 = repo.addTransaction(db, { account_id: a, date: '2026-11-20', amount_cents: -3500, description: 'Benzina', category_id: null });
  return { db, a, spesa, manual: [m1, m2, m3] };
}

// estratto conto di novembre: le 3 spese scritte a mano (con le date di addebito), un caffè in più
// che non era stato scritto, lo stipendio
const statement = [
  row('2026-11-05', -4590, 'POS 1234 COOP ESEMPIO', 'n1'),
  row('2026-11-10', -120, 'POS BAR ESEMPIO', 'n2'),
  row('2026-11-11', -120, 'POS BAR ESEMPIO', 'n3'),
  row('2026-11-21', -3500, 'POS DISTRIBUTORE ESEMPIO', 'n4'),
  row('2026-11-27', 150000, 'STIPENDIO ESEMPIO', 'n5'),
];
// saldo vero a fine mese: 1000 − 45,90 − 1,20 − 1,20 − 35 + 1500
const END = 100000 - 4590 - 120 - 120 - 3500 + 150000;

const balance = (db: Db, a: number) => repo.listAccounts(db, true).find((x) => x.id === a)!.balance_cents;
const dupIds = (db: Db) => repo.listTransactions(db, { review: true }).filter((t) => t.review === 'doppione').map((t) => t.id);

/** Unisce ogni doppione come farebbe l'utente con il tasto "Unisci". */
function mergeAll(db: Db) {
  for (const id of dupIds(db)) {
    const other = repo.duplicateMatch(db, id);
    if (other) repo.mergeDuplicate(db, id, other.id);
  }
}

describe('movimenti scritti a mano nel mese, poi l\'estratto conto', () => {
  it('senza saldo nel file: i doppioni vanno in coda e dopo averli uniti il saldo torna giusto', () => {
    const { db, a } = month();
    const s = repo.importRows(db, a, statement, 'novembre.csv');
    expect(s.inserted).toBe(5);
    expect(s.older).toBeNull(); // movimenti dopo il saldo fissato: contano tutti
    expect(dupIds(db).length).toBe(3);
    mergeAll(db);
    expect(balance(db, a)).toBe(END);
    expect(repo.listTransactions(db, {}).length).toBe(5);
    expect(dupIds(db)).toEqual([]); // restano in coda solo quelli da categorizzare
  });

  it('il caffè in più non sparisce: non è doppione di quello già unito', () => {
    const { db, a, manual } = month();
    repo.importRows(db, a, statement, 'novembre.csv');
    // l'utente unisce per primo il caffè del 10
    const first = repo.listTransactions(db, { review: true }).find((t) => t.date === '2026-11-10' && t.amount_cents === -120)!;
    expect(repo.duplicateMatch(db, first.id)?.id).toBe(manual[1]);
    repo.mergeDuplicate(db, first.id, manual[1]);
    // il secondo caffè (11/11) non ha più un movimento scritto a mano: non è un doppione
    const second = repo.listTransactions(db, {}).find((t) => t.date === '2026-11-11')!;
    expect(repo.duplicateMatch(db, second.id)).toBeNull();
    expect(second.review).not.toBe('doppione');
    mergeAll(db);
    expect(balance(db, a)).toBe(END);
    expect(repo.listTransactions(db, {}).filter((t) => t.amount_cents === -120).length).toBe(2);
  });

  it('con il saldo nel file: il saldo resta quello della banca anche dopo aver unito i doppioni', () => {
    const { db, a } = month();
    const s = repo.importRows(db, a, statement, 'novembre.csv', { date: '2026-11-30', balance_cents: END });
    expect(balance(db, a)).toBe(END);
    expect(s.balance?.after_cents).toBe(END);
    mergeAll(db);
    expect(balance(db, a)).toBe(END);
    // e annullando l'import il conto torna come prima: saldo iniziale + spese scritte a mano
    repo.undoImport(db, s.batchId);
    expect(balance(db, a)).toBe(100000 - 4590 - 120 - 3500);
    expect(repo.listTransactions(db, {}).length).toBe(3);
  });

  it('eliminare un doppione con il saldo nel file non sposta il saldo', () => {
    const { db, a } = month();
    repo.importRows(db, a, statement, 'novembre.csv', { date: '2026-11-30', balance_cents: END });
    const id = dupIds(db)[0];
    repo.deleteDuplicate(db, id);
    expect(balance(db, a)).toBe(END);
  });

  it('unire tiene categoria e note del movimento scritto a mano, con data e descrizione della banca', () => {
    const { db, a, spesa, manual } = month();
    repo.importRows(db, a, statement, 'novembre.csv');
    mergeAll(db);
    const t = repo.listTransactions(db, {}).find((x) => x.id === manual[0])!;
    expect(t.date).toBe('2026-11-05');
    expect(t.category_id).toBe(spesa);
    expect(t.notes).toContain('POS 1234 COOP ESEMPIO');
  });

  it('reimportare lo stesso file non crea doppioni', () => {
    const { db, a } = month();
    repo.importRows(db, a, statement, 'novembre.csv');
    mergeAll(db);
    const s = repo.importRows(db, a, statement, 'novembre-di-nuovo.csv');
    expect(s.inserted).toBe(0);
    expect(s.duplicates).toBe(5);
    expect(balance(db, a)).toBe(END);
  });

  it('il mese dopo: file che si sovrappone di qualche giorno', () => {
    const { db, a } = month();
    repo.importRows(db, a, statement, 'novembre.csv', { date: '2026-11-30', balance_cents: END });
    mergeAll(db);
    repo.addTransaction(db, { account_id: a, date: '2026-12-02', amount_cents: -2000, description: 'Farmacia', category_id: null });
    const dec = [row('2026-11-27', 150000, 'STIPENDIO ESEMPIO', 'n5'), row('2026-12-03', -2000, 'POS FARMACIA ESEMPIO', 'd1')];
    const s = repo.importRows(db, a, dec, 'dicembre.csv', { date: '2026-12-05', balance_cents: END - 2000 });
    expect(s.inserted).toBe(1);
    mergeAll(db);
    expect(balance(db, a)).toBe(END - 2000);
    expect(dupIds(db)).toEqual([]); // restano in coda solo quelli da categorizzare
  });

  it('spese scritte prima della configurazione non toccano il saldo fissato', () => {
    const { db, a } = month();
    // estratto che parte da ottobre: le righe prima del 31/10 sono già nel saldo scritto
    const s = repo.importRows(db, a, [row('2026-10-20', -9900, 'POS VECCHIO ESEMPIO', 'o1'), ...statement], 'ott-nov.csv');
    expect(s.older?.count).toBe(1);
    mergeAll(db);
    expect(balance(db, a)).toBe(END);
  });
});
