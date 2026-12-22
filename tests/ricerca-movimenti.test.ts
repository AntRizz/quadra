// Ricerca nei Movimenti: parole, accenti, importi, etichette. Solo dati inventati.
import { beforeAll, describe, expect, it } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as extras from '../src/domain/extras';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

function setup() {
  const db = Db.create(SQL);
  const a = repo.createAccount(db, { name: 'Conto prova', kind: 'conto', opening_balance_cents: 0 });
  const b = repo.createAccount(db, { name: 'Carta prova', kind: 'conto', opening_balance_cents: 0 });
  const group = repo.createCategory(db, 'Gruppo Inventato', null, 'uscita');
  const cat = repo.createCategory(db, 'Merende', group, 'uscita');
  const add = (account_id: number, date: string, amount_cents: number, description: string, category_id: number | null = null, notes: string | null = null) =>
    repo.addTransaction(db, { account_id, date, amount_cents, description, category_id, notes });
  const bar = add(a, '2026-10-01', -4250, 'CAFFÈ Centrale Roma', cat, 'colazione con Lucia');
  add(b, '2026-11-02', 4299, 'Rimborso 100% garantito');
  add(a, '2026-12-03', -123456, 'Mobile_nuovo');
  add(a, '2026-12-04', -500, 'Parcheggio Roma');
  const find = (search: string, f: repo.TxFilter = {}) => repo.listTransactions(db, { ...f, search }).map((t) => t.description);
  return { db, a, bar, find };
}

describe('ricerca nei movimenti', () => {
  it('ignora maiuscole e accenti, da tutte e due le parti', () => {
    const { find } = setup();
    for (const q of ['caffe', 'caffè', 'CAFFÈ', 'Caffé']) expect(find(q)).toEqual(['CAFFÈ Centrale Roma']);
  });

  it('più parole: ci devono essere tutte, in qualsiasi ordine e campo', () => {
    const { find } = setup();
    expect(find('roma centrale')).toEqual(['CAFFÈ Centrale Roma']);
    expect(find('lucia caffe')).toEqual(['CAFFÈ Centrale Roma']);
    expect(find('roma')).toHaveLength(2);
    expect(find('roma mobile')).toEqual([]);
  });

  it('cerca anche in categoria, gruppo ed etichette', () => {
    const { db, bar, find } = setup();
    expect(find('merende')).toEqual(['CAFFÈ Centrale Roma']);
    expect(find('inventato')).toEqual(['CAFFÈ Centrale Roma']);
    db.run('INSERT INTO tags (name) VALUES (?)', ['Vacanza']);
    extras.addTagToMany(db, [bar], extras.listTags(db).find((t) => t.name === 'Vacanza')!.id);
    expect(find('vacanza')).toEqual(['CAFFÈ Centrale Roma']);
  });

  it('un numero vale come importo, entrata o uscita', () => {
    const { find } = setup();
    expect(find('42')).toHaveLength(2);
    expect(find('42,5')).toEqual(['CAFFÈ Centrale Roma']);
    expect(find('42.50 €')).toEqual(['CAFFÈ Centrale Roma']);
    expect(find('-42,99')).toEqual(['Rimborso 100% garantito']);
    expect(find('1.234,56')).toEqual(['Mobile_nuovo']);
    expect(find('1234')).toEqual(['Mobile_nuovo']);
    expect(find('43')).toEqual([]);
  });

  it('% e _ sono caratteri normali; vuota non filtra', () => {
    const { find } = setup();
    expect(find('100%')).toEqual(['Rimborso 100% garantito']);
    expect(find('_')).toEqual(['Mobile_nuovo']);
    expect(find('  ')).toHaveLength(4);
  });

  it('si somma agli altri filtri', () => {
    const { a, find } = setup();
    expect(find('42', { accountIds: [a] })).toEqual(['CAFFÈ Centrale Roma']);
    expect(find('roma', { from: '2026-12-01' })).toEqual(['Parcheggio Roma']);
  });
});
