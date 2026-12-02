import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { parseAmount } from '../src/domain/money';
import { detectMapping, applyMapping, zeroAmountCheck } from '../src/import/mapping';
import { parseCsvText } from '../src/import/readers';
import { categorize, merchantKey } from '../src/domain/rules';
import { DICTIONARY, dictionaryMatch } from '../src/domain/dictionary';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import { buildDashboard } from '../src/domain/reports';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

const label = (db: Db, l: string) => repo.categoryOptions(repo.listCategories(db)).find((c) => c.label === l)!.id;

describe('dizionario', () => {
  it('ogni voce del dizionario esiste tra le categorie di partenza', () => {
    const db = Db.create(SQL);
    repo.upgradeData(db); // come all'apertura: aggiunge il catalogo esteso
    const labels = new Set(repo.categoryOptions(repo.listCategories(db)).map((c) => c.label));
    const missing = DICTIONARY.map((e) => e.category).filter((c) => !labels.has(c));
    expect(missing).toEqual([]);
  });
  it('catalogo esteso: aggiunto una volta sola, anche agli archivi esistenti', () => {
    const db = Db.create(SQL);
    const before = repo.listCategories(db).length;
    repo.upgradeData(db);
    const after = repo.listCategories(db).length;
    expect(after - before).toBeGreaterThan(60);
    expect(repo.addCatalogCategories(db)).toBe(0);
    expect(dictionaryMatch('PAGAMENTO POS RYANAIR DUBLIN')).toBe('Viaggi › Voli');
    expect(dictionaryMatch('BARBIERIA DA TONI')).toBe('Cura della persona › Parrucchiere e barbiere');
  });
  it('riconosce esercenti comuni', () => {
    expect(dictionaryMatch('Pagamento POS ESSELUNGA MILANO')).toBe('Alimentari › Spesa');
    expect(dictionaryMatch('Netflix.com')).not.toBeNull();
    expect(dictionaryMatch('ENI STATION 1234')).not.toBeNull();
    expect(dictionaryMatch('Bonifico da Mario Rossi')).toBeNull();
  });
});

describe('import Revolut', () => {
  it('riconosce il CSV in italiano e in inglese, importi non a zero', () => {
    for (const csv of [
      'Tipo,Prodotto,Data di inizio,Data di completamento,Descrizione,Importo,Costo,Valuta,State,Saldo\nPagamento con carta,Attuale,2026-11-07 12:00:00,2026-11-08 09:00:00,Esselunga,-24.99,0.00,EUR,COMPLETATO,75.01\n',
      'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance\nCARD_PAYMENT,Current,2026-11-07 12:00:00,2026-11-08 09:00:00,Esselunga,-24.99,0.00,EUR,COMPLETED,75.01\n',
      'Data,Descrizione,Denaro in uscita,Denaro in entrata,Saldo\n07/11/2026,Esselunga,"24,99 €",,"75,01 €"\n',
      'Date,Description,Money out,Money in,Balance\n07/11/2026,Esselunga,€24.99,,€75.01\n',
    ]) {
      const g = parseCsvText(csv);
      const m = detectMapping(g)!;
      expect(m).not.toBeNull();
      const { rows } = applyMapping(g, m);
      expect(rows[0].amount_cents).toBe(-2499);
      expect(zeroAmountCheck(g, m, rows).zeros).toBe(0);
    }
  });
  it('segnala gli importi a zero con un esempio della colonna', () => {
    const g = parseCsvText('Data;Descrizione;Importo;Commissione\n01/11/2026;Bar;-2,50;0,00\n');
    const m = { ...detectMapping(g)!, amount: 3, fee: null };
    const { rows } = applyMapping(g, m);
    expect(zeroAmountCheck(g, m, rows)).toEqual({ zeros: 1, sample: '0,00' });
  });
  it('accetta il segno meno tipografico', () => {
    expect(parseAmount('−24,99 €')).toBe(-2499);
    expect(parseAmount('– 5,00')).toBe(-500);
  });
});

describe('categorie automatiche', () => {
  it('stesso esercente e stesso importo: basta un caso', () => {
    const history = [
      { merchant: merchantKey('SPOTIFY'), category_id: 3, sign: -1, amount_cents: -1099, n: 1 },
      { merchant: merchantKey('SPOTIFY'), category_id: 4, sign: -1, amount_cents: -500, n: 2 },
    ];
    expect(categorize([], history, { description: 'SPOTIFY', amount_cents: -1099, account_id: 1 }).category_id).toBe(3);
  });

  it('import: il dizionario categorizza subito, rispettando il segno', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Revolut', kind: 'prepagata' });
    const g = parseCsvText('Data;Descrizione;Importo\n01/11/2026;POS ESSELUNGA 123;-30,00\n02/11/2026;Stipendio ottobre;1500,00\n03/11/2026;Bonifico Mario;-10,00\n');
    const s = repo.importRows(db, a, applyMapping(g, detectMapping(g)!).rows, 'r.csv');
    expect(s.categorized).toBe(2);
    const txs = repo.listTransactions(db, {});
    const esselunga = txs.find((t) => t.description.includes('ESSELUNGA'))!;
    expect(esselunga.category_id).toBe(label(db, 'Alimentari › Spesa'));
    expect(esselunga.category_source).toBe('dizionario');
    expect(txs.find((t) => t.description.includes('Stipendio'))!.category_id).toBe(label(db, 'Entrate da lavoro › Stipendio'));
  });

  it('scelta manuale: propone la stessa categoria ai movimenti simili', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Revolut', kind: 'prepagata' });
    const g = parseCsvText('Data;Descrizione;Importo\n01/11/2026;Palestra FitLife;-39,00\n01/10/2026;Palestra FitLife;-39,00\n01/09/2026;Palestra FitLife;-39,00\n05/11/2026;Palestra FitLife rimborso;20,00\n');
    repo.importRows(db, a, applyMapping(g, detectMapping(g)!).rows, 'r.csv');
    const sport = label(db, 'Tempo libero › Hobby');
    const first = repo.listTransactions(db, {}).find((t) => t.date === '2026-11-01')!;
    repo.setCategory(db, first.id, sport);
    expect(repo.applyToSimilar(db, first.id)).toBe(2);
    const after = repo.listTransactions(db, {});
    expect(after.filter((t) => t.category_id === sport)).toHaveLength(3);
    expect(after.find((t) => t.amount_cents > 0)!.category_id).not.toBe(sport);
    // un nuovo import dello stesso esercente e importo viene categorizzato dallo storico
    const g2 = parseCsvText('Data;Descrizione;Importo\n01/12/2026;Palestra FitLife;-39,00\n');
    repo.importRows(db, a, applyMapping(g2, detectMapping(g2)!).rows, 'r2.csv');
    expect(repo.listTransactions(db, {}).find((t) => t.date === '2026-12-01')!.category_id).toBe(sport);
  });

  it('upgradeData categorizza i movimenti già importati, una volta sola', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Conto', kind: 'conto' });
    repo.addTransaction(db, { account_id: a, date: '2026-11-01', amount_cents: -4000, description: 'ENEL ENERGIA SDD', category_id: null });
    repo.upgradeData(db);
    expect(repo.listTransactions(db, {})[0].category_id).not.toBeNull();
    expect(db.getMeta('data_version')).toBe('4');
  });

  it('cruscotto: se il mese in corso è vuoto mostra l\'ultimo mese con dati', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Conto', kind: 'conto' });
    repo.addTransaction(db, { account_id: a, date: '2026-08-10', amount_cents: -5000, description: 'Spesa', category_id: null });
    const d = buildDashboard(db, '2026-11-24');
    expect(d.currentMonth).toBe('2026-08');
    expect(d.months.at(-1)!.expense_cents).toBe(5000);
  });
});

describe('colonna importo sbagliata', () => {
  it('se la colonna scelta è tutta a zero passa da sola a quella con gli importi', async () => {
    const { fixZeroAmountColumn } = await import('../src/import/mapping');
    const g = parseCsvText('Tipo,Data,Descrizione,Importo,Costo,Valuta,Saldo\nCarta,2026-11-07,Esselunga,-24.99,0.00,EUR,75.01\nCarta,2026-11-08,Bar,-2.00,0.00,EUR,73.01\n');
    const wrong = { ...detectMapping(g)!, amount: 4, fee: null };
    const fixed = fixZeroAmountColumn(g, wrong);
    expect(fixed.amount).toBe(3);
    expect(applyMapping(g, fixed).rows.map((r) => r.amount_cents)).toEqual([-2499, -200]);
    // una mappatura giusta resta com'è
    expect(fixZeroAmountColumn(g, detectMapping(g)!)).toEqual(detectMapping(g));
  });
});

describe('stato e saldo del file', () => {
  it('esclude le operazioni annullate e ricava il saldo finale anche se il file è ordinato per completamento', async () => {
    const { fileEndBalance } = await import('../src/import/mapping');
    const csv = 'Tipo,Prodotto,Data di inizio,Data di completamento,Descrizione,Importo,Costo,Valuta,State,Saldo\n' +
      'Ricarica,Attuale,2026-11-01 10:00:00,2026-11-01 10:00:01,Ricarica,100.00,0.00,EUR,COMPLETATO,100.00\n' +
      'Pagamento con carta,Attuale,2026-11-02 10:00:00,,Subito,-20.94,0.00,EUR,OPERAZIONE ANNULLATA,\n' +
      'Commissione,Attuale,2026-11-03 10:00:00,2026-11-03 10:00:00,Canone piano Premium,0.00,9.99,EUR,COMPLETATO,90.01\n' +
      'Pagamento,Attuale,2026-11-05 10:00:00,2026-11-05 10:00:00,Bar,-10.00,0.00,EUR,COMPLETATO,80.01\n' +
      'Pagamento con carta,Attuale,2026-11-04 10:00:00,2026-11-06 10:00:00,Cena,-30.00,0.00,EUR,COMPLETATO,50.01\n';
    const g = parseCsvText(csv);
    const { rows, skipped } = applyMapping(g, detectMapping(g)!);
    expect(skipped).toHaveLength(1);
    expect(rows.reduce((s, r) => s + r.amount_cents, 0)).toBe(5001);
    const end = fileEndBalance(rows)!;
    expect(end).toEqual({ date: '2026-11-05', balance_cents: 5001 });
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Revolut', kind: 'prepagata' });
    const s = repo.importRows(db, a, rows, 'r.csv', end);
    expect(s.balance!.adjusted_cents).toBe(0);
    // file parziale: il saldo iniziale viene ricavato dal file
    const db2 = Db.create(SQL);
    const b = repo.createAccount(db2, { name: 'Revolut', kind: 'prepagata' });
    const s2 = repo.importRows(db2, b, rows.slice(1), 'r.csv', end);
    expect(s2.balance!.adjusted_cents).toBe(10000);
    expect(repo.listAccounts(db2)[0].balance_cents).toBe(5001);
  });
  it('categorizza a gruppi', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Revolut', kind: 'prepagata' });
    const g = parseCsvText('Data;Descrizione;Importo\n01/11/2026;To Mario Bianchi;-50,00\n02/11/2026;To Mario Bianchi;-20,00\n03/11/2026;Negozio Esempio;-5,00\n');
    repo.importRows(db, a, applyMapping(g, detectMapping(g)!).rows, 'r.csv');
    const groups = repo.uncategorizedGroups(db);
    expect(groups[0]).toMatchObject({ count: 2, total_cents: -7000 });
    repo.categorizeGroup(db, groups[0].ids, 'giroconto');
    expect(repo.uncategorizedGroups(db)).toHaveLength(1);
  });
});
