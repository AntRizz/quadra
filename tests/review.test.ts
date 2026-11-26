import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

// solo dati inventati
const row = (date: string, amount_cents: number, description: string, i: number) => ({ date, amount_cents, description, currency: 'EUR', import_hash: `h${i}`, sourceRow: i });

describe('coda Da rivedere', () => {
  it('senza categoria, proposte del dizionario e doppioni', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Conto', kind: 'conto', opening_balance_cents: 0 });
    repo.addTransaction(db, { account_id: a, date: '2026-10-02', amount_cents: -4590, description: 'Spesa a mano', category_id: null, notes: null });
    repo.importRows(db, a, [
      row('2026-10-01', -4590, 'POS SUPERMERCATO ESEMPIO', 1),
      row('2026-10-05', -1234, 'XYZ SCONOSCIUTO 998', 2),
    ], 'prova.csv');
    const list = repo.listTransactions(db, { review: true });
    const by = Object.fromEntries(list.map((t) => [t.description, t.review]));
    expect(by['POS SUPERMERCATO ESEMPIO']).toBe('doppione');
    expect(by['XYZ SCONOSCIUTO 998']).toBe('senza_categoria');
    expect(by['Spesa a mano']).toBeUndefined();
    const id = list.find((t) => t.review === 'senza_categoria')!.id;
    repo.setCategory(db, id, repo.listCategories(db)[1].id);
    expect(repo.reviewCount(db)).toBe(1);
    repo.confirmReview(db, list.map((t) => t.id));
    expect(repo.reviewCount(db)).toBe(0);
  });
});

import * as plan from '../src/domain/planRepo';
describe('budget con previsione', () => {
  it('semaforo dalla previsione a fine mese', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Conto', kind: 'conto', opening_balance_cents: 0 });
    const cat = repo.listCategories(db).find((c) => c.name === 'Spesa')!.id;
    for (const m of ['07', '08', '09']) repo.addTransaction(db, { account_id: a, date: `2026-${m}-10`, amount_cents: -60000, description: 'Spesa', category_id: cat, notes: null });
    repo.addTransaction(db, { account_id: a, date: '2026-10-05', amount_cents: -20000, description: 'Spesa', category_id: cat, notes: null });
    plan.setBudget(db, cat, 50000);
    const [b] = plan.budgetForecast(db, '2026-10', '2026-10-10');
    // 200 spesi + 600/30,44 al giorno per 21 giorni ≈ 614 > 500 + 10% → rosso già il 10 del mese
    expect(b.level).toBe('rosso');
    expect(Math.round(b.projected_cents / 100)).toBe(614);
  });
});

describe('regole sui movimenti vecchi', () => {
  it('cambia i non categorizzati e gli automatici, le scelte manuali solo se richiesto', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Conto', kind: 'conto', opening_balance_cents: 0 });
    const cats = repo.listCategories(db);
    const target = cats.find((c) => c.name === 'Spesa')!.id;
    const other = cats.find((c) => c.name === 'Carburante')!.id;
    repo.importRows(db, a, [row('2026-10-01', -5000, 'DISTRIBUTORE PROVA 1', 1), row('2026-10-20', -4000, 'DISTRIBUTORE PROVA 2', 2)], 'x.csv');
    const manual = repo.addTransaction(db, { account_id: a, date: '2026-10-25', amount_cents: -3000, description: 'Distributore prova', category_id: other, notes: null });
    const rid = repo.createRule(db, { match_type: 'contiene', pattern: 'distributore prova', category_id: target, direction: 'uscite' });
    const reach = repo.ruleReach(db, { ...db.get<any>('SELECT * FROM rules WHERE id = ?', [rid]) });
    expect([reach.ids_free.length, reach.ids_manual.length]).toEqual([2, 1]);
    expect(repo.applyRuleToExisting(db, rid)).toBe(2);
    expect(db.get<{ c: number }>('SELECT category_id AS c FROM transactions WHERE id = ?', [manual])!.c).toBe(other);
    expect(repo.applyRuleToExisting(db, rid, true)).toBe(1);
    expect(repo.reviewCount(db)).toBe(0);
  });
});
