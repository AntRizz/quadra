import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as acc from '../src/domain/accountant';
import * as fisco from '../src/domain/fisco';
import { makeZip, crc32 } from '../src/domain/zip';
import { saveBusinessProfile } from '../src/domain/business';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

// solo dati inventati
describe('pacchetto per il commercialista', () => {
  it('zip leggibile: firma, numero di file, crc', () => {
    const z = makeZip([{ name: 'a.txt', data: 'ciao' }, { name: 'b.csv', data: 'x;y' }]);
    const v = new DataView(z.buffer);
    expect(v.getUint32(0, true)).toBe(0x04034b50);
    expect(v.getUint16(z.length - 22 + 10, true)).toBe(2);
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
  it('riepilogo e CSV dell’anno', () => {
    const db = Db.create(SQL);
    saveBusinessProfile(db, { name: 'Prova', regime: 'semplificato', inps: 'artigiani', vat_number: '01234567890' });
    const a = repo.createAccount(db, { name: 'Aziendale', kind: 'conto', opening_balance_cents: 0, scope: 'impresa' });
    const cat = repo.listCategories(db).find((c) => c.name === 'Vendite')!.id;
    repo.addTransaction(db, { account_id: a, date: '2026-03-10', amount_cents: 120000, description: 'Vendita; banco', category_id: cat, notes: null });
    repo.addTransaction(db, { account_id: a, date: '2026-03-11', amount_cents: -5000, description: 'Spesa varia', category_id: null, notes: null });
    fisco.saveReceipt(db, { date: '2026-03-10', gross_cents: 11000, vat_rate: 10, notes: null });
    const s = acc.packageSummary(db, 2026, '2026-11-26')!;
    expect(s.revenue).toBe(120000);
    expect(s.checks[0]).toMatch(/1 movimenti/);
    const files = acc.packageFiles(db, 2026, '2026-11-26');
    const mov = files.find((f) => f.name === 'movimenti-impresa-2026.csv')!.data;
    expect(mov).toContain('"Vendita; banco"');
    expect(mov).toContain('1200,00');
    expect(files.map((f) => f.name)).toContain('corrispettivi-2026.csv');
    const z = acc.buildPackageZip(db, 2026, '2026-11-26')!;
    expect(z.html).toContain('per il commercialista');
    expect(acc.summaryBody(db, s, '2026-11-26')).toContain('Corrispettivi');
  });
});
