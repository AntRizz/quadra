// 1.13.0: abbonamenti e scadenze riconosciuti all'import con tolleranza su importo e data,
// nomi simili e domanda "Sono indeciso" quando l'app non è sicura. Solo dati inventati.
import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as plan from '../src/domain/planRepo';
import * as subs from '../src/domain/subscriptions';
import * as m from '../src/domain/matching';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

type R = [date: string, cents: number, description: string];

function setup() {
  const db = Db.create(SQL);
  const a = repo.createAccount(db, { name: 'Conto Esempio', kind: 'conto', opening_balance_cents: 100000, opening_date: '2026-01-01' });
  const sub = (title: string, cents: number, due: string) =>
    subs.saveManualSubscription(db, { title, amount_cents: cents, recurrence: 'mensile', account_id: a, due_date: due });
  const imp = (rows: R[]) => {
    const s = repo.importRows(db, a, rows.map(([date, amount_cents, description], i) => ({ date, amount_cents, description, currency: 'EUR', import_hash: `h${i}${date}${amount_cents}${description}`, sourceRow: i })), 'esempio.csv');
    const ids = db.all<{ id: number }>('SELECT id FROM transactions WHERE import_batch_id = ?', [s.batchId]).map((r) => r.id);
    return plan.matchPlans(db, ids);
  };
  const ref = (description: string) => db.get<{ plan_ref: string | null }>('SELECT plan_ref FROM transactions WHERE description = ?', [description])?.plan_ref ?? null;
  const rem = (id: number) => db.get<{ due_date: string; amount_cents: number; sub_key: string | null }>('SELECT due_date, amount_cents, sub_key FROM reminders WHERE id = ?', [id])!;
  const txId = (description: string) => db.get<{ id: number }>('SELECT id FROM transactions WHERE description = ?', [description])!.id;
  return { db, a, sub, imp, ref, rem, txId };
}

describe('nomi simili', () => {
  it('riconosce lo stesso esercente scritto in modi diversi', () => {
    expect(m.nameSimilarity('Abbonamento Esempio AI', 'ESEMPIOAI* SUBSCRIPTION')).toBe('forte');
    expect(m.nameSimilarity('Streamflix', 'PAGAMENTO POS STREAMFLIX.COM 1234')).toBe('forte');
    expect(m.nameSimilarity('Streamflix', 'STRAEMFLIX')).toBe('forte'); // lettere scambiate
    expect(m.nameSimilarity('Musica Plus', 'MUSICAPLUS AB')).toBe('forte');
    expect(m.nameSimilarity('Streamflix', 'RISTORANTE ESEMPIO')).toBe('nessuna');
    // parole generiche non bastano
    expect(m.nameSimilarity('Abbonamento palestra', 'ABBONAMENTO RIVISTA')).toBe('nessuna');
  });
});

describe('abbonamento a mano ↔ estratto conto', () => {
  it('22 € scritti a mano, 21,97 € addebitati con nome diverso ma simile: abbinato da solo', () => {
    const { imp, sub, ref, rem } = setup();
    const id = sub('Esempio AI', 2200, '2026-11-15');
    expect(imp([['2026-11-15', -2197, 'ESEMPIOAI* SUBSCRIPTION']])).toEqual({ reminders: 1, installments: 0, doubts: 0 });
    expect(ref('ESEMPIOAI* SUBSCRIPTION')).toBe(`r:${id}:2026-11-15`);
    expect(rem(id).due_date).toBe('2026-12-15');
  });

  it('una cena da 22 € lo stesso giorno non viene scambiata per l’abbonamento', () => {
    const { imp, sub, ref } = setup();
    sub('Esempio AI', 2200, '2026-11-15');
    imp([['2026-11-14', -2200, 'TRATTORIA DEL PORTO'], ['2026-11-16', -2197, 'ESEMPIO AI']]);
    expect(ref('TRATTORIA DEL PORTO')).toBeNull();
    expect(ref('ESEMPIO AI')).not.toBeNull();
  });

  it('due abbonamenti dello stesso prezzo: ognuno prende il suo', () => {
    const { imp, sub, ref } = setup();
    const x = sub('Esempio AI', 2200, '2026-11-15');
    const y = sub('Streamflix', 2200, '2026-11-16');
    imp([['2026-11-15', -2197, 'STREAMFLIX'], ['2026-11-16', -2200, 'ESEMPIO AI']]);
    expect(ref('STREAMFLIX')).toBe(`r:${y}:2026-11-16`);
    expect(ref('ESEMPIO AI')).toBe(`r:${x}:2026-11-15`);
  });

  it('importo giusto ma nome diverso: non decide, chiede', () => {
    const { db, imp, sub, ref } = setup();
    const id = sub('Esempio AI', 2200, '2026-11-15');
    expect(imp([['2026-11-15', -2197, 'PAGAMENTO DIGITALE XYZ']]).doubts).toBe(1);
    expect(ref('PAGAMENTO DIGITALE XYZ')).toBeNull();
    const d = m.listDoubts(db);
    expect(d).toHaveLength(1);
    expect(d[0].reminder_id).toBe(id);
    expect(d[0].reason).toContain('nome è diverso');
  });

  it('prezzo aumentato (22 → 24 €): chiede, e se confermi aggiorna il prezzo e impara il nome', () => {
    const { db, imp, sub, ref, rem, txId } = setup();
    const id = sub('Esempio AI', 2200, '2026-11-15');
    expect(imp([['2026-11-15', -2400, 'ESEMPIO AI']]).doubts).toBe(1);
    expect(m.listDoubts(db)[0].reason).toContain('importo');
    m.confirmDoubt(db, txId('ESEMPIO AI'), id);
    expect(ref('ESEMPIO AI')).toBe(`r:${id}:2026-11-15`);
    expect(rem(id)).toMatchObject({ due_date: '2026-12-15', amount_cents: -2400, sub_key: 'esempio ai' });
    expect(m.listDoubts(db)).toHaveLength(0);
  });

  it('addebito 12 giorni dopo: chiede invece di ignorarlo', () => {
    const { db, imp, sub } = setup();
    sub('Esempio AI', 2200, '2026-11-15');
    expect(imp([['2026-11-27', -2197, 'ESEMPIO AI']]).doubts).toBe(1);
    expect(m.listDoubts(db)[0].reason).toContain('data');
  });

  it('“No, non è questo” non viene più chiesto', () => {
    const { db, imp, sub, txId } = setup();
    const id = sub('Esempio AI', 2200, '2026-11-15');
    imp([['2026-11-15', -2197, 'PAGAMENTO DIGITALE XYZ']]);
    const t = txId('PAGAMENTO DIGITALE XYZ');
    m.rejectDoubt(db, t, id);
    expect(m.listDoubts(db)).toHaveLength(0);
    expect(plan.matchPlans(db, [t]).doubts).toBe(0);
  });

  it('dopo la conferma il mese dopo lo riconosce da solo', () => {
    const { db, imp, sub, ref, txId } = setup();
    const id = sub('Abbonamento', 2200, '2026-11-15'); // nome generico: all'inizio non basta
    imp([['2026-11-15', -2197, 'PAGAMENTO DIGITALE XYZ']]);
    m.confirmDoubt(db, txId('PAGAMENTO DIGITALE XYZ'), id);
    expect(imp([['2026-12-15', -2197, 'PAGAMENTO DIGITALE XYZ ']]).reminders).toBe(1);
    expect(ref('PAGAMENTO DIGITALE XYZ ')).toBe(`r:${id}:2026-12-15`);
  });

  it('un movimento lontano per importo e con nome diverso non genera domande', () => {
    const { imp, sub } = setup();
    sub('Esempio AI', 2200, '2026-11-15');
    expect(imp([['2026-11-15', -9000, 'SUPERMERCATO ESEMPIO']])).toEqual({ reminders: 0, installments: 0, doubts: 0 });
  });
});

describe('scadenze generiche (bollette)', () => {
  it('nome diverso ma unico candidato: abbinata da sola come prima', () => {
    const { db, a, imp, ref } = setup();
    plan.saveReminder(db, { title: 'Luce', amount_cents: -8000, due_date: '2026-11-10', recurrence: 'bimestrale', category_id: null, account_id: a, notice_days: 3, notes: null });
    expect(imp([['2026-11-12', -8120, 'FORNITORE ENERGIA']]).reminders).toBe(1);
    expect(ref('FORNITORE ENERGIA')).not.toBeNull();
  });

  it('due candidati uguali e nessun addebito diretto: chiede quale dei due', () => {
    const { db, a, imp } = setup();
    plan.saveReminder(db, { title: 'Luce', amount_cents: -8000, due_date: '2026-11-10', recurrence: 'bimestrale', category_id: null, account_id: a, notice_days: 3, notes: null });
    expect(imp([['2026-11-12', -8120, 'FORNITORE ENERGIA'], ['2026-11-15', -8120, 'CENA ESEMPIO']]).doubts).toBe(2);
    expect(m.listDoubts(db)).toHaveLength(2);
  });

  it('confermare uno dei due toglie anche l’altro dubbio sulla stessa scadenza', () => {
    const { db, a, imp, txId } = setup();
    const id = plan.saveReminder(db, { title: 'Luce', amount_cents: -8000, due_date: '2026-11-10', recurrence: 'bimestrale', category_id: null, account_id: a, notice_days: 3, notes: null });
    imp([['2026-11-12', -8120, 'FORNITORE ENERGIA'], ['2026-11-15', -8120, 'CENA ESEMPIO']]);
    m.confirmDoubt(db, txId('FORNITORE ENERGIA'), id);
    expect(m.listDoubts(db)).toHaveLength(0);
  });
});
