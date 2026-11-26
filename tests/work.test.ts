import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as work from '../src/domain/work';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

describe('gestione del lavoro', () => {
  it('costo orario stimato di un operaio agricolo', () => {
    // 9,00 €/h lordi: +30,44% terzo elemento = 11,74; +30,5% INPS +8,5% INAIL = 16,30
    expect(work.agriHourlyCost(900, 'otd')).toBe(Math.round(900 * 1.3044 * 1.39));
    expect(work.agriHourlyCost(900, 'otd', 'svantaggiata')).toBe(Math.round(900 * 1.3044 * (1 + 0.305 * 0.32 + 0.085)));
    expect(work.agriHourlyCost(900, 'loagri', 'normale')).toBe(work.agriHourlyCost(900, 'otd', 'svantaggiata'));
  });

  it('diario, riepilogo del mese, giornate LOAgri e margine per appezzamento', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Aziendale', kind: 'conto', scope: 'impresa' });
    const mario = work.saveWorker(db, { name: 'Mario Bianchi', role: 'otd', hourly_cost_cents: 1630, hours_per_day: 6.5, notes: null });
    const luca = work.saveWorker(db, { name: 'Luca Verdi', role: 'loagri', hourly_cost_cents: 1300, hours_per_day: 6.5, notes: null });
    const vigna = work.saveJob(db, { kind: 'appezzamento', name: 'Vigna Colle', client: null, crop: 'Uva da vino', hectares: 2, year: 2026, budget_cents: null, notes: null });
    work.addWork(db, { date: '2026-09-10', worker_id: mario, job_id: vigna, activity: 'Vendemmia', hours: 6.5 });
    work.addWork(db, { date: '2026-09-10', worker_id: mario, job_id: vigna, activity: 'Trasporto', hours: 1 });
    work.addWork(db, { date: '2026-09-11', worker_id: mario, job_id: vigna, activity: 'Vendemmia', hours: 6.5 });
    for (let d = 1; d <= 41; d++) work.addWork(db, { date: `2026-${d <= 20 ? '08' : '09'}-${String(((d - 1) % 20) + 1).padStart(2, '0')}`, worker_id: luca, job_id: vigna, activity: 'Vendemmia', hours: 6 });
    const sept = work.monthSummary(db, '2026-09');
    const m = sept.find((r) => r.name === 'Mario Bianchi')!;
    expect([m.days, m.hours, m.cost_cents]).toEqual([2, 14, 14 * 1630]);
    expect(work.daysWorked(db, luca, 2026)).toBe(40);
    expect(work.loagriWarnings(db, '2026-09-30').map((w) => w.days)).toEqual([40]);
    expect(work.monthSummaryCsv(sept, '2026-09').split('\r\n')[1]).toContain('Luca Verdi');
    // ricavi e costi collegati alla vigna
    const sale = repo.addTransaction(db, { account_id: a, date: '2026-10-05', amount_cents: 1200000, description: 'Cantina sociale uva', category_id: null, notes: null });
    const cost = repo.addTransaction(db, { account_id: a, date: '2026-05-05', amount_cents: -80000, description: 'Concimi', category_id: null, notes: null });
    work.setTransactionJob(db, sale, vigna);
    work.setTransactionJob(db, cost, vigna);
    const [jm] = work.jobMargins(db, { year: 2026 });
    const labor = 14 * 1630 + 40 * 6 * 1300 + 0;
    expect(jm.labor_cents).toBe(labor + 6 * 1300); // 41 righe di Luca: 40 giorni distinti ma 41 righe
    expect(jm.margin_cents).toBe(1200000 - 80000 - jm.labor_cents);
    expect(jm.per_hectare_cents).toBe(Math.round(jm.margin_cents / 2));
    // cancellare l'appezzamento non cancella i movimenti
    work.deleteJob(db, vigna);
    expect(repo.listTransactions(db).length).toBe(2);
  });
});
