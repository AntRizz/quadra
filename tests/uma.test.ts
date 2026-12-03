import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import { addPurchase, setAssigned, umaStatus } from '../src/domain/uma';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

describe('gasolio agricolo UMA', () => {
  it('litri assegnati, prelevati, rimasti e prezzo medio', () => {
    const db = Db.create(SQL);
    setAssigned(db, 2026, 3000);
    addPurchase(db, { date: '2026-03-10', liters: 1000, amount_cents: 110000 });
    addPurchase(db, { date: '2026-07-02', liters: 1500, amount_cents: 157500 });
    expect(umaStatus(db, 2026)).toEqual({ assigned_l: 3000, used_l: 2500, left_l: 500, avg_price_cents: 107, over: false });
    addPurchase(db, { date: '2026-10-01', liters: 800, amount_cents: null });
    expect(umaStatus(db, 2026).over).toBe(true);
    expect(umaStatus(db, 2027).used_l).toBe(0);
  });
});
