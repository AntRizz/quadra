import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as extras from '../src/domain/extras';
import { flows, savingsByTarget, savingsOut } from '../src/domain/flows';

// solo cifre inventate
let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

function setup() {
  const db = Db.create(SQL);
  const conto = repo.createAccount(db, { name: 'Conto', kind: 'conto', opening_balance_cents: 100000 });
  const carta = repo.createAccount(db, { name: 'Carta', kind: 'prepagata', opening_balance_cents: 0 });
  const dep = repo.createAccount(db, { name: 'Deposito', kind: 'risparmio', opening_balance_cents: 0 });
  const cat = (label: string) => repo.listCategories(db).find((c) => c.name === label)!.id;
  const add = (date: string, cents: number, description: string, category: string) =>
    repo.addTransaction(db, { account_id: conto, date, amount_cents: cents, description, category_id: cat(category), notes: null });
  add('2026-11-27', 200000, 'Stipendio', 'Stipendio');
  add('2026-12-01', -65000, 'Affitto', 'Affitto');
  add('2026-12-03', -10000, 'Spesa', 'Spesa');
  return { db, conto, carta, dep };
}
const r = { from: '2026-11-17', to: '2026-12-16' };

describe('flussi del mese (Sankey)', () => {
  it('entrate a sinistra, spese, risparmio e resto a destra, i due lati pareggiano', () => {
    const { db, conto, carta, dep } = setup();
    repo.addTransfer(db, { from: conto, to: dep, amount_cents: 30000, date: '2026-12-05' }); // risparmio: conto non liquido
    repo.addTransfer(db, { from: conto, to: carta, amount_cents: 20000, date: '2026-12-06' }); // ricarica: non è risparmio
    const f = flows(db, r);
    expect(f.income_cents).toBe(200000);
    expect(f.expense_cents).toBe(75000);
    expect(f.saving_cents).toBe(30000);
    expect(f.targets.filter((t) => t.kind === 'risparmio').map((t) => [t.label, t.cents])).toEqual([['Deposito', 30000]]);
    expect(f.targets.find((t) => t.kind === 'resta')?.cents).toBe(95000);
    const left = f.sources.reduce((s, n) => s + n.cents, 0);
    const right = f.targets.reduce((s, n) => s + n.cents, 0);
    expect(left).toBe(right);
    expect(left).toBe(f.total_cents);
  });

  it('etichetta Piano d’accumulo conta come risparmio anche verso un conto liquido', () => {
    const { db, conto, carta } = setup();
    const tag = extras.ensureTag(db, "Piano d'accumulo");
    repo.addTransfer(db, { from: conto, to: carta, amount_cents: 5000, date: '2026-12-07', tag_ids: [tag] });
    expect(savingsOut(db, r)).toBe(5000);
    expect(savingsByTarget(db, r)).toEqual([{ label: "Piano d'accumulo", cents: 5000 }]);
  });

  it('se esce più di quanto entra, la differenza arriva dal saldo dei conti', () => {
    const { db, conto } = setup();
    const cat = repo.listCategories(db).find((c) => c.name === 'Spesa')!.id;
    repo.addTransaction(db, { account_id: conto, date: '2026-12-10', amount_cents: -200000, description: 'Spesa grande', category_id: cat, notes: null });
    const f = flows(db, r);
    expect(f.sources.find((s) => s.kind === 'saldo')?.cents).toBe(75000);
    expect(f.targets.some((t) => t.kind === 'resta')).toBe(false);
  });
});
