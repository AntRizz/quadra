// 1.14: giroconto rapido (due conti toccati in alto + il +). Solo dati inventati.
import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import { transferPair } from '../src/ui/Selection';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

const bal = (db: Db, id: number) => repo.listAccounts(db, true).find((a) => a.id === id)!.balance_cents;

function setup() {
  const db = Db.create(SQL);
  const a = repo.createAccount(db, { name: 'Conto A prova', kind: 'conto', opening_balance_cents: 50000 });
  const b = repo.createAccount(db, { name: 'Carta B prova', kind: 'conto', opening_balance_cents: 10000 });
  return { db, a, b };
}

describe('giroconto rapido', () => {
  it('sposta i soldi dal primo al secondo conto, collegati e fuori da entrate/uscite', () => {
    const { db, a, b } = setup();
    const [outId, inId] = repo.addTransfer(db, { from: a, to: b, amount_cents: 2550, date: '2026-12-10' });
    expect(bal(db, a)).toBe(50000 - 2550);
    expect(bal(db, b)).toBe(10000 + 2550);
    const rows = db.all<{ id: number; is_transfer: number; transfer_peer_id: number; category_id: number | null; description: string }>('SELECT id, is_transfer, transfer_peer_id, category_id, description FROM transactions ORDER BY id');
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.id === outId)).toMatchObject({ is_transfer: 1, transfer_peer_id: inId, category_id: null, description: 'Giroconto' });
    expect(rows.find((r) => r.id === inId)).toMatchObject({ is_transfer: 1, transfer_peer_id: outId });
  });

  it('direzione invertita e descrizione scelta', () => {
    const { db, a, b } = setup();
    repo.addTransfer(db, { from: b, to: a, amount_cents: 1000, date: '2026-12-10', description: 'Ricarica prova' });
    expect(bal(db, a)).toBe(51000);
    expect(bal(db, b)).toBe(9000);
    expect(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM transactions WHERE description = 'Ricarica prova'")!.n).toBe(2);
  });

  it('rifiuta stesso conto, importo zero, data sbagliata e valute diverse senza scrivere niente', () => {
    const { db, a, b } = setup();
    const usd = repo.createAccount(db, { name: 'Conto USD prova', kind: 'conto', opening_balance_cents: 0, currency: 'USD' });
    expect(() => repo.addTransfer(db, { from: a, to: a, amount_cents: 100, date: '2026-12-10' })).toThrow(repo.TransferError);
    expect(() => repo.addTransfer(db, { from: a, to: b, amount_cents: 0, date: '2026-12-10' })).toThrow(repo.TransferError);
    expect(() => repo.addTransfer(db, { from: a, to: b, amount_cents: 100, date: '10/12/2026' })).toThrow(repo.TransferError);
    expect(() => repo.addTransfer(db, { from: a, to: usd, amount_cents: 100, date: '2026-12-10' })).toThrow(/valute diverse/);
    expect(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM transactions')!.n).toBe(0);
  });

  it('coppia per il +: solo due conti, nell\'ordine toccato, stessa valuta', () => {
    const { db, a, b } = setup();
    const c = repo.createAccount(db, { name: 'Contanti prova', kind: 'contanti', opening_balance_cents: 0 });
    const usd = repo.createAccount(db, { name: 'Conto USD prova', kind: 'conto', opening_balance_cents: 0, currency: 'USD' });
    expect(transferPair(db, [b, a])).toEqual([b, a]);
    expect(transferPair(db, [a])).toBeNull();
    expect(transferPair(db, [a, b, c])).toBeNull();
    expect(transferPair(db, null)).toBeNull();
    expect(transferPair(db, [a, usd])).toBeNull();
  });

  it('eliminare una metà scollega l\'altra', () => {
    const { db, a, b } = setup();
    const [outId, inId] = repo.addTransfer(db, { from: a, to: b, amount_cents: 500, date: '2026-12-10' });
    repo.deleteTransaction(db, outId);
    expect(db.get<{ p: number | null; t: number }>('SELECT transfer_peer_id AS p, is_transfer AS t FROM transactions WHERE id = ?', [inId])).toEqual({ p: null, t: 0 });
  });
});

describe('etichette sui giroconti', () => {
  it('le etichette vanno su tutte e due le metà', async () => {
    const extras = await import('../src/domain/extras');
    const { db, a, b } = setup();
    const pac = extras.ensureTag(db, "Piano d'accumulo");
    const [outId, inId] = repo.addTransfer(db, { from: a, to: b, amount_cents: 10000, date: '2026-12-10', tag_ids: [pac, pac] });
    expect(extras.tagIdsOf(db, outId)).toEqual([pac]);
    expect(extras.tagIdsOf(db, inId)).toEqual([pac]);
    expect(extras.TRANSFER_TAGS).toContain('Conto deposito');
  });
});
