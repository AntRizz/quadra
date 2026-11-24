import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { parseAmount } from '../src/domain/money';
import { parseDate } from '../src/domain/dates';
import { detectMapping, applyMapping } from '../src/import/mapping';
import { parseCsvText, decodeText } from '../src/import/readers';
import { categorize, merchantKey, ruleMatches } from '../src/domain/rules';
import { findTransferPairs } from '../src/domain/transfers';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import { buildDashboard, exportTransactionsCsv } from '../src/domain/reports';
import { deriveKey, encrypt, decryptWithPin, WrongPinError, NotAVaultError } from '../src/crypto/vault';
import type { Rule } from '../src/domain/types';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

describe('parseAmount', () => {
  it.each([
    ['1.234,56', 123456],
    ['-12,30', -1230],
    ['12,30-', -1230],
    ['(5,00)', -500],
    ['€ 1.234,56', 123456],
    ['1,234.56', 123456],
    ['-1234.5', -123450],
    ['1.234', 123400],
    ['+5', 500],
    ['0,99', 99],
    [42.1, 4210],
    ['', null],
    ['abc', null],
  ])('%s -> %s', (input, expected) => {
    expect(parseAmount(input)).toBe(expected);
  });
});

describe('parseDate', () => {
  it.each([
    ['31/12/2026', '2026-12-31'],
    ['01-02-26', '2026-02-01'],
    ['5.3.2026', '2026-03-05'],
    ['2026-12-31 14:05:00', '2026-12-31'],
    ['31/02/2026', null],
    ['ciao', null],
    [46022, '2025-12-31'],
  ])('%s -> %s', (input, expected) => {
    expect(parseDate(input)).toBe(expected);
  });
  it('legge Date di Excel', () => {
    expect(parseDate(new Date(Date.UTC(2026, 10, 24)))).toBe('2026-11-24');
  });
});

describe('import: riconoscimento colonne', () => {
  it('banca italiana con Dare/Avere e righe di intestazione', () => {
    const csv = [
      'Estratto conto;;;;',
      'Intestatario: Mario Rossi;;;;',
      'Data contabile;Data valuta;Dare;Avere;Descrizione operazione',
      '03/11/2026;03/11/2026;45,20;;PAGAMENTO POS ESSELUNGA 1234',
      '05/11/2026;05/11/2026;;1.850,00;STIPENDIO NOVEMBRE ACME SRL',
      ';;;;',
      'Saldo finale;;;;1.804,80',
    ].join('\n');
    const grid = parseCsvText(csv);
    const m = detectMapping(grid)!;
    expect(m.headerRow).toBe(2);
    const { rows, skipped } = applyMapping(grid, m);
    expect(rows.map((r) => [r.date, r.amount_cents])).toEqual([
      ['2026-11-03', -4520],
      ['2026-11-05', 185000],
    ]);
    expect(skipped).toHaveLength(1); // riga "Saldo finale"
  });

  it('formato tipo Revolut: salta stati non completati e sottrae le commissioni', () => {
    const csv = [
      'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance',
      'CARD_PAYMENT,Current,2026-11-01 10:00:00,2026-11-02 09:00:00,Amazon,-20.00,0.50,EUR,COMPLETED,100.00',
      'TOPUP,Current,2026-11-03 10:00:00,2026-11-03 10:00:01,Top-up by *1234,100.00,0.00,EUR,COMPLETED,200.00',
      'CARD_PAYMENT,Current,2026-11-04 10:00:00,,Bar,-3.00,0.00,EUR,PENDING,197.00',
    ].join('\n');
    const grid = parseCsvText(csv);
    const m = detectMapping(grid)!;
    const { rows, skipped } = applyMapping(grid, m);
    expect(rows.map((r) => [r.date, r.amount_cents, r.currency])).toEqual([
      ['2026-11-02', -2050, 'EUR'],
      ['2026-11-03', 10000, 'EUR'],
    ]);
    expect(skipped[0].reason).toContain('PENDING');
  });

  it('formato tipo PayPal con colonna Netto: unisce nome e tipo nella descrizione', () => {
    const csv = [
      '"Data","Ora","Fuso orario","Nome","Tipo","Stato","Valuta","Lordo","Tariffa","Netto"',
      '"20/11/2026","10:00:00","CET","Negozio Srl","Pagamento Express Checkout","Completata","EUR","-15,00","0,00","-15,00"',
    ].join('\n');
    const grid = parseCsvText(csv);
    const m = detectMapping(grid)!;
    const { rows } = applyMapping(grid, m);
    expect(rows).toHaveLength(1);
    expect(rows[0].amount_cents).toBe(-1500);
    expect(rows[0].description).toContain('Negozio Srl');
  });

  it('due movimenti identici nello stesso file non sono doppioni, ma reimportarli sì', () => {
    const csv = 'Data;Descrizione;Importo\n01/11/2026;Caffè;-1,20\n01/11/2026;Caffè;-1,20\n';
    const grid = parseCsvText(csv);
    const { rows } = applyMapping(grid, detectMapping(grid)!);
    expect(new Set(rows.map((r) => r.import_hash)).size).toBe(2);
  });

  it('decodifica file in Windows-1252', () => {
    const bytes = new Uint8Array([0x43, 0x61, 0x66, 0x66, 0xe8]); // "Caffè" in cp1252
    expect(decodeText(bytes)).toBe('Caffè');
  });
});

const baseRule: Rule = {
  id: 1,
  priority: 100,
  match_type: 'contiene',
  pattern: 'esselunga',
  direction: 'tutti',
  amount_min_cents: null,
  amount_max_cents: null,
  account_id: null,
  category_id: 7,
  mark_transfer: 0,
  enabled: 1,
};

describe('regole e apprendimento', () => {
  it('una regola "contiene" ignora maiuscole e accenti', () => {
    expect(ruleMatches(baseRule, { description: 'PAGAMENTO POS ESSELUNGA MILANO', amount_cents: -100, account_id: 1 })).toBe(true);
    expect(ruleMatches({ ...baseRule, pattern: 'caffe' }, { description: 'Caffè Roma', amount_cents: -100, account_id: 1 })).toBe(true);
  });
  it('rispetta direzione e importi', () => {
    expect(ruleMatches({ ...baseRule, direction: 'entrate' }, { description: 'esselunga', amount_cents: -100, account_id: 1 })).toBe(false);
    expect(ruleMatches({ ...baseRule, amount_min_cents: 1000 }, { description: 'esselunga', amount_cents: -100, account_id: 1 })).toBe(false);
  });
  it('la chiave esercente toglie codici e date', () => {
    expect(merchantKey('PAGAMENTO POS 03/11/2026 ESSELUNGA SPA CARTA 1234')).toBe(merchantKey('Pagamento POS 15/11/2026 Esselunga SpA carta 1234'));
  });
  it('suggerisce dallo storico solo se la categoria è prevalente', () => {
    const history = [
      { merchant: merchantKey('POS ESSELUNGA'), category_id: 7, sign: -1, n: 4 },
      { merchant: merchantKey('POS ESSELUNGA'), category_id: 9, sign: -1, n: 1 },
    ];
    expect(categorize([], history, { description: 'POS ESSELUNGA', amount_cents: -500, account_id: 1 })).toEqual({
      category_id: 7,
      source: 'storico',
      mark_transfer: false,
    });
  });
});

describe('giroconti', () => {
  it('abbina uscita e entrata opposte su conti diversi', () => {
    const pairs = findTransferPairs(
      [{ id: 1, account_id: 1, date: '2026-11-03', amount_cents: -10000, description: 'Bonifico a Revolut', is_transfer: 0 }],
      [
        { id: 2, account_id: 2, date: '2026-11-04', amount_cents: 10000, description: 'Top-up', is_transfer: 0 },
        { id: 3, account_id: 1, date: '2026-11-03', amount_cents: 10000, description: 'stesso conto', is_transfer: 0 },
      ],
    );
    expect(pairs).toEqual([[1, 2]]);
  });
  it('senza indizi non abbina movimenti distanti più di un giorno', () => {
    const pairs = findTransferPairs(
      [{ id: 1, account_id: 1, date: '2026-11-01', amount_cents: -3000, description: 'Ristorante', is_transfer: 0 }],
      [{ id: 2, account_id: 2, date: '2026-11-03', amount_cents: 3000, description: 'Rimborso amico', is_transfer: 0 }],
    );
    expect(pairs).toEqual([]);
  });
});

describe('database e flusso completo', () => {
  it('import, doppioni, regole, giroconti, cruscotto, export, salvataggio e riapertura', () => {
    const db = Db.create(SQL);
    const conto = repo.createAccount(db, { name: 'Conto BBVA', kind: 'conto', opening_balance_cents: 100000 });
    const rev = repo.createAccount(db, { name: 'Revolut', kind: 'prepagata' });
    const spesa = repo.categoryOptions(repo.listCategories(db)).find((c) => c.label === 'Alimentari › Spesa')!;
    repo.createRule(db, { match_type: 'contiene', pattern: 'esselunga', category_id: spesa.id });

    const grid = parseCsvText(
      'Data;Descrizione;Importo\n03/11/2026;POS ESSELUNGA;-45,20\n03/11/2026;Bonifico verso Revolut;-100,00\n',
    );
    const rows = applyMapping(grid, detectMapping(grid)!).rows;
    const s1 = repo.importRows(db, conto, rows, 'nov.csv');
    expect(s1).toMatchObject({ inserted: 2, duplicates: 0, categorized: 1 });
    expect(repo.importRows(db, conto, rows, 'nov.csv')).toMatchObject({ inserted: 0, duplicates: 2 });

    const g2 = parseCsvText('Data;Descrizione;Importo\n04/11/2026;Top-up;100,00\n');
    const s3 = repo.importRows(db, rev, applyMapping(g2, detectMapping(g2)!).rows, 'rev.csv');
    expect(s3.transfers).toBe(1);

    const dash = buildDashboard(db, '2026-11-24');
    expect(dash.liquidity_cents).toBe(100000 - 4520); // il giroconto non cambia la liquidità totale
    expect(dash.months.at(-1)).toMatchObject({ month: '2026-11', expense_cents: 4520, income_cents: 0 });
    expect(dash.uncategorized).toBe(0);
    expect(exportTransactionsCsv(db)).toContain('-45,20');

    // annulla import
    repo.undoImport(db, s3.batchId);
    expect(repo.listTransactions(db, { accountId: conto }).every((t) => !t.is_transfer)).toBe(true);

    // riapertura da file esportato
    const reopened = Db.create(SQL, db.export());
    expect(repo.listAccounts(reopened)).toHaveLength(2);
    expect(repo.listTransactions(reopened)).toHaveLength(2);
  });

  it('impara dalle categorie assegnate a mano', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Conto', kind: 'conto' });
    const farmacia = repo.categoryOptions(repo.listCategories(db)).find((c) => c.label === 'Salute › Farmacia')!;
    const id = repo.addTransaction(db, { account_id: a, date: '2026-11-01', amount_cents: -1200, description: 'POS FARMACIA CENTRALE 0001', category_id: null });
    repo.setCategory(db, id, farmacia.id);
    const grid = parseCsvText('Data;Descrizione;Importo\n20/11/2026;POS FARMACIA CENTRALE 0099;-8,00\n');
    repo.importRows(db, a, applyMapping(grid, detectMapping(grid)!).rows, 'f.csv');
    const t = repo.listTransactions(db, { month: '2026-11' }).find((x) => x.date === '2026-11-20')!;
    expect(t.category_id).toBe(farmacia.id);
    expect(t.category_source).toBe('storico');
  });
});

describe('cifratura', () => {
  it('cifra e decifra con il PIN giusto, rifiuta quello sbagliato', async () => {
    const vk = await deriveKey('123456', undefined, 1000);
    const blob = await encrypt(vk, new TextEncoder().encode('dati segreti'));
    const { plain } = await decryptWithPin('123456', blob);
    expect(new TextDecoder().decode(plain)).toBe('dati segreti');
    await expect(decryptWithPin('000000', blob)).rejects.toBeInstanceOf(WrongPinError);
    await expect(decryptWithPin('123456', new Uint8Array(10))).rejects.toBeInstanceOf(NotAVaultError);
  });
});
