import { beforeAll, describe, expect, it } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import { upgradeData, listAccounts, listTransactions } from '../src/domain/repo';
import { seedDemo } from '../src/domain/demo';
import { alerts, listLoans, agenda } from '../src/domain/planRepo';
import { positions } from '../src/domain/holdings';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

describe('dati di esempio', () => {
  it('sei mesi di movimenti, nessuno nel futuro, giroconti riconosciuti, scadenze in agenda', () => {
    const db = Db.create(SQL);
    upgradeData(db);
    seedDemo(db, '2026-11-27');
    expect(listAccounts(db)).toHaveLength(5); // con i buoni pasto (1.14)
    const txs = listTransactions(db, {});
    expect(txs.length).toBeGreaterThan(100);
    expect(txs.every((t) => t.date <= '2026-11-27')).toBe(true);
    expect(txs.filter((t) => t.is_transfer).length).toBeGreaterThan(0);
    expect(listLoans(db)).toHaveLength(1);
    expect(agenda(db, '2026-11-27', '2027-01-26').some((a) => a.title === 'TARI')).toBe(true);
    expect(alerts(db, '2026-11-27').length).toBeGreaterThan(0);
    // portafoglio titoli e scontrino diviso
    expect(positions(db).map((p) => p.symbol).sort()).toEqual(['BTP-ESEMPIO', 'VWCE']);
    expect(txs.some((t) => t.split_of != null)).toBe(true);
    // i bonifici verso il conto titoli sono giroconti, non spese
    expect(txs.filter((t) => t.description === 'Bonifico verso conto titoli').every((t) => t.is_transfer)).toBe(true);
  });
});

describe('dati di esempio: buoni pasto (1.14)', () => {
  it('il conto dei buoni torna sempre: buoni interi, nessun avanzo in €', async () => {
    const { voucherStock } = await import('../src/domain/vouchers');
    const db = Db.create(SQL);
    upgradeData(db);
    seedDemo(db, '2026-11-27');
    const bp = listAccounts(db).find((a) => a.name === 'Buoni pasto')!;
    const st = voucherStock(db, bp.id)!;
    expect(st.mode).toBe('pasto');
    expect(st.count).toBeGreaterThan(0);
    expect(st.loose_cents).toBe(0);
    expect(st.balance_cents).toBe(st.count * 800);
  });
});
