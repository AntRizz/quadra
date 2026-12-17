// 1.5.3: bug trovati nel test "da estraneo" (09/12/2026). Solo dati inventati.
import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as people from '../src/domain/peopleRepo';
import { applySetup } from '../src/domain/onboarding';
import { leftToSpend, incomePlan, setIncomePlan } from '../src/domain/month';
import { addDays, isIsoDate, todayIso } from '../src/domain/dates';
import { readBankFile, UnsupportedFileError } from '../src/import/readers';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});
const today = todayIso();

function configured(balance = 50000) {
  const db = Db.create(SQL);
  repo.upgradeData(db);
  applySetup(db, { accounts: [{ name: 'Conto Prova', kind: 'conto', color: null, balance_cents: balance }], income: null, budgets: {}, goals: [] }, today);
  return { db, a: repo.listAccounts(db)[0].id };
}
const count = (db: Db) => db.get<{ n: number }>('SELECT COUNT(*) AS n FROM transactions')!.n;

describe('data del movimento', () => {
  it('riconosce solo date vere', () => {
    expect(isIsoDate('2026-12-09')).toBe(true);
    expect(isIsoDate('')).toBe(false);
    expect(isIsoDate('2026-02-31')).toBe(false);
    expect(isIsoDate('09/12/2026')).toBe(false);
    expect(isIsoDate(null)).toBe(false);
  });
  it('un movimento senza data non si salva (prima appariva sotto "NaN undefined")', () => {
    const { db, a } = configured();
    expect(() => repo.addTransaction(db, { account_id: a, date: '', amount_cents: -1250, description: 'Caffè prova', category_id: null })).toThrow(/Data/);
    const id = repo.addTransaction(db, { account_id: a, date: today, amount_cents: -1250, description: 'Caffè prova', category_id: null });
    expect(() => repo.updateTransaction(db, id, { date: '', amount_cents: -1250, description: 'Caffè prova', category_id: null })).toThrow(/Data/);
    expect(count(db)).toBe(1);
  });
});

describe('salvataggio tutto-o-niente', () => {
  it('se una parte fallisce non resta il movimento a metà (niente doppioni al secondo Salva)', () => {
    const { db, a } = configured();
    expect(() =>
      db.transaction(() => {
        const id = repo.addTransaction(db, { account_id: a, date: today, amount_cents: 3000, description: 'Entrata prova', category_id: null });
        people.shareExpense(db, id, [{ person: 'Amico Prova', amount_cents: 1000 }]); // un'entrata non si condivide
      }),
    ).toThrow();
    expect(count(db)).toBe(0);
  });
  it('le transazioni si possono annidare (savepoint)', () => {
    const { db, a } = configured();
    db.transaction(() => {
      const id = repo.addTransaction(db, { account_id: a, date: today, amount_cents: -3000, description: 'Pizza prova', category_id: null });
      people.shareExpense(db, id, [{ person: 'Amico Prova', amount_cents: 1500 }]); // usa una transazione al suo interno
      try {
        db.transaction(() => {
          repo.addTransaction(db, { account_id: a, date: today, amount_cents: -100, description: 'Da annullare', category_id: null });
          throw new Error('interna');
        });
      } catch {
        /* annullata solo la parte interna */
      }
    });
    expect(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM transactions WHERE description = 'Da annullare'")!.n).toBe(0);
    expect(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM transactions WHERE description = 'Pizza prova'")!.n).toBeGreaterThan(0);
    // dopo, una transazione normale funziona ancora
    db.transaction(() => repo.addTransaction(db, { account_id: a, date: today, amount_cents: -200, description: 'Dopo', category_id: null }));
    expect(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM transactions WHERE description = 'Dopo'")!.n).toBe(1);
  });
});

describe('Ti restano da spendere senza entrate', () => {
  it('senza entrate né entrata attesa il totale è zero (la scheda invita a impostarla)', () => {
    const { db, a } = configured();
    repo.addTransaction(db, { account_id: a, date: today, amount_cents: -4000, description: 'Spesa prova', category_id: null });
    const l = leftToSpend(db, today);
    expect(l.income_cents).toBe(0);
    expect(l.spent_cents).toBe(4000);
  });
  it('con l’entrata attesa impostata dopo la configurazione il conto torna', () => {
    const { db, a } = configured();
    repo.addTransaction(db, { account_id: a, date: today, amount_cents: -4000, description: 'Spesa prova', category_id: null });
    setIncomePlan(db, { amount_cents: 150000, freq: 'mensile', day: 27 });
    expect(incomePlan(db)?.amount_cents).toBe(150000);
    const l = leftToSpend(db, today);
    expect(l.income_cents).toBe(150000);
    expect(l.left_cents).toBeGreaterThan(0);
    setIncomePlan(db, null);
    expect(incomePlan(db)).toBeNull();
  });
});

describe('saldo fissato più vecchio di uno già fissato', () => {
  it('si riconosce, così l’app lo dice invece di "il saldo coincideva già"', () => {
    const { db, a } = configured();
    repo.setBalanceOn(db, a, today, 60000);
    expect(repo.newerFixedBalance(db, a, addDays(today, -5))).toBe(today);
    expect(repo.newerFixedBalance(db, a, today)).toBeNull();
  });
});

describe('file da importare vuoti o rotti', () => {
  it('file vuoto: messaggio chiaro invece della tabella da sistemare', async () => {
    await expect(readBankFile(new File([''], 'vuoto.csv'))).rejects.toThrow(/vuoto/);
    await expect(readBankFile(new File(['\n;;\n'], 'righe-vuote.csv'))).rejects.toBeInstanceOf(UnsupportedFileError);
  });
  it('Excel rotto: messaggio in italiano', async () => {
    await expect(readBankFile(new File([new Uint8Array([1, 2, 3, 4, 5])], 'rotto.xlsx'))).rejects.toThrow(/Excel/);
  });
  it('un CSV normale si legge ancora', async () => {
    const r = await readBankFile(new File(['Data;Descrizione;Importo\n01/12/2026;Spesa prova;-12,50\n'], 'ok.csv'));
    expect(r.kind).toBe('grid');
  });
});
