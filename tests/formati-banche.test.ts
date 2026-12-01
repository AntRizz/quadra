// Formati reali di banche italiane, ricostruiti con dati inventati (nessun dato vero).
import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { applyMapping, detectMapping, fileBalance, refineMapping, type Grid } from '../src/import/mapping';
import { findTransferPairs } from '../src/domain/transfers';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

const read = (g: Grid) => {
  const m = refineMapping(g, detectMapping(g)!);
  const p = applyMapping(g, m);
  return { m, p, bal: fileBalance(g, m, p.rows) };
};

// Satispay "Export_Report": Amount = totale pagato, Balance = parte dal saldo, il resto buoni pasto.
const SATISPAY: Grid = [
  ['Date', 'Name', 'Description', 'Amount', 'Type', 'Status', 'Balance', 'Meal Vouchers', 'Balance after transaction', 'ID'],
  [45690.5, 'Savings', null, 1.5, '🛡️ Savings Withdrawal', '✅ Approved', 1.5, null, 9.5, 'id6'],
  [45690.4, 'Bar Centrale', null, -2, '🏬 to a Store', '✅ Approved', -2, null, 8, 'id5'],
  [45690.3, 'Pizzeria Uno', null, -24, '🏬 to a Store', '✅ Approved', null, -24, null, 'id4'],
  [45690.2, 'Supermercato', null, -30.5, '🏬 to a Store', '✅ Approved', -6.5, -24, 10, 'id3'],
  [45690.1, 'Negozio', null, -99, '🏬 to a Store', '❌ Canceled', -99, null, null, 'id2'],
  [45690.05, 'Savings', null, -1.5, '🛡️ Savings Deposit', '✅ Approved', -1.5, null, 16.5, 'id1b'],
  [45690.0, 'Satispay Top-up', null, 18, '🏦 From Bank', '✅ Approved', 18, null, 18, 'id1'],
];

describe('Satispay', () => {
  it('usa la parte pagata dal saldo, salta i soli buoni pasto e legge il saldo dopo il movimento', () => {
    const { m, p, bal } = read(SATISPAY);
    expect(m.amount).toBe(6);
    expect(m.balance).toBe(8);
    expect(p.rows.map((r) => r.amount_cents)).toEqual([150, -200, -650, -150, 1800]);
    expect(p.skipped.map((s) => s.reason)).toEqual(['pagato solo con buoni pasto: il saldo non cambia', 'stato "❌ Canceled"']);
    expect(p.rows.filter((r) => r.transfer).map((r) => r.amount_cents)).toEqual([150, -150, 1800]);
    expect(bal).toEqual({ date: '2025-02-02', balance_cents: 950 });
    expect(p.rows.reduce((s, r) => s + r.amount_cents, 0)).toBe(950);
  });

  it('salvadanaio e ricariche dalla banca non sono né entrate né uscite', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Satispay', kind: 'pagamenti' });
    const { p, bal } = read(SATISPAY);
    repo.importRows(db, a, p.rows, 's.xlsx', bal);
    const tr = db.all<{ amount_cents: number }>('SELECT amount_cents FROM transactions WHERE is_transfer = 1 ORDER BY amount_cents');
    expect(tr.map((t) => t.amount_cents)).toEqual([-150, 150, 1800]);
    expect(repo.balanceAt(db, a, '2025-12-31')).toBe(950);
  });
});

// BancoPosta "ListaMovimenti": il saldo è scritto sopra l'intestazione, Addebiti e Accrediti separati.
const BANCOPOSTA: Grid = [
  [],
  ['da: (gg/mm/aaaa): 01/10/2026'],
  ['a: (gg/mm/aaaa): 31/10/2026'],
  [],
  ['Conto BancoPosta n.: 000000000000'],
  ['Intestato a: ROSSI MARIO'],
  ['Saldo al: 31/10/2026'],
  ['Saldo contabile: +1.050,25 Euro'],
  ['Saldo disponibile: +1.000,00 Euro'],
  [],
  ['Data Contabile', 'Data Valuta', 'Addebiti (euro)', 'Accrediti (euro)', 'Descrizione operazioni'],
  [new Date('2026-10-20'), new Date('2026-10-20'), 2, null, 'CANONE CONTO Relativo a Settembre 2026'],
  [new Date('2026-10-20'), new Date('2026-10-20'), null, 2, 'CASHBACK SCONTI CANONE CONTO'],
  [new Date('2026-10-15'), new Date('2026-10-15'), null, 1500, 'STIPENDIO/PENSIONE Da DITTA ESEMPIO SRL'],
  [new Date('2026-10-02'), new Date('2026-10-02'), 450.5, null, 'BONIFICO SEPA A AFFITTI ESEMPIO'],
];

describe('BancoPosta', () => {
  it('legge il saldo contabile sopra l\'intestazione e allinea il conto', () => {
    const { p, bal } = read(BANCOPOSTA);
    expect(p.rows).toHaveLength(4);
    expect(bal).toEqual({ date: '2026-10-31', balance_cents: 105025 });
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'BancoPosta', kind: 'conto' });
    const s = repo.importRows(db, a, p.rows, 'ListaMovimenti.xlsx', bal);
    expect(s.balance).toMatchObject({ file_cents: 105025, app_cents: 104950, adjusted_cents: 105025 - 104950 });
    expect(repo.balanceAt(db, a, '2026-10-31')).toBe(105025);
  });
});

// Poste "Lista operazioni" dei bonifici e postagiro disposti: importi senza segno, tutti pagamenti fatti.
const POSTE_DISPOSTI: Grid = [
  [], ['Dal: 01/01/2026'], ['Al: 31/10/2026'], [],
  ['Data', 'Importo (euro)', 'Descrizione Operazione'],
  ['24/08/2026', '200,00', 'Postagiro online a favore di Mario Rossi Codice riferimento X1'],
  ['07/04/2026', '1.100,00', 'Bonifico SEPA a favore di Luca Bianchi Codice riferimento X2'],
  ['15/03/2026', '100,00', 'Bonifico Istantaneo a favore di Mario Rossi Codice riferimento X3'],
];

describe('Poste, bonifici disposti', () => {
  it('importi positivi ma tutti "a favore di": li legge come uscite', () => {
    const { m, p } = read(POSTE_DISPOSTI);
    expect(m.invertSign).toBe(true);
    expect(p.rows.map((r) => r.amount_cents)).toEqual([-20000, -110000, -10000]);
  });
  it('una lista normale con soli accrediti positivi non viene invertita', () => {
    const g: Grid = [['Data', 'Importo', 'Descrizione'], ['01/10/2026', '10,00', 'Bonifico da Luca'], ['02/10/2026', '20,00', 'Rimborso'], ['03/10/2026', '30,00', 'Accredito stipendio']];
    expect(read(g).m.invertSign).toBe(false);
  });
});

// BBVA "Movimenti": prima colonna vuota, beneficiario "-\n-" quando manca, importi "-6 EUR".
const BBVA: Grid = [
  [], [],
  [null, null, 'Movimenti'],
  [null, null, 'Data di generazione del rapporto: 27/11/2026'],
  [null, 'Data valuta', 'Data', 'Causale', 'Movimento', 'Beneficiario', 'Importo'],
  [null, '22/11/2026', '23/11/2026', 'Autostrada esempio', 'Pagamento con carta', '-\n-', '-6 EUR'],
  [null, '20/11/2026', '20/11/2026', 'Bonifico eseguito', '', 'Broker Esempio SIM\nIT00X0000000000000000000000', '-467.5 EUR'],
  [null, '01/11/2026', '04/11/2026', 'Liquidazione interessi-commissioni-spese', '', '-\n-', '0.8 EUR'],
];

describe('BBVA', () => {
  it('toglie i segnaposto "-" dalla descrizione e legge gli importi con EUR', () => {
    const { p } = read(BBVA);
    expect(p.rows.map((r) => [r.date, r.amount_cents, r.description])).toEqual([
      ['2026-11-23', -600, 'Autostrada esempio'],
      ['2026-11-20', -46750, 'Broker Esempio SIM IT00X0000000000000000000000 · Bonifico eseguito'],
      ['2026-11-04', 80, 'Liquidazione interessi-commissioni-spese'],
    ]);
  });
});

describe('saldo allineato in qualunque ordine di import', () => {
  const csv = (rows: [string, number, number][]): Grid => [['Date', 'Description', 'Amount', 'Balance'], ...rows.map(([d, a, b]) => [d, 'Spesa', a, b])];
  const nuovo = csv([['2026-10-01', -10, 90], ['2026-10-02', -20, 70]]);
  const vecchio = csv([['2026-09-01', 100, 100], ['2026-09-15', 5, 105]]);

  it('prima il file nuovo, poi il vecchio: il saldo finale resta quello del file più recente', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Conto', kind: 'conto' });
    for (const g of [nuovo, vecchio]) {
      const { p, bal } = read(g);
      repo.importRows(db, a, p.rows, 'x.csv', bal);
    }
    expect(repo.balanceAt(db, a, '2026-12-31')).toBe(7000);
    const { p } = read(vecchio);
    // il file vecchio ha 105 a metà settembre, ma tra i due file mancano 15 € di movimenti: lo si dice
    const s = repo.importRows(db, repo.createAccount(db, { name: 'Altro', kind: 'conto' }), p.rows, 'y.csv', { date: '2026-09-15', balance_cents: 10500 });
    expect(s.balance).toMatchObject({ after_cents: 10500, aligned_to: '2026-09-15' });
  });

  it('un file senza saldo importato dopo non sposta il saldo noto', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Conto', kind: 'conto' });
    const n = read(nuovo);
    repo.importRows(db, a, n.p.rows, 'n.csv', n.bal);
    const old = applyMapping(vecchio, { ...detectMapping(vecchio)!, balance: null }).rows;
    repo.importRows(db, a, old, 'o.csv', null);
    expect(repo.balanceAt(db, a, '2026-12-31')).toBe(7000);
  });

  it('il saldo letto nella banca resta il punto fermo; annullarlo torna al file', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Conto', kind: 'conto' });
    const n = read(nuovo);
    repo.importRows(db, a, n.p.rows, 'n.csv', n.bal);
    expect(repo.setBalanceOn(db, a, '2026-11-27', 12345)).toBe(12345 - 7000);
    expect(repo.balanceAt(db, a, '2026-11-27')).toBe(12345);
    const v = read(vecchio);
    repo.importRows(db, a, v.p.rows, 'v.csv', v.bal);
    expect(repo.balanceAt(db, a, '2026-11-27')).toBe(12345);
    const manual = db.get<{ id: number }>("SELECT id FROM import_batches WHERE file_name = 'Saldo inserito a mano'")!;
    repo.undoImport(db, manual.id);
    expect(repo.balanceAt(db, a, '2026-11-27')).toBe(7000);
  });
});

describe('giroconti', () => {
  const t = (id: number, account_id: number, date: string, amount_cents: number, description: string) => ({ id, account_id, date, amount_cents, description, is_transfer: 0 });
  it('cashback del canone e un pagamento con carta dello stesso importo non sono un giroconto', () => {
    expect(findTransferPairs([t(1, 1, '2026-09-16', -200, 'Bar Esempio')], [t(2, 2, '2026-09-17', 200, 'CASHBACK SCONTI CANONE CONTO')])).toEqual([]);
  });
  it('piccoli importi uguali senza indizi non si abbinano', () => {
    expect(findTransferPairs([t(1, 1, '2026-09-16', -500, 'Tabaccheria')], [t(2, 2, '2026-09-16', 500, 'Luca B.')])).toEqual([]);
  });
  it('le ricariche Revolut in inglese da una propria carta sono giroconti', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Revolut', kind: 'prepagata' });
    const g: Grid = [['Completed Date', 'Description', 'Amount'], ['2026-11-01', 'Google Pay top-up by *1234', '50.00'], ['2026-11-02', 'Top-up by *1234', '20.00'], ['2026-11-03', 'Payment from Luca Bianchi', '30.00']];
    repo.importRows(db, a, read(g).p.rows, 'r.csv');
    expect(db.all<{ is_transfer: number }>('SELECT is_transfer FROM transactions ORDER BY date').map((r) => r.is_transfer)).toEqual([1, 1, 0]);
  });
});
