import { beforeAll, describe, expect, it } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import { upgradeData, listAccounts, listTransactions } from '../src/domain/repo';
import { seedDemo } from '../src/domain/demo';
import { alerts, listLoans, agenda } from '../src/domain/planRepo';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

describe('dati di esempio', () => {
  it('sei mesi di movimenti, nessuno nel futuro, giroconti riconosciuti, scadenze in agenda', () => {
    const db = Db.create(SQL);
    upgradeData(db);
    seedDemo(db, '2026-11-27');
    expect(listAccounts(db)).toHaveLength(3);
    const txs = listTransactions(db, {});
    expect(txs.length).toBeGreaterThan(100);
    expect(txs.every((t) => t.date <= '2026-11-27')).toBe(true);
    expect(txs.filter((t) => t.is_transfer).length).toBeGreaterThan(0);
    expect(listLoans(db)).toHaveLength(1);
    expect(agenda(db, '2026-11-27', '2027-01-26').some((a) => a.title === 'TARI')).toBe(true);
    expect(alerts(db, '2026-11-27').length).toBeGreaterThan(0);
  });
});
