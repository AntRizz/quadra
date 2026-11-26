import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as cp from '../src/domain/campaign';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

// solo dati inventati
const op = (o: Partial<cp.OpInput>): cp.OpInput => ({ field_id: 0, date: '2026-06-01', time: null, kind: 'trattamento', product: null, reg_number: null, target: null, dose: null, dose_unit: null, quantity: null, unit: null, area_ha: null, wait_days: null, operator: null, cost_cents: null, notes: null, ...o });

describe('quaderno di campagna', () => {
  it('carenza, resa per ettaro, registro', () => {
    const db = Db.create(SQL);
    const v = cp.saveField(db, { name: 'Vigna', crop: 'Vite', variety: 'Prova', area_ha: 2, cadastre: 'Fg 1 p.lla 2', notes: null });
    cp.saveOp(db, op({ field_id: v, date: '2026-08-20', time: '07:30', product: 'Prodotto X', reg_number: '12345', target: 'peronospora', dose: 2.5, dose_unit: 'kg/ha', wait_days: 21, cost_cents: 8000 }));
    cp.saveOp(db, op({ field_id: v, date: '2026-07-01', product: 'Prodotto Y' }));
    cp.saveOp(db, op({ field_id: v, date: '2026-09-20', kind: 'raccolta', quantity: 180, unit: 'q', cost_cents: 12000 }));
    const b = cp.harvestBlocks(db, '2026-09-01');
    expect(b[0]).toMatchObject({ until: '2026-09-10', days_left: 9 });
    expect(cp.harvestBlocks(db, '2026-09-11')).toHaveLength(0);
    const [s] = cp.seasonSummary(db, 2026);
    expect([s.treatments, s.cost, s.cost_ha, s.incomplete]).toEqual([2, 20000, 10000, 1]);
    expect(s.yield_ha).toEqual([{ unit: 'q', quantity: 90 }]);
    const csv = cp.registerCsv(db, 2026);
    expect(csv.split('\r\n')[2]).toContain('2026-08-20;07:30;Vigna;Fg 1 p.lla 2;Vite;Prova;2;Prodotto X;12345;peronospora;2,5;kg/ha');
  });
});
