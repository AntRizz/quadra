// Archivio e calcoli per mutui/prestiti, budget, salvadanai, scadenze, previsione e avvisi.
import type { Db } from '../db/database';
import { addDays, addMonths, todayIso } from './dates';
import { listAccounts } from './repo';
import { lastMonths, monthlyFlows } from './reports';
import {
  buildIcs,
  daysUntil,
  loanStatus,
  nextDue,
  occurrences,
  reminderRrule,
  type IcsEvent,
  type Loan,
  type LoanStatus,
  type Reminder,
} from './plans';

const LIQUID = new Set(['conto', 'carta', 'prepagata', 'contanti', 'pagamenti', 'risparmio']);

// ---------- Mutui e prestiti ----------

export type LoanInput = Omit<Loan, 'id' | 'archived'> & { archived?: number };

export function listLoans(db: Db, includeArchived = false): Loan[] {
  return db.all<Loan>(`SELECT * FROM loans ${includeArchived ? '' : 'WHERE archived = 0'} ORDER BY archived, name COLLATE NOCASE`);
}

export function saveLoan(db: Db, l: LoanInput, id?: number): number {
  const p = [l.name.trim(), l.kind, l.lender || null, l.principal_cents, l.annual_rate, l.first_date, l.months, l.method, l.account_id, l.notes || null, l.archived ?? 0];
  if (id) {
    db.run(
      `UPDATE loans SET name=?, kind=?, lender=?, principal_cents=?, annual_rate=?, first_date=?, months=?, method=?, account_id=?, notes=?, archived=? WHERE id=?`,
      [...p, id],
    );
    return id;
  }
  return db.run(
    `INSERT INTO loans (name, kind, lender, principal_cents, annual_rate, first_date, months, method, account_id, notes, archived) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    p,
  );
}

export function deleteLoan(db: Db, id: number) {
  db.run('DELETE FROM loans WHERE id = ?', [id]);
}

export interface LoanWithStatus extends Loan {
  status: LoanStatus;
}

export function loansWithStatus(db: Db, today = todayIso()): LoanWithStatus[] {
  return listLoans(db).map((l) => ({ ...l, status: loanStatus(l, today) }));
}

// ---------- Patrimonio ----------

export interface NetWorth {
  liquidity_cents: number;
  investments_cents: number;
  goals_cents: number;
  debts_cents: number; // debito residuo mutui e prestiti + saldi negativi delle carte di credito
  net_cents: number;
}

export function netWorth(db: Db, today = todayIso()): NetWorth {
  const accounts = listAccounts(db).filter((a) => a.currency === 'EUR');
  const liquidity = accounts.filter((a) => LIQUID.has(a.kind)).reduce((s, a) => s + a.balance_cents, 0);
  const investments = accounts.filter((a) => a.kind === 'investimenti').reduce((s, a) => s + a.balance_cents, 0);
  const otherDebts = accounts.filter((a) => !LIQUID.has(a.kind) && a.kind !== 'investimenti' && a.balance_cents < 0).reduce((s, a) => s - a.balance_cents, 0);
  const loans = loansWithStatus(db, today).reduce((s, l) => s + l.status.residual_cents, 0);
  const goals = listGoals(db).reduce((s, g) => s + g.saved_cents, 0);
  const debts = loans + otherDebts;
  return { liquidity_cents: liquidity, investments_cents: investments, goals_cents: goals, debts_cents: debts, net_cents: liquidity + investments - debts };
}

// ---------- Budget ----------

export interface BudgetRow {
  category_id: number;
  label: string;
  budget_cents: number;
  spent_cents: number;
}

export function setBudget(db: Db, categoryId: number, cents: number | null) {
  if (!cents) db.run('DELETE FROM budgets WHERE category_id = ?', [categoryId]);
  else db.run('INSERT INTO budgets (category_id, amount_cents) VALUES (?, ?) ON CONFLICT(category_id) DO UPDATE SET amount_cents = excluded.amount_cents', [categoryId, cents]);
}

/** Budget del mese: per un gruppo conta la spesa di tutte le sue voci. */
export function budgetStatus(db: Db, month: string): BudgetRow[] {
  return db.all<BudgetRow>(
    `SELECT b.category_id, CASE WHEN p.id IS NULL THEN c.name ELSE p.name || ' › ' || c.name END AS label, b.amount_cents AS budget_cents,
            COALESCE((SELECT SUM(-t.amount_cents) FROM transactions t
                       JOIN categories tc ON tc.id = t.category_id
                      WHERE t.is_transfer = 0 AND t.amount_cents < 0 AND substr(t.date, 1, 7) = ?
                        AND (tc.id = b.category_id OR tc.parent_id = b.category_id)), 0) AS spent_cents
       FROM budgets b JOIN categories c ON c.id = b.category_id LEFT JOIN categories p ON p.id = c.parent_id
      ORDER BY spent_cents * 1.0 / b.amount_cents DESC`,
    [month],
  );
}

/** Spesa media mensile degli ultimi 3 mesi completi per categoria: base per proporre un budget. */
export function averageSpend(db: Db, categoryId: number, today = todayIso()): number {
  const months = lastMonths(4, today).slice(0, 3);
  const r = db.get<{ s: number }>(
    `SELECT COALESCE(SUM(-t.amount_cents), 0) AS s FROM transactions t JOIN categories c ON c.id = t.category_id
      WHERE t.is_transfer = 0 AND t.amount_cents < 0 AND substr(t.date, 1, 7) BETWEEN ? AND ? AND (c.id = ? OR c.parent_id = ?)`,
    [months[0], months[2], categoryId, categoryId],
  );
  return Math.round(Number(r?.s ?? 0) / 3);
}

// ---------- Salvadanai ----------

export interface Goal {
  id: number;
  name: string;
  target_cents: number;
  target_date: string | null;
  archived: number;
  saved_cents: number;
}

export function listGoals(db: Db): Goal[] {
  return db.all<Goal>(
    `SELECT g.*, COALESCE((SELECT SUM(amount_cents) FROM goal_moves m WHERE m.goal_id = g.id), 0) AS saved_cents
       FROM goals g WHERE g.archived = 0 ORDER BY g.target_date IS NULL, g.target_date, g.name`,
  );
}

export function saveGoal(db: Db, g: { name: string; target_cents: number; target_date: string | null }, id?: number): number {
  if (id) {
    db.run('UPDATE goals SET name = ?, target_cents = ?, target_date = ? WHERE id = ?', [g.name.trim(), g.target_cents, g.target_date, id]);
    return id;
  }
  return db.run('INSERT INTO goals (name, target_cents, target_date) VALUES (?, ?, ?)', [g.name.trim(), g.target_cents, g.target_date]);
}

export function deleteGoal(db: Db, id: number) {
  db.run('DELETE FROM goals WHERE id = ?', [id]);
}

export function addGoalMove(db: Db, goalId: number, amount_cents: number, date = todayIso(), note: string | null = null) {
  db.run('INSERT INTO goal_moves (goal_id, date, amount_cents, note) VALUES (?, ?, ?, ?)', [goalId, date, amount_cents, note]);
}

/** Quanto mettere da parte al mese per arrivare all'obiettivo in tempo. */
export function monthlyNeeded(g: Goal, today = todayIso()): number | null {
  if (!g.target_date) return null;
  const missing = g.target_cents - g.saved_cents;
  if (missing <= 0) return 0;
  const [y1, m1] = today.split('-').map(Number);
  const [y2, m2] = g.target_date.split('-').map(Number);
  const months = Math.max(1, (y2 - y1) * 12 + (m2 - m1));
  return Math.ceil(missing / months);
}

// ---------- Scadenze ----------

export type ReminderInput = Omit<Reminder, 'id' | 'done'>;

export function listReminders(db: Db): Reminder[] {
  return db.all<Reminder>('SELECT * FROM reminders WHERE done = 0 ORDER BY due_date');
}

export function saveReminder(db: Db, r: ReminderInput, id?: number): number {
  const p = [r.title.trim(), r.amount_cents, r.due_date, r.recurrence, r.category_id, r.account_id, r.notice_days, r.notes || null];
  if (id) {
    db.run('UPDATE reminders SET title=?, amount_cents=?, due_date=?, recurrence=?, category_id=?, account_id=?, notice_days=?, notes=? WHERE id=?', [...p, id]);
    return id;
  }
  return db.run('INSERT INTO reminders (title, amount_cents, due_date, recurrence, category_id, account_id, notice_days, notes) VALUES (?,?,?,?,?,?,?,?)', p);
}

export function deleteReminder(db: Db, id: number) {
  db.run('DELETE FROM reminders WHERE id = ?', [id]);
}

/** Segna come fatta: le ricorrenti passano alla scadenza successiva. Può anche registrare il movimento. */
export function completeReminder(db: Db, id: number, opts: { record?: boolean; date?: string } = {}) {
  const r = db.get<Reminder>('SELECT * FROM reminders WHERE id = ?', [id]);
  if (!r) return;
  db.transaction(() => {
    if (opts.record && r.amount_cents && r.account_id) {
      db.run(
        `INSERT INTO transactions (account_id, date, amount_cents, description, category_id, category_source) VALUES (?, ?, ?, ?, ?, ?)`,
        [r.account_id, opts.date ?? todayIso(), r.amount_cents, r.title, r.category_id, r.category_id ? 'manuale' : null],
        false,
      );
    }
    const next = nextDue(r);
    if (next) db.run('UPDATE reminders SET due_date = ? WHERE id = ?', [next, id], false);
    else db.run('UPDATE reminders SET done = 1 WHERE id = ?', [id], false);
  });
}

// ---------- Agenda: scadenze + rate dei prestiti ----------

export interface AgendaItem {
  key: string;
  date: string;
  title: string;
  amount_cents: number | null;
  source: 'scadenza' | 'rata';
  reminder?: Reminder;
  loan_id?: number;
}

export function agenda(db: Db, from: string, to: string): AgendaItem[] {
  const items: AgendaItem[] = [];
  for (const r of listReminders(db)) {
    for (const d of occurrences(r, '0000-01-01', to)) {
      if (d < from && d !== r.due_date) continue; // le scadute restano solo come prossima scadenza
      items.push({ key: `r${r.id}-${d}`, date: d, title: r.title, amount_cents: r.amount_cents, source: 'scadenza', reminder: r });
    }
  }
  for (const l of listLoans(db)) {
    for (const rata of loanStatus(l, addDays(from, -1)).schedule) {
      if (rata.date < from || rata.date > to) continue;
      items.push({ key: `l${l.id}-${rata.n}`, date: rata.date, title: `${l.name}: rata ${rata.n}/${l.months}`, amount_cents: -rata.payment_cents, source: 'rata', loan_id: l.id });
    }
  }
  return items.sort((a, b) => a.date.localeCompare(b.date));
}

// ---------- Previsione di cassa ----------

export interface ForecastMonth {
  month: string;
  base_net_cents: number;
  known_cents: number;
  balance_cents: number;
}

export interface Forecast {
  start_cents: number;
  method: 'media' | 'scadenze';
  avg_income_cents: number;
  avg_expense_cents: number;
  months: ForecastMonth[];
}

/**
 * Previsione della liquidità a fine mese per i prossimi n mesi.
 * Con almeno 3 mesi di storico: media netta degli ultimi 3 mesi completi + scadenze non mensili
 * (bollo, IMU, assicurazioni…), che la media non coglie. Le uscite mensili e le rate sono già nella media.
 * Con meno storico: solo scadenze e rate note.
 */
export function forecast(db: Db, n = 6, today = todayIso()): Forecast {
  const start = netWorth(db, today).liquidity_cents;
  const past = monthlyFlows(db, lastMonths(4, today).slice(0, 3));
  const withData = past.filter((m) => m.income_cents || m.expense_cents).length;
  const method = withData >= 3 ? 'media' : 'scadenze';
  const avgIn = Math.round(past.reduce((s, m) => s + m.income_cents, 0) / 3);
  const avgOut = Math.round(past.reduce((s, m) => s + m.expense_cents, 0) / 3);
  const reminders = listReminders(db);
  const loans = listLoans(db);
  const out: ForecastMonth[] = [];
  let bal = start;
  for (let k = 0; k < n; k++) {
    const month = addMonths(today, k, 1).slice(0, 7);
    const from = k === 0 ? addDays(today, 1) : `${month}-01`;
    const to = `${month}-31`;
    let known = 0;
    for (const r of reminders) {
      if (!r.amount_cents) continue;
      if (method === 'media' && r.recurrence === 'mensile') continue;
      known += occurrences(r, from, to).length * r.amount_cents;
    }
    if (method === 'scadenze') {
      for (const l of loans) for (const rata of loanStatus(l, today).schedule) if (rata.date >= from && rata.date <= to) known -= rata.payment_cents;
    }
    // il mese in corso conta solo per la parte che manca
    const share = k === 0 ? Math.max(0, 1 - Number(today.slice(8, 10)) / 30) : 1;
    const base = method === 'media' ? Math.round((avgIn - avgOut) * share) : 0;
    bal += base + known;
    out.push({ month, base_net_cents: base, known_cents: known, balance_cents: bal });
  }
  return { start_cents: start, method, avg_income_cents: avgIn, avg_expense_cents: avgOut, months: out };
}

// ---------- Avvisi ----------

export interface Alert {
  level: 'rosso' | 'arancio' | 'info';
  text: string;
  target: 'piano' | 'movimenti' | 'conti' | 'altro';
}

export function alerts(db: Db, today = todayIso()): Alert[] {
  const out: Alert[] = [];
  for (const r of listReminders(db)) {
    const d = daysUntil(r.due_date, today);
    const amount = r.amount_cents ? ` (${(Math.abs(r.amount_cents) / 100).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' })})` : '';
    if (d < 0) out.push({ level: 'rosso', text: `${r.title}${amount}: scaduta da ${-d} ${-d === 1 ? 'giorno' : 'giorni'}`, target: 'piano' });
    else if (d <= r.notice_days) out.push({ level: 'arancio', text: `${r.title}${amount}: ${d === 0 ? 'scade oggi' : d === 1 ? 'scade domani' : `scade tra ${d} giorni`}`, target: 'piano' });
  }
  for (const l of loansWithStatus(db, today)) {
    const next = l.status.next;
    if (!next) continue;
    const d = daysUntil(next.date, today);
    if (d <= 5) out.push({ level: 'info', text: `${l.name}: rata di ${(next.payment_cents / 100).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' })} ${d === 0 ? 'oggi' : `tra ${d} giorni`}`, target: 'piano' });
  }
  for (const b of budgetStatus(db, today.slice(0, 7))) {
    const p = b.spent_cents / b.budget_cents;
    if (p >= 1) out.push({ level: 'rosso', text: `Budget ${b.label} superato: ${Math.round(p * 100)}%`, target: 'piano' });
    else if (p >= 0.9) out.push({ level: 'arancio', text: `Budget ${b.label} quasi finito: ${Math.round(p * 100)}%`, target: 'piano' });
  }
  const f = forecast(db, 3, today);
  const neg = f.months.find((m) => m.balance_cents < 0);
  if (neg && f.start_cents > 0) out.push({ level: 'arancio', text: `La previsione va sotto zero a fine ${neg.month.slice(5)}/${neg.month.slice(0, 4)}`, target: 'piano' });
  const order = { rosso: 0, arancio: 1, info: 2 };
  return out.sort((a, b) => order[a.level] - order[b.level]);
}

// ---------- Calendario ----------

export function calendarIcs(db: Db, today = todayIso()): string {
  const events: IcsEvent[] = [];
  for (const r of listReminders(db)) {
    const amount = r.amount_cents ? ` ${(r.amount_cents / 100).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' })}` : '';
    events.push({ uid: `reminder-${r.id}`, date: r.due_date, title: `${r.title}${amount}`, description: r.notes ?? undefined, rrule: reminderRrule(r.recurrence), alarmDays: r.notice_days });
  }
  for (const l of listLoans(db)) {
    for (const rata of loanStatus(l, today).schedule) {
      if (rata.date < today || rata.date > addMonths(today, 12)) continue;
      events.push({ uid: `loan-${l.id}-${rata.n}`, date: rata.date, title: `Rata ${l.name} ${(rata.payment_cents / 100).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' })}`, alarmDays: 2 });
    }
  }
  return buildIcs(events);
}

// ---------- Giroconti verso se stessi ----------

export function ownerName(db: Db): string {
  return db.getMeta('owner_name') ?? '';
}
export function setOwnerName(db: Db, name: string) {
  db.setMeta('owner_name', name.trim());
}
