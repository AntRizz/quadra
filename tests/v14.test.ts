// 1.4: doppioni tra spese scritte a mano e import, esportazione in CSV/Excel/JSON/PDF, notifiche senza sveglia esatta.
// Solo dati inventati.
import { describe, expect, it, beforeAll, vi } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import { exportJson, exportSheets, periods, sheetToCsv, sheetsToXlsx } from '../src/domain/exportData';
import { sheetsToPdf } from '../src/domain/exportPdf';
import { saveLoan } from '../src/domain/planRepo';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

const row = (date: string, amount_cents: number, description: string, i: number) => ({ date, amount_cents, description, currency: 'EUR', import_hash: `h${i}`, sourceRow: i });

function setup() {
  const db = Db.create(SQL);
  repo.upgradeData(db);
  const a = repo.createAccount(db, { name: 'Conto Esempio', kind: 'conto' });
  const b = repo.createAccount(db, { name: 'Carta Esempio', kind: 'prepagata' });
  return { db, a, b };
}

describe('spesa scritta a mano e poi importata', () => {
  it('stesso conto e importo, descrizione e data diverse: possibile doppione, unito tiene la spesa a mano', () => {
    const { db, a } = setup();
    const cat = repo.listCategories(db).find((c) => c.parent_id != null && c.kind === 'uscita')!;
    const manual = repo.addTransaction(db, { account_id: a, date: '2026-11-10', amount_cents: -4590, description: 'Spesa supermercato', category_id: cat.id, notes: 'per la cena' });
    const s = repo.importRows(db, a, [row('2026-11-13', -4590, 'POS 1234 SUPERMERCATO ESEMPIO SRL', 1), row('2026-11-13', -1200, 'ALTRO NEGOZIO', 2)], 'nov.csv');
    expect(s.inserted).toBe(2);
    const imported = db.get<{ id: number; review: string }>("SELECT id, review FROM transactions WHERE import_hash = 'h1'")!;
    expect(imported.review).toBe('doppione');
    const other = db.get<{ review: string | null }>("SELECT review FROM transactions WHERE import_hash = 'h2'")!;
    expect(other.review).not.toBe('doppione');

    const m = repo.duplicateMatch(db, imported.id)!;
    expect(m).toMatchObject({ id: manual, manual: true, description: 'Spesa supermercato' });

    repo.mergeDuplicate(db, imported.id, manual);
    const all = db.all<{ id: number; date: string; description: string; category_id: number; notes: string; import_hash: string; import_batch_id: number | null; review: string | null }>(
      'SELECT * FROM transactions WHERE amount_cents = -4590',
    );
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ id: manual, date: '2026-11-13', description: 'Spesa supermercato', category_id: cat.id, import_hash: 'h1', import_batch_id: null, review: null });
    expect(all[0].notes).toContain('per la cena');
    expect(all[0].notes).toContain('POS 1234 SUPERMERCATO ESEMPIO SRL');

    // reimportare lo stesso file non lo raddoppia; annullare l'import non cancella la spesa scritta a mano
    const again = repo.importRows(db, a, [row('2026-11-13', -4590, 'POS 1234 SUPERMERCATO ESEMPIO SRL', 1)], 'nov.csv');
    expect(again.inserted).toBe(0);
    repo.undoImport(db, s.batchId);
    expect(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM transactions WHERE id = ?', [manual])!.n).toBe(1);
  });

  it('non abbina conti diversi, importi diversi o date troppo lontane', () => {
    const { db, a, b } = setup();
    repo.addTransaction(db, { account_id: b, date: '2026-11-10', amount_cents: -4590, description: 'altro conto', category_id: null });
    repo.addTransaction(db, { account_id: a, date: '2026-11-10', amount_cents: -4591, description: 'un centesimo in più', category_id: null });
    repo.addTransaction(db, { account_id: a, date: '2026-11-01', amount_cents: -4590, description: 'troppo prima', category_id: null });
    repo.importRows(db, a, [row('2026-11-10', -4590, 'POS', 1)], 'x.csv');
    const imp = db.get<{ id: number; review: string | null }>("SELECT id, review FROM transactions WHERE import_hash = 'h1'")!;
    expect(imp.review).not.toBe('doppione');
    expect(repo.duplicateMatch(db, imp.id)).toBeNull();
  });

  it('a mano: fino a 5 giorni (la carta addebita dopo); tra due file: 3 giorni', () => {
    const { db, a } = setup();
    repo.addTransaction(db, { account_id: a, date: '2026-11-10', amount_cents: -2000, description: 'benzina', category_id: null });
    repo.importRows(db, a, [row('2026-11-15', -2000, 'CARBURANTI', 1)], 'a.csv');
    expect(db.get<{ review: string }>("SELECT review FROM transactions WHERE import_hash = 'h1'")!.review).toBe('doppione');
    repo.importRows(db, a, [row('2026-11-20', -3000, 'X', 2)], 'b.csv');
    repo.importRows(db, a, [{ ...row('2026-11-24', -3000, 'X', 3) }], 'c.csv');
    expect(db.get<{ review: string | null }>("SELECT review FROM transactions WHERE import_hash = 'h3'")!.review).not.toBe('doppione');
  });

  it('due file con lo stesso movimento: unire cancella quello nuovo', () => {
    const { db, a } = setup();
    repo.importRows(db, a, [row('2026-11-10', -999, 'BANCA A', 1)], 'a.csv');
    repo.importRows(db, a, [{ ...row('2026-11-11', -999, 'BANCA A ALTRO FORMATO', 2) }], 'b.csv');
    const dup = db.get<{ id: number }>("SELECT id FROM transactions WHERE import_hash = 'h2'")!;
    const m = repo.duplicateMatch(db, dup.id)!;
    expect(m.manual).toBe(false);
    repo.mergeDuplicate(db, dup.id, m.id);
    expect(db.all('SELECT id FROM transactions WHERE amount_cents = -999')).toHaveLength(1);
  });
});

describe('esportazione dati', () => {
  function sample() {
    const { db, a } = setup();
    repo.addTransaction(db, { account_id: a, date: '2025-06-01', amount_cents: -1000, description: 'anno scorso', category_id: null });
    repo.addTransaction(db, { account_id: a, date: '2026-03-05', amount_cents: 150000, description: 'Stipendio esempio', category_id: null });
    repo.addTransaction(db, { account_id: a, date: '2026-03-06', amount_cents: -4520, description: '=SOMMA(A1;A2) "virgolette"; punto e virgola', category_id: null });
    saveLoan(db, { name: 'Mutuo esempio', kind: 'mutuo', lender: 'Banca Esempio', principal_cents: 10000000, annual_rate: 3, first_date: '2025-01-31', months: 240, method: 'francese', account_id: a, notes: null } as never);
    db.setMeta('recovery_code', 'SEGRETO-DA-NON-ESPORTARE');
    return { db, a };
  }

  it('periodi e CSV all’italiana, senza formule', () => {
    const { db } = sample();
    const anno = periods('2026-12-03').find((p) => p.key === 'anno')!.period;
    const sheets = exportSheets(db, anno, '2026-12-03');
    expect(sheets.map((s) => s.name)).toEqual(expect.arrayContaining(['Movimenti', 'Conti', 'Finanziamenti']));
    expect(sheets[0].rows).toHaveLength(2);
    const csv = sheetToCsv(sheets[0]);
    expect(csv.startsWith('﻿Data;Conto;Descrizione;Importo')).toBe(true);
    expect(csv).toContain('1500,00');
    expect(csv).toContain('-45,20');
    expect(csv).toContain(`"'=SOMMA(A1;A2) ""virgolette""; punto e virgola"`);
    const tutto = exportSheets(db, periods('2026-12-03')[0].period, '2026-12-03');
    expect(tutto[0].rows).toHaveLength(3);
  });

  it('Excel: archivio ZIP valido con un foglio per tabella, importi numerici', () => {
    const { db } = sample();
    const sheets = exportSheets(db, periods('2026-12-03')[0].period, '2026-12-03');
    const x = sheetsToXlsx(sheets);
    expect(x[0]).toBe(0x50); // "PK"
    expect(x[1]).toBe(0x4b);
    const text = new TextDecoder().decode(x);
    expect(text).toContain('xl/worksheets/sheet1.xml');
    expect(text).toContain('<sheet name="Movimenti"');
    expect(text).toContain('<v>1500.00</v>');
    expect(text).toContain('&quot;virgolette&quot;');
    expect(text).toContain('<v>46087</v>'); // 05/03/2026 come data di Excel
  });

  it('JSON: tutte le tabelle, senza segreti né foto', () => {
    const { db } = sample();
    const j = JSON.parse(exportJson(db, '9.9.9', new Date('2026-12-03T10:00:00Z')));
    expect(j.versione_app).toBe('9.9.9');
    expect(j.tabelle.transactions).toHaveLength(3);
    expect(j.tabelle.accounts).toHaveLength(2);
    expect(JSON.stringify(j)).not.toContain('SEGRETO-DA-NON-ESPORTARE');
  });

  it('PDF: file valido con riepilogo e tabelle', async () => {
    const { db } = sample();
    const sheets = exportSheets(db, periods('2026-12-03')[0].period, '2026-12-03');
    const pdf = await sheetsToPdf(sheets, { title: 'I miei dati', period: 'Tutti i movimenti', profile: 'Profilo esempio', today: '2026-12-03' });
    const head = new TextDecoder().decode(pdf.slice(0, 8));
    expect(head.startsWith('%PDF-')).toBe(true);
    expect(pdf.length).toBeGreaterThan(2000);
  });
});

describe('notifiche delle scadenze (Android)', () => {
  it('si programmano senza chiedere la sveglia esatta', async () => {
    const schedule = vi.fn(async () => ({ notifications: [] }));
    vi.resetModules();
    vi.doMock('../src/platform/native', () => ({ isNative: () => true }));
    const methods: Record<string, unknown> = {
      checkPermissions: async () => ({ display: 'granted' }),
      requestPermissions: async () => ({ display: 'granted' }),
      getPending: async () => ({ notifications: [] }),
      cancel: async () => undefined,
      schedule,
    };
    // come il vero plugin di Capacitor: un proxy che risponde a ogni nome, anche a "then"
    const LocalNotifications = new Proxy(methods, {
      get: (t, k) =>
        k in t ? t[k as string] : () => Promise.reject(new Error(`"LocalNotifications.${String(k)}()" is not implemented on android`)),
    });
    vi.doMock('@capacitor/local-notifications', () => ({ LocalNotifications }));
    const { syncNotifications, testNotification } = await import('../src/platform/notify');
    const { db } = setup();
    const { saveReminder } = await import('../src/domain/planRepo');
    const soon = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
    saveReminder(db, { title: 'Bollo auto', amount_cents: -20000, due_date: soon, recurrence: 'nessuna', category_id: null, account_id: null, notice_days: 3, notes: null } as never);
    expect(await syncNotifications(db)).toBeGreaterThan(0);
    const sent = (schedule.mock.calls[0] as unknown as [{ notifications: { isExactNotification: boolean }[] }])[0].notifications;
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.every((n) => n.isExactNotification === false)).toBe(true);
    expect(await testNotification()).toBe(true);
    const { notificationPermission, askNotificationPermission } = await import('../src/platform/notify');
    expect(await notificationPermission()).toBe('granted');
    expect(await askNotificationPermission()).toBe(true);
    vi.doUnmock('../src/platform/native');
    vi.doUnmock('@capacitor/local-notifications');
  });
});
