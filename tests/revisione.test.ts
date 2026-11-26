// Correzioni della revisione di v1.0 (26/11/2026). Solo dati inventati.
import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db, NewerSchemaError } from '../src/db/database';
import { MIGRATIONS } from '../src/db/schema';
import * as repo from '../src/domain/repo';
import * as plan from '../src/domain/planRepo';
import * as inv from '../src/domain/invoices';
import { saveBusinessProfile } from '../src/domain/business';
import { yearFlows } from '../src/domain/tax';
import { parseAmount } from '../src/domain/money';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

const row = (date: string, cents: number, d: string, n: number) => ({ date, amount_cents: cents, description: d, currency: 'EUR', import_hash: `h${n}`, sourceRow: n });

describe('importi con il punto', () => {
  it.each([
    ['0.500', 50],
    ['1234.567', 123457],
    ['.500', 50],
    ['1.234', 123400],
    ['12.345', 1234500],
    ['1.234.567', 123456700],
  ])('%s -> %s', (s, c) => expect(parseAmount(s)).toBe(c));
});

describe('annullare un import', () => {
  it('rimette il saldo iniziale com’era prima della correzione dal file', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Conto', kind: 'conto', opening_balance_cents: 10000 });
    const s = repo.importRows(db, a, [row('2026-03-01', -2000, 'Spesa', 1), row('2026-03-02', -500, 'Bar', 2)], 'x.csv', { date: '2026-03-02', balance_cents: 50000 });
    expect(s.balance?.adjusted_cents).toBe(42500);
    expect(repo.getAccount(db, a)!.opening_balance_cents).toBe(52500);
    repo.undoImport(db, s.batchId);
    expect(repo.getAccount(db, a)!.opening_balance_cents).toBe(10000);
    expect(repo.balanceAt(db, a, '2026-12-31')).toBe(10000);
  });
});

describe('fatture e movimenti cancellati', () => {
  it('se sparisce il movimento che la pagava, la fattura torna aperta', () => {
    const db = Db.create(SQL);
    saveBusinessProfile(db, { name: 'Prova', regime: 'semplificato', inps: 'artigiani', vat_number: '01234567890' });
    const a = repo.createAccount(db, { name: 'Aziendale', kind: 'conto', scope: 'impresa' });
    const s = repo.importRows(db, a, [row('2026-03-10', 12200, 'Bonifico cliente', 1)], 'x.csv');
    db.run(`INSERT INTO invoices (direction, doc_type, number, date, counterpart, taxable_cents, vat_cents, total_cents, withholding_cents, source, dedupe)
            VALUES ('emessa','TD01','1','2026-03-01','Cliente',10000,2200,12200,0,'manuale','d1')`);
    expect(inv.matchPayments(db)).toBe(1);
    expect(inv.listInvoices(db, { open: true })).toHaveLength(0);
    repo.undoImport(db, s.batchId);
    expect(inv.listInvoices(db, { open: true })).toHaveLength(1);
  });
});

describe('ritenuta d’acconto', () => {
  it('nel forfettario non riduce i ricavi; sulle note di credito il da incassare ha il segno giusto', () => {
    const db = Db.create(SQL);
    saveBusinessProfile(db, { name: 'Prova', regime: 'forfettario', inps: 'gestione_separata', vat_number: '01234567890' });
    const ins = (n: string, total: number, wh: number, paid: string | null, type = 'TD01') =>
      db.run(`INSERT INTO invoices (direction, doc_type, number, date, counterpart, taxable_cents, vat_cents, total_cents, withholding_cents, paid_date, source, dedupe)
              VALUES ('emessa',?,?,'2026-03-01','Cliente',?,0,?,?,?,'manuale',?)`, [type, n, total, total, wh, paid, n]);
    ins('1', 100000, 20000, '2026-03-20');
    ins('2', 50000, 10000, null);
    ins('3', -10000, 2000, null, 'TD04');
    const f = yearFlows(db, 2026, '2026-12-31');
    expect(f.revenue).toBe(100000);
    // 500 − 100 di ritenuta, meno la nota di credito 100 − 20
    expect(f.to_collect).toBe(40000 - 8000);
  });
});

describe('rate non mensili', () => {
  it('in agenda il numero di rate è quello vero (10 semestrali in 5 anni, non 60)', () => {
    const db = Db.create(SQL);
    plan.saveLoan(db, { name: 'Trattore', kind: 'agrario', lender: null, principal_cents: 6000000, annual_rate: 4, first_date: '2026-06-30', months: 60, method: 'italiano', account_id: null, notes: null, freq: 6 });
    const items = plan.agenda(db, '2026-01-01', '2026-12-31').filter((i) => i.source === 'rata');
    expect(items.map((i) => i.title)).toEqual(['Trattore: rata 1/10', 'Trattore: rata 2/10']);
  });
});

describe('dati da una versione più recente', () => {
  it('non si aprono (e non si rovinano) con un’app più vecchia', () => {
    const db = Db.create(SQL);
    db.setMeta('schema_version', String(MIGRATIONS.length + 1));
    const bytes = db.export();
    expect(() => Db.create(SQL, bytes)).toThrow(NewerSchemaError);
  });
});

describe('IMU nel fine settimana', () => {
  it('il saldo del 16 dicembre 2028 (sabato) slitta a lunedì 18', async () => {
    const fisco = await import('../src/domain/fisco');
    const db = Db.create(SQL);
    fisco.saveProperty(db, { name: 'Casa al mare', kind: 'fabbricato', cat_class: 'A/2', value_cents: 90000, rate_permille: 10.6, share_pct: 100, months: 12, exempt: 0, scope: 'casa', notes: null });
    expect(fisco.imuSchedule(db, 2028).map((m) => m.date)).toEqual(['2028-06-16', '2028-12-18']);
  });
});

describe('rate dei finanziamenti dell’impresa', () => {
  it('abbinate vanno su una categoria d’impresa; nei costi entra solo la quota interessi', async () => {
    const { legs } = await import('../src/domain/ambiti');
    const db = Db.create(SQL);
    saveBusinessProfile(db, { name: 'Prova', regime: 'semplificato', inps: 'artigiani', vat_number: '01234567890' });
    const a = repo.createAccount(db, { name: 'Aziendale', kind: 'conto', scope: 'impresa' });
    const id = plan.saveLoan(db, { name: 'Furgone', kind: 'finanziamento', lender: null, principal_cents: 1200000, annual_rate: 6, first_date: '2026-02-01', months: 12, method: 'italiano', account_id: a, notes: null, freq: 1 });
    const first = plan.loansWithStatus(db, '2026-01-15').find((l) => l.id === id)!.status.schedule[0];
    expect(first.payment_cents).toBe(100000 + 6000);
    const s = repo.importRows(db, a, [row('2026-02-01', -first.payment_cents, 'Rata finanziamento', 1)], 'x.csv');
    expect(plan.matchPlans(db, [s.batchId ? db.get<{ id: number }>('SELECT id FROM transactions')!.id : 0]).installments).toBe(1);
    const tx = db.get<{ category_id: number; plan_ref: string }>('SELECT category_id, plan_ref FROM transactions')!;
    const cat = db.get<{ name: string; scope: string }>('SELECT name, scope FROM categories WHERE id = ?', [tx.category_id])!;
    expect(cat).toEqual({ name: 'Rate dei finanziamenti', scope: 'impresa' });
    // nella vista Impresa è una spesa dell'impresa, non un prelievo del titolare
    expect(legs(db, '2026-01-01', '2026-12-31', 'impresa').map((l) => l.kind)).toEqual(['flow']);
    // costi: solo i 60 € di interessi della rata di febbraio, non i 1.060 € della rata
    expect(yearFlows(db, 2026, '2026-02-15').costs).toBe(6000);
  });

  it('i dati già salvati si correggono all’apertura (rata abbinata finita su "Prestito personale")', () => {
    const db = Db.create(SQL);
    saveBusinessProfile(db, { name: 'Prova', regime: 'semplificato', inps: 'artigiani' });
    db.run("DELETE FROM categories WHERE name = 'Rate dei finanziamenti'");
    const a = repo.createAccount(db, { name: 'Aziendale', kind: 'conto', scope: 'impresa' });
    const id = plan.saveLoan(db, { name: 'Furgone', kind: 'finanziamento', lender: null, principal_cents: 1200000, annual_rate: 6, first_date: '2026-02-01', months: 12, method: 'italiano', account_id: a, notes: null, freq: 1 });
    const casaCat = repo.listCategories(db).find((c) => c.name === 'Prestito personale')!.id;
    db.run("INSERT INTO transactions (account_id, date, amount_cents, description, category_id, category_source, plan_ref) VALUES (?, '2026-02-01', -106000, 'Rata', ?, 'regola', ?)", [a, casaCat, `l:${id}:1`]);
    db.setMeta('data_version', '2');
    expect(repo.upgradeData(db)).toBe(true);
    const name = db.get<{ name: string }>('SELECT c.name FROM transactions t JOIN categories c ON c.id = t.category_id')!.name;
    expect(name).toBe('Rate dei finanziamenti');
    expect(repo.upgradeData(db)).toBe(false);
  });
});

describe('aggiornamento da v1.0', () => {
  it('un archivio con lo schema 13 passa al 14 senza perdere dati', async () => {
    const { seedCategoriesSql } = await import('../src/db/schema');
    const raw = new SQL.Database();
    for (const m of MIGRATIONS.slice(0, 13)) raw.exec(m);
    for (const s of seedCategoriesSql()) raw.run(s.sql, s.params);
    raw.run("INSERT INTO meta (key, value) VALUES ('schema_version', '13')");
    raw.run("INSERT INTO accounts (name, kind, opening_balance_cents) VALUES ('Vecchio', 'conto', 500)");
    raw.run("INSERT INTO import_batches (account_id, file_name, rows_total, rows_new, rows_duplicate) VALUES (1, 'a.csv', 1, 1, 0)");
    raw.run("INSERT INTO transactions (account_id, date, amount_cents, description, import_batch_id) VALUES (1, '2026-01-02', -100, 'x', 1)");
    const db = Db.create(SQL, raw.export());
    expect(db.getMeta('schema_version')).toBe(String(MIGRATIONS.length));
    expect(repo.balanceAt(db, 1, '2026-12-31')).toBe(400);
    repo.undoImport(db, 1); // i batch vecchi hanno correzione 0: il saldo iniziale non cambia
    expect(repo.getAccount(db, 1)!.opening_balance_cents).toBe(500);
  });
});
