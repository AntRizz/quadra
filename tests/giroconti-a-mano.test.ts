import { beforeAll, describe, expect, it } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as x from '../src/domain/extras';
import { savingsByTarget } from '../src/domain/flows';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

// dati inventati: nessuna cifra reale
function setup() {
  const db = Db.create(SQL);
  repo.upgradeData(db);
  const banca = repo.createAccount(db, { name: 'Banca', kind: 'conto', opening_balance_cents: 100000 });
  const carta = repo.createAccount(db, { name: 'Carta', kind: 'prepagata', opening_balance_cents: 0 });
  const broker = repo.createAccount(db, { name: 'Broker', kind: 'investimenti', opening_balance_cents: 0 });
  const deposito = repo.createAccount(db, { name: 'Deposito', kind: 'risparmio', opening_balance_cents: 0 });
  const add = (account_id: number, date: string, cents: number, description: string) =>
    repo.addTransaction(db, { account_id, date, amount_cents: cents, description, category_id: null, notes: null });
  const peer = (id: number) => db.get<{ p: number | null }>('SELECT transfer_peer_id AS p FROM transactions WHERE id = ?', [id])!.p;
  return { db, banca, carta, broker, deposito, add, peer };
}

describe('giroconti scritti a mano una metà alla volta', () => {
  it('segnando la seconda metà le due si collegano', () => {
    const { db, banca, carta, add, peer } = setup();
    const out = add(banca, '2026-11-10', -5000, 'Ricarica');
    repo.markTransfer(db, out, true);
    expect(peer(out)).toBeNull(); // l'altra metà non c'è ancora
    const inn = add(carta, '2026-11-11', 5000, 'Ricarica');
    repo.markTransfer(db, inn, true);
    expect(peer(out)).toBe(inn);
    expect(peer(inn)).toBe(out);
  });

  it('non collega metà lontane, dello stesso conto o di importo diverso', () => {
    const { db, banca, carta, add, peer } = setup();
    const a = add(banca, '2026-11-01', -5000, 'Giroconto');
    const b = add(carta, '2026-11-08', 5000, 'Giroconto');
    const c = add(banca, '2026-11-01', 5000, 'Giroconto');
    const d = add(carta, '2026-11-01', 4900, 'Giroconto');
    for (const id of [a, b, c, d]) repo.markTransfer(db, id, true);
    for (const id of [a, b, c, d]) expect(peer(id)).toBeNull();
  });

  it('due versamenti uguali lo stesso giorno: ognuno con la metà scritta subito dopo, etichette su entrambe', () => {
    const { db, banca, broker, deposito, add, peer } = setup();
    const pac = x.ensureTag(db, "Piano d'accumulo");
    const dep = x.ensureTag(db, 'Deposito');
    const o1 = add(banca, '2026-11-15', -20000, 'Conto investimenti');
    const i1 = add(broker, '2026-11-15', 20000, 'Versamento');
    const o2 = add(banca, '2026-11-15', -20000, 'Deposito');
    const i2 = add(deposito, '2026-11-15', 20000, 'Deposito');
    x.setTxTags(db, i1, [pac]);
    x.setTxTags(db, i2, [dep]);
    // come in un archivio vecchio: segnate giroconto ma senza collegamento
    for (const id of [o1, i1, o2, i2]) db.run('UPDATE transactions SET is_transfer = 1 WHERE id = ?', [id]);
    expect(savingsByTarget(db, { from: '2026-11-01', to: '2026-11-30' })).toEqual([]);

    db.setMeta('data_version', '6');
    expect(repo.upgradeData(db)).toBe(true); // sistemazione una tantum
    expect([peer(o1), peer(o2)]).toEqual([i1, i2]);
    expect(x.tagIdsOf(db, o1)).toEqual([pac]);
    expect(x.tagIdsOf(db, o2)).toEqual([dep]);
    const sav = savingsByTarget(db, { from: '2026-11-01', to: '2026-11-30' });
    expect(sav.reduce((s, r) => s + r.cents, 0)).toBe(40000);
  });

  it('i movimenti di prestiti e crediti (con riferimento) restano fuori', () => {
    const { db, banca, carta, add, peer } = setup();
    const a = add(banca, '2026-11-10', -3000, 'Prestito');
    const b = add(carta, '2026-11-10', 3000, 'Giroconto');
    db.run("UPDATE transactions SET is_transfer = 1, plan_ref = 'p:1:o' WHERE id = ?", [a]);
    repo.markTransfer(db, b, true);
    expect([peer(a), peer(b)]).toEqual([null, null]);
  });
});
