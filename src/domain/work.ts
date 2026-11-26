// Gestione del lavoro: chi lavora (persone), su cosa (appezzamenti o commesse), quanto (diario di ore e giornate).
// Il costo di ogni riga del diario si fissa quando la scrivi: se poi cambi la paga, il passato non cambia.
import type { Db } from '../db/database';
import { todayIso } from './dates';

export type WorkerRole = 'titolare' | 'familiare' | 'otd' | 'oti' | 'loagri' | 'dipendente' | 'collaboratore';
export const ROLES: { value: WorkerRole; label: string; agri?: boolean }[] = [
  { value: 'titolare', label: 'Titolare' },
  { value: 'familiare', label: 'Familiare coadiuvante' },
  { value: 'otd', label: 'Operaio agricolo a tempo determinato (OTD)', agri: true },
  { value: 'oti', label: 'Operaio agricolo a tempo indeterminato (OTI)', agri: true },
  { value: 'loagri', label: 'Lavoro occasionale agricolo (LOAgri)', agri: true },
  { value: 'dipendente', label: 'Dipendente' },
  { value: 'collaboratore', label: 'Collaboratore o professionista' },
];
export const roleLabel = (r: WorkerRole) => ROLES.find((x) => x.value === r)?.label ?? r;
export const LOAGRI_MAX_DAYS = 45;

export interface Worker {
  id: number;
  name: string;
  role: WorkerRole;
  hourly_cost_cents: number;
  hours_per_day: number;
  active: number;
  notes: string | null;
}

export interface Job {
  id: number;
  kind: 'appezzamento' | 'commessa';
  name: string;
  client: string | null;
  crop: string | null;
  hectares: number | null;
  year: number | null;
  budget_cents: number | null;
  closed: number;
  notes: string | null;
}

export interface WorkEntry {
  id: number;
  date: string;
  worker_id: number;
  job_id: number | null;
  activity: string;
  hours: number;
  cost_cents: number;
  notes: string | null;
  worker_name: string;
  job_name: string | null;
}

// ---------- Costo del lavoro ----------

/** Aliquote 2026 per gli operai agricoli (circ. INPS 43/2026, CCNL 2026): vanno aggiornate ogni anno. */
export const AGRI_2026 = {
  inps_datore: 0.305,
  inail: 0.085,
  terzo_elemento_otd: 0.3044,
  /** quota dei contributi INPS pagata dal datore nelle zone agevolate */
  zone: { normale: 1, svantaggiata: 0.32, molto_svantaggiata: 0.25 } as Record<string, number>,
};

/**
 * Costo orario per l'impresa, partendo dalla paga oraria lorda del contratto.
 * OTD e LOAgri: + terzo elemento (ferie, festività, 13a e 14a). OTI: ratei a parte, stimati con lo stesso 30,44%.
 */
export function agriHourlyCost(grossHourlyCents: number, role: WorkerRole, zone: keyof typeof AGRI_2026.zone = 'normale'): number {
  const withExtras = grossHourlyCents * (1 + AGRI_2026.terzo_elemento_otd);
  // LOAgri: contributi calcolati sulle aliquote OTD della zona svantaggiata (32%), qualunque sia la zona
  const share = role === 'loagri' ? AGRI_2026.zone.svantaggiata : AGRI_2026.zone[zone] ?? 1;
  return Math.round(withExtras * (1 + AGRI_2026.inps_datore * share + AGRI_2026.inail));
}

// ---------- Persone ----------

export function listWorkers(db: Db, includeInactive = false): Worker[] {
  return db.all<Worker>(`SELECT * FROM workers ${includeInactive ? '' : 'WHERE active = 1'} ORDER BY active DESC, name`);
}

export function saveWorker(db: Db, w: Omit<Worker, 'id' | 'active'> & { active?: number }, id?: number): number {
  const p = [w.name.trim(), w.role, Math.max(0, Math.round(w.hourly_cost_cents)), w.hours_per_day || 6.5, w.active ?? 1, w.notes?.trim() || null];
  if (id) {
    db.run('UPDATE workers SET name=?, role=?, hourly_cost_cents=?, hours_per_day=?, active=?, notes=? WHERE id=?', [...p, id]);
    return id;
  }
  return db.run('INSERT INTO workers (name, role, hourly_cost_cents, hours_per_day, active, notes) VALUES (?,?,?,?,?,?)', p);
}

export function deleteWorker(db: Db, id: number) {
  db.run('DELETE FROM workers WHERE id = ?', [id]);
}

// ---------- Lavori (appezzamenti e commesse) ----------

export function listJobs(db: Db, includeClosed = false): Job[] {
  return db.all<Job>(`SELECT * FROM jobs ${includeClosed ? '' : 'WHERE closed = 0'} ORDER BY closed, kind, name`);
}

export function saveJob(db: Db, j: Omit<Job, 'id' | 'closed'> & { closed?: number }, id?: number): number {
  const p = [j.kind, j.name.trim(), j.client?.trim() || null, j.crop?.trim() || null, j.hectares ?? null, j.year ?? null, j.budget_cents ?? null, j.closed ?? 0, j.notes?.trim() || null];
  if (id) {
    db.run('UPDATE jobs SET kind=?, name=?, client=?, crop=?, hectares=?, year=?, budget_cents=?, closed=?, notes=? WHERE id=?', [...p, id]);
    return id;
  }
  return db.run('INSERT INTO jobs (kind, name, client, crop, hectares, year, budget_cents, closed, notes) VALUES (?,?,?,?,?,?,?,?,?)', p);
}

export function deleteJob(db: Db, id: number) {
  db.run('DELETE FROM jobs WHERE id = ?', [id]);
}

export function setTransactionJob(db: Db, txId: number, jobId: number | null) {
  db.run('UPDATE transactions SET job_id = ? WHERE id = ?', [jobId, txId]);
}

// ---------- Diario ----------

export interface WorkInput {
  date: string;
  worker_id: number;
  job_id: number | null;
  activity: string;
  hours: number;
  notes?: string | null;
}

export function addWork(db: Db, w: WorkInput): number {
  const worker = db.get<Worker>('SELECT * FROM workers WHERE id = ?', [w.worker_id]);
  if (!worker) throw new Error('Persona non trovata');
  const cost = Math.round(worker.hourly_cost_cents * w.hours);
  return db.run('INSERT INTO work_log (date, worker_id, job_id, activity, hours, cost_cents, notes) VALUES (?,?,?,?,?,?,?)', [w.date, w.worker_id, w.job_id, w.activity.trim(), w.hours, cost, w.notes?.trim() || null]);
}

export function deleteWork(db: Db, id: number) {
  db.run('DELETE FROM work_log WHERE id = ?', [id]);
}

export function listWork(db: Db, f: { from?: string; to?: string; workerId?: number; jobId?: number; limit?: number } = {}): WorkEntry[] {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (f.from) { where.push('w.date >= ?'); params.push(f.from); }
  if (f.to) { where.push('w.date <= ?'); params.push(f.to); }
  if (f.workerId) { where.push('w.worker_id = ?'); params.push(f.workerId); }
  if (f.jobId) { where.push('w.job_id = ?'); params.push(f.jobId); }
  params.push(f.limit ?? 500);
  return db.all<WorkEntry>(
    `SELECT w.*, p.name AS worker_name, j.name AS job_name FROM work_log w
       JOIN workers p ON p.id = w.worker_id LEFT JOIN jobs j ON j.id = w.job_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY w.date DESC, w.id DESC LIMIT ?`,
    params,
  );
}

/** Attività già usate, per suggerirle (le più frequenti prima). */
export function activitySuggestions(db: Db): string[] {
  return db.all<{ activity: string }>("SELECT activity FROM work_log WHERE activity <> '' GROUP BY activity ORDER BY COUNT(*) DESC LIMIT 30").map((r) => r.activity);
}

/** Giornate lavorate da una persona nell'anno (un giorno conta una volta anche con più righe). */
export function daysWorked(db: Db, workerId: number, year: number): number {
  return db.get<{ n: number }>('SELECT COUNT(DISTINCT date) AS n FROM work_log WHERE worker_id = ? AND substr(date, 1, 4) = ?', [workerId, String(year)])?.n ?? 0;
}

export interface MonthSummaryRow {
  worker_id: number;
  name: string;
  role: WorkerRole;
  days: number;
  hours: number;
  cost_cents: number;
  /** date lavorate, per il riepilogo da mandare al consulente */
  dates: string[];
  year_days: number;
}

export function monthSummary(db: Db, month: string): MonthSummaryRow[] {
  const rows = db.all<{ worker_id: number; name: string; role: WorkerRole; date: string; hours: number; cost: number }>(
    `SELECT w.worker_id, p.name, p.role, w.date, SUM(w.hours) AS hours, SUM(w.cost_cents) AS cost
       FROM work_log w JOIN workers p ON p.id = w.worker_id
      WHERE substr(w.date, 1, 7) = ? GROUP BY w.worker_id, w.date ORDER BY p.name, w.date`,
    [month],
  );
  const map = new Map<number, MonthSummaryRow>();
  for (const r of rows) {
    const m = map.get(r.worker_id) ?? { worker_id: r.worker_id, name: r.name, role: r.role, days: 0, hours: 0, cost_cents: 0, dates: [], year_days: 0 };
    m.days++;
    m.hours += r.hours;
    m.cost_cents += r.cost;
    m.dates.push(r.date);
    map.set(r.worker_id, m);
  }
  const year = Number(month.slice(0, 4));
  return [...map.values()].map((m) => ({ ...m, year_days: daysWorked(db, m.worker_id, year) }));
}

export function monthSummaryCsv(rows: MonthSummaryRow[], month: string): string {
  const head = 'Mese;Persona;Inquadramento;Giornate;Ore;Costo stimato (EUR);Giorni lavorati';
  const lines = rows.map((r) => [month, r.name, roleLabel(r.role), r.days, r.hours.toLocaleString('it-IT'), (r.cost_cents / 100).toFixed(2).replace('.', ','), r.dates.map((d) => Number(d.slice(8, 10))).join(' ')].map((v) => (/[;"\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v)).join(';'));
  return [head, ...lines].join('\r\n');
}

// ---------- Margini ----------

export interface JobMargin {
  job: Job;
  revenue_cents: number;
  costs_cents: number;
  labor_cents: number;
  hours: number;
  margin_cents: number;
  per_hectare_cents: number | null;
  per_hour_cents: number | null;
}

export function jobMargins(db: Db, opts: { year?: number; includeClosed?: boolean } = {}): JobMargin[] {
  const jobs = listJobs(db, opts.includeClosed ?? true);
  const y = opts.year ? String(opts.year) : null;
  return jobs.map((job) => {
    const tx = db.get<{ rev: number | null; cost: number | null }>(
      `SELECT SUM(CASE WHEN amount_cents > 0 THEN amount_cents ELSE 0 END) AS rev, SUM(CASE WHEN amount_cents < 0 THEN -amount_cents ELSE 0 END) AS cost
         FROM transactions WHERE job_id = ? AND is_transfer = 0 ${y ? 'AND substr(date, 1, 4) = ?' : ''}`,
      y ? [job.id, y] : [job.id],
    );
    const lab = db.get<{ c: number | null; h: number | null }>(`SELECT SUM(cost_cents) AS c, SUM(hours) AS h FROM work_log WHERE job_id = ? ${y ? 'AND substr(date, 1, 4) = ?' : ''}`, y ? [job.id, y] : [job.id]);
    const revenue = tx?.rev ?? 0, costs = tx?.cost ?? 0, labor = lab?.c ?? 0, hours = lab?.h ?? 0;
    const margin = revenue - costs - labor;
    return {
      job,
      revenue_cents: revenue,
      costs_cents: costs,
      labor_cents: labor,
      hours,
      margin_cents: margin,
      per_hectare_cents: job.hectares ? Math.round(margin / job.hectares) : null,
      per_hour_cents: hours > 0 ? Math.round((revenue - costs) / hours) : null,
    };
  });
}

export function loagriWarnings(db: Db, today = todayIso()): { worker: Worker; days: number }[] {
  const year = Number(today.slice(0, 4));
  return listWorkers(db)
    .filter((w) => w.role === 'loagri')
    .map((w) => ({ worker: w, days: daysWorked(db, w.id, year) }))
    .filter((x) => x.days >= LOAGRI_MAX_DAYS - 5);
}
