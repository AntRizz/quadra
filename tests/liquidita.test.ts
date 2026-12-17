// Conta nella liquidità: conti deposito fuori di default, scelta modificabile per ogni conto. Solo dati inventati.
import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import { netWorth } from '../src/domain/planRepo';
import { buildDashboard } from '../src/domain/reports';
import { netWorthHistory } from '../src/domain/history';
import { isLiquid } from '../src/domain/types';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

const TODAY = '2026-11-30';

// campi del conto da passare a updateAccount (come fa la scheda del conto)
const input = (db: Db, id: number) => {
  const a = repo.getAccount(db, id)!;
  return { name: a.name, kind: a.kind, opening_balance_cents: a.opening_balance_cents, opening_date: a.opening_date };
};

function setup() {
  const db = Db.create(SQL);
  const conto = repo.createAccount(db, { name: 'Conto', kind: 'conto', opening_balance_cents: 100000, opening_date: '2026-10-01' });
  const deposito = repo.createAccount(db, { name: 'Deposito Esempio', kind: 'risparmio', opening_balance_cents: 500000, opening_date: '2026-10-01' });
  return { db, conto, deposito };
}

describe('conta nella liquidità', () => {
  it('il conto deposito di default è fuori dalla liquidità ma resta nel patrimonio', () => {
    const { db } = setup();
    const nw = netWorth(db, TODAY);
    expect(nw.liquidity_cents).toBe(100000);
    expect(nw.savings_cents).toBe(500000);
    expect(nw.net_cents).toBe(600000);
    expect(buildDashboard(db, TODAY).liquidity_cents).toBe(100000);
    const h = netWorthHistory(db, 2, TODAY).at(-1)!;
    expect(h.liquidity_cents).toBe(100000);
    expect(h.net_cents).toBe(600000);
  });

  it('la scelta si cambia dopo, in tutti e due i sensi', () => {
    const { db, conto, deposito } = setup();
    const d = input(db, deposito);
    repo.updateAccount(db, deposito, { ...d, liquid: true });
    expect(netWorth(db, TODAY).liquidity_cents).toBe(600000);
    expect(netWorth(db, TODAY).savings_cents).toBe(0);
    const c = input(db, conto);
    repo.updateAccount(db, conto, { ...c, liquid: false });
    expect(netWorth(db, TODAY).liquidity_cents).toBe(500000);
    expect(netWorth(db, TODAY).net_cents).toBe(600000);
    // torna a seguire il tipo
    repo.updateAccount(db, deposito, { ...d, liquid: null });
    expect(isLiquid(repo.getAccount(db, deposito)!)).toBe(false);
  });

  it('modificare il conto senza toccare la casella non cambia la scelta', () => {
    const { db, deposito } = setup();
    repo.updateAccount(db, deposito, { ...input(db, deposito), liquid: true });
    repo.updateAccount(db, deposito, { ...input(db, deposito), name: 'Deposito rinominato' });
    expect(repo.getAccount(db, deposito)!.liquid).toBe(1);
  });

  it('investimenti, buoni e fondo pensione non contano mai', () => {
    expect(isLiquid({ kind: 'investimenti', liquid: 1 })).toBe(false);
    expect(isLiquid({ kind: 'buoni', liquid: 1 })).toBe(false);
    expect(isLiquid({ kind: 'previdenza', liquid: null })).toBe(false);
    expect(isLiquid({ kind: 'pagamenti', liquid: null })).toBe(true);
  });
});
