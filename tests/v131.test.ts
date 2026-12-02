import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import { calendarMonth } from '../src/domain/calendar';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

describe('movimenti filtrati sui conti scelti', () => {
  it('lista e calendario mostrano solo i conti toccati', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Banca', kind: 'conto' });
    const b = repo.createAccount(db, { name: 'Carta', kind: 'prepagata' });
    const c = repo.createAccount(db, { name: 'Contanti', kind: 'contanti' });
    for (const [acc, cents] of [[a, -1000], [b, -2000], [c, -4000]] as const) {
      repo.addTransaction(db, { account_id: acc, date: '2026-12-03', amount_cents: cents, description: 'x', category_id: null });
    }
    expect(repo.listTransactions(db, { accountIds: [a, b] })).toHaveLength(2);
    expect(repo.listTransactions(db, {})).toHaveLength(3);
    expect(calendarMonth(db, '2026-12', '2026-12-05', [b, c]).expense_cents).toBe(6000);
    expect(calendarMonth(db, '2026-12', '2026-12-05', a).expense_cents).toBe(1000);
  });
});
