import { beforeAll, describe, expect, it } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import { upgradeData, createAccount, addTransaction, listTransactions, linkTransfer, listCategories } from '../src/domain/repo';
import * as x from '../src/domain/extras';
import { alerts } from '../src/domain/planRepo';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

function setup() {
  const db = Db.create(SQL);
  upgradeData(db);
  const acc = createAccount(db, { name: 'Conto', kind: 'conto', opening_balance_cents: 0 });
  const add = (date: string, cents: number, description: string) => addTransaction(db, { account_id: acc, date, amount_cents: cents, description, category_id: null, notes: '' });
  return { db, acc, add };
}

describe('etichette', () => {
  it('crea senza doppioni, filtra i movimenti, conta e sopravvive alla cancellazione', () => {
    const { db, add } = setup();
    const a = add('2026-08-01', -5000, 'Benzina A1');
    const b = add('2026-08-02', -12000, 'Hotel Palermo');
    add('2026-08-03', -3000, 'Spesa');
    const viaggio = x.ensureTag(db, 'Viaggio Sicilia');
    expect(x.ensureTag(db, ' viaggio sicilia ')).toBe(viaggio);
    expect(x.addTagToMany(db, [a, b], viaggio)).toBe(2);
    expect(x.addTagToMany(db, [a], viaggio)).toBe(0);
    const rows = listTransactions(db, { tagId: viaggio });
    expect(rows.map((r) => r.id).sort()).toEqual([a, b].sort());
    expect(rows[0].tag_names).toBe('Viaggio Sicilia');
    expect(x.listTags(db)[0].count).toBe(2);
    x.archiveTag(db, viaggio);
    expect(x.listTags(db)).toHaveLength(0);
    expect(x.listTags(db, true)).toHaveLength(1);
    x.setTxTags(db, a, []);
    expect(x.tagIdsOf(db, a)).toEqual([]);
    x.deleteTag(db, viaggio);
    expect(listTransactions(db, {})).toHaveLength(3);
  });

  it('etichetta attiva: si spegne da sola se viene archiviata', () => {
    const { db } = setup();
    const t = x.ensureTag(db, 'Lavori casa');
    x.setActiveTag(db, t);
    expect(x.activeTag(db)).toBe(t);
    x.archiveTag(db, t);
    expect(x.activeTag(db)).toBeNull();
    x.setActiveTag(db, null);
    expect(x.activeTag(db)).toBeNull();
  });
});

describe('più movimenti insieme', () => {
  it('cambia categoria saltando i giroconti, elimina e scollega i giroconti', () => {
    const { db, add } = setup();
    const acc2 = createAccount(db, { name: 'Carta', kind: 'carta', opening_balance_cents: 0 });
    const a = add('2026-09-01', -2000, 'Bar');
    const out = add('2026-09-02', -10000, 'Ricarica carta');
    const inn = addTransaction(db, { account_id: acc2, date: '2026-09-02', amount_cents: 10000, description: 'Ricarica', category_id: null, notes: '' });
    linkTransfer(db, out, inn);
    const cat = listCategories(db).find((c) => c.parent_id != null)!.id;
    x.setCategoryMany(db, [a, out], cat);
    const rows = listTransactions(db, {});
    expect(rows.find((r) => r.id === a)!.category_id).toBe(cat);
    expect(rows.find((r) => r.id === out)!.category_id).toBeNull();
    x.deleteMany(db, [out]);
    const left = listTransactions(db, {});
    expect(left).toHaveLength(2);
    expect(left.find((r) => r.id === inn)!.transfer_peer_id).toBeNull();
  });
});

describe('filtri salvati', () => {
  it('salva e rilegge il filtro, tollera un JSON rovinato', () => {
    const { db } = setup();
    x.saveFilter(db, 'Auto 2026', { accountId: null, month: '', cat: 5, search: 'benzina', tagId: null });
    db.run("INSERT INTO saved_filters (name, filter) VALUES ('Rotto', '{no')");
    const list = x.listSavedFilters(db);
    expect(list.map((f) => f.name)).toEqual(['Auto 2026', 'Rotto']);
    expect(list[0].filter.search).toBe('benzina');
    expect(list[1].filter.cat).toBeNull();
  });
});

describe('garanzie', () => {
  it('24 mesi dalla data, elenco ordinato e avviso nell’ultimo mese', () => {
    const { db, add } = setup();
    expect(x.warrantyFrom('2025-01-15')).toBe('2027-01-14');
    const lav = add('2025-01-15', -45000, 'Lavatrice');
    const tel = add('2026-06-10', -30000, 'Telefono');
    const vecchio = add('2023-01-01', -9000, 'Frullatore');
    x.setWarranty(db, lav, x.warrantyFrom('2025-01-15'));
    x.setWarranty(db, tel, x.warrantyFrom('2026-06-10'));
    x.setWarranty(db, vecchio, x.warrantyFrom('2023-01-01'));
    const list = x.listWarranties(db, '2026-12-20');
    expect(list.map((w) => w.description)).toEqual(['Lavatrice', 'Telefono']);
    expect(list[0].days_left).toBe(25);
    expect(x.listWarranties(db, '2026-12-20', true)).toHaveLength(3);
    const al = alerts(db, '2026-12-20').filter((a) => a.text.includes('Garanzia'));
    expect(al).toHaveLength(1);
    expect(al[0].text).toContain('Lavatrice');
  });
});

describe('aggiornamento dell’archivio', () => {
  it('un archivio v14 passa a v15 senza perdere movimenti', () => {
    const { db, add } = setup();
    add('2026-01-01', -100, 'x');
    const again = Db.create(SQL, db.export());
    expect(Number(again.getMeta('schema_version'))).toBeGreaterThanOrEqual(15);
    expect(listTransactions(again, {})).toHaveLength(1);
  });
});
