import { euro } from './money';
// Archivio e calcoli per mutui/prestiti, budget, salvadanai, scadenze, previsione e avvisi.
import type { Db } from '../db/database';
import { addDays, addMonths, todayIso } from './dates';
import { listAccounts } from './repo';
import { peopleAlerts, peopleTotals } from './peopleRepo';
import { marketValue } from './investRepo';
import { lastMonths, monthlyFlows } from './reports';
import { imuSchedule } from './fisco';
import { listWarranties } from './extras';
import { isLiquid, isValued, LIQUID_KINDS, type Scope } from './types';
import { addDoubts, fit, listDoubts, pairKey, rejectedPairs, type Candidate, type Fit, type MatchDoubt } from './matching';
import {
  amortization,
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


// ---------- Mutui e prestiti ----------

export type LoanInput = Omit<Loan, 'id' | 'archived'> & { archived?: number };

export function listLoans(db: Db, includeArchived = false): Loan[] {
  return db.all<Loan>(`SELECT * FROM loans ${includeArchived ? '' : 'WHERE archived = 0'} ORDER BY archived, name COLLATE NOCASE`);
}

export function saveLoan(db: Db, l: LoanInput, id?: number): number {
  const p = [l.name.trim(), l.kind, l.lender || null, l.principal_cents, l.annual_rate, l.first_date, l.months, l.method, l.account_id, l.notes || null, l.archived ?? 0, l.freq ?? 1, l.scope ?? null];
  if (id) {
    db.run(
      `UPDATE loans SET name=?, kind=?, lender=?, principal_cents=?, annual_rate=?, first_date=?, months=?, method=?, account_id=?, notes=?, archived=?, freq=?, scope=? WHERE id=?`,
      [...p, id],
    );
    return id;
  }
  return db.run(
    `INSERT INTO loans (name, kind, lender, principal_cents, annual_rate, first_date, months, method, account_id, notes, archived, freq, scope) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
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
  return listLoans(db).map((l) => ({ ...l, status: loanStatus(l, today, settledInstallments(db, l, today)) }));
}

/** Per quanti giorni una rata passata e mai segnata resta da pagare; dopo si dà per addebitata. */
const LATE_RATE_DAYS = 35;

/**
 * Rate da considerare pagate a oggi: quelle abbinate a un movimento o segnate a mano, più quelle passate prima di
 * inserire il finanziamento o da oltre LATE_RATE_DAYS giorni. La rata di oggi, o passata da poco, senza conferma resta
 * da pagare: il debito non scende finché i soldi non sono usciti.
 */
export function settledInstallments(db: Db, l: Loan & { created_at?: string }, today = todayIso()): Set<number> {
  const paid = paidInstallments(db, l.id);
  const since = [addDays(today, -LATE_RATE_DAYS), (l.created_at ?? today).slice(0, 10)].sort()[1];
  for (const r of amortization(l)) if (r.date < today && r.date < since) paid.add(r.n);
  return paid;
}

// ---------- Patrimonio ----------

export interface NetWorth {
  liquidity_cents: number;
  investments_cents: number;
  goals_cents: number;
  debts_cents: number; // debito residuo mutui e prestiti + saldi negativi delle carte di credito
  net_cents: number;
  credits_cents: number; // soldi prestati a persone, ancora da riavere
  vouchers_cents: number; // buoni pasto e welfare: patrimonio ma non liquidità
  savings_cents: number; // conti deposito e libretti (o conti tolti a mano dalla liquidità): patrimonio ma non liquidità
  pension_cents: number; // fondo pensione: patrimonio vincolato, a valore dell'ultimo rendiconto
}

/** Ambito di un finanziamento: esplicito, altrimenti dal conto di addebito. */
export function loanScopeOf(db: Db, l: Loan): Scope {
  if (l.scope) return l.scope;
  if (l.account_id == null) return 'casa';
  return (db.get<{ scope: string }>('SELECT scope FROM accounts WHERE id = ?', [l.account_id])?.scope as Scope) ?? 'casa';
}

/** Ambito di una scadenza: esplicito, altrimenti dalla categoria o dal conto. */
export function reminderScope(db: Db, r: Reminder): Scope {
  if (r.scope) return r.scope;
  const c = r.category_id != null ? db.get<{ scope: string | null }>('SELECT scope FROM categories WHERE id = ?', [r.category_id])?.scope : null;
  if (c) return c as Scope;
  const a = r.account_id != null ? db.get<{ scope: string | null }>('SELECT scope FROM accounts WHERE id = ?', [r.account_id])?.scope : null;
  return (a as Scope) ?? 'casa';
}

export function netWorth(db: Db, today = todayIso(), scope?: Scope | 'tutto' | null, selected?: number[] | null): NetWorth {
  const sc = scope && scope !== 'tutto' ? scope : null;
  const sel = selected && selected.length ? selected : null;
  const accounts = listAccounts(db).filter((a) => a.currency === 'EUR' && (!sc || (a.scope ?? 'casa') === sc) && (!sel || sel.includes(a.id)));
  const liquidity = accounts.filter((a) => isLiquid(a)).reduce((s, a) => s + a.balance_cents, 0);
  const savings = accounts.filter((a) => LIQUID_KINDS.has(a.kind) && !isLiquid(a)).reduce((s, a) => s + a.balance_cents, 0);
  const investments = accounts.filter((a) => a.kind === 'investimenti').reduce((s, a) => s + marketValue(db, a), 0);
  const pension = accounts.filter((a) => a.kind === 'previdenza').reduce((s, a) => s + marketValue(db, a), 0);
  const vouchers = accounts.filter((a) => a.kind === 'buoni').reduce((s, a) => s + Math.max(0, a.balance_cents), 0);
  const otherDebts = accounts.filter((a) => !LIQUID_KINDS.has(a.kind) && !isValued(a.kind) && a.kind !== 'buoni' && a.balance_cents < 0).reduce((s, a) => s - a.balance_cents, 0);
  // con dei conti scelti: solo i finanziamenti legati a quei conti; salvadanai e persone non hanno un conto e restano fuori
  const loans = loansWithStatus(db, today).filter((l) => (!sc || loanScopeOf(db, l) === sc) && (!sel || (l.account_id != null && sel.includes(l.account_id)))).reduce((s, l) => s + l.status.residual_cents, 0);
  const goals = sel ? 0 : listGoals(db, sc).reduce((s, g) => s + g.saved_cents, 0);
  const people = sc === 'impresa' || sel ? { debts_cents: 0, credits_cents: 0 } : peopleTotals(db);
  const debts = loans + otherDebts + people.debts_cents;
  return { liquidity_cents: liquidity, investments_cents: investments, goals_cents: goals, credits_cents: people.credits_cents, vouchers_cents: vouchers, savings_cents: savings, pension_cents: pension, debts_cents: debts, net_cents: liquidity + savings + investments + vouchers + pension + people.credits_cents - debts };
}

// ---------- Budget ----------

export interface BudgetRow {
  category_id: number;
  label: string;
  budget_cents: number; // disponibile nel mese: tetto del mese + riporto
  spent_cents: number;
  base_cents: number; // tetto del mese (quello fisso o quello scritto per questo mese)
  default_cents: number; // tetto fisso di tutti i mesi
  carry_cents: number; // avanzo (+) o sforamento (−) portato dai mesi prima
  rollover: number; // 1 = l'avanzo passa al mese dopo
  custom_month: number; // 1 = per questo mese hai scritto un tetto diverso
}

export function setBudget(db: Db, categoryId: number, cents: number | null) {
  if (!cents) {
    db.run('DELETE FROM budget_months WHERE category_id = ?', [categoryId], false);
    db.run('DELETE FROM budgets WHERE category_id = ?', [categoryId]);
  } else
    db.run(
      "INSERT INTO budgets (category_id, amount_cents, since) VALUES (?, ?, strftime('%Y-%m', 'now')) ON CONFLICT(category_id) DO UPDATE SET amount_cents = excluded.amount_cents",
      [categoryId, cents],
    );
}

/** Riporto dell'avanzo: da questo mese in poi quello che non spendi resta disponibile (e lo sforamento si recupera). */
export function setBudgetRollover(db: Db, categoryId: number, on: boolean, since?: string) {
  db.run('UPDATE budgets SET rollover = ?, since = COALESCE(?, since, ?) WHERE category_id = ?', [on ? 1 : 0, since ?? null, todayIso().slice(0, 7), categoryId]);
}

/** Tetto diverso solo per un mese (es. dicembre con i regali); null torna a quello fisso. */
export function setBudgetMonth(db: Db, categoryId: number, month: string, cents: number | null) {
  if (cents == null) db.run('DELETE FROM budget_months WHERE category_id = ? AND month = ?', [categoryId, month]);
  else db.run('INSERT INTO budget_months (category_id, month, amount_cents) VALUES (?, ?, ?) ON CONFLICT(category_id, month) DO UPDATE SET amount_cents = excluded.amount_cents', [categoryId, month, cents]);
}

function spentIn(db: Db, categoryId: number, month: string): number {
  return Number(
    db.get<{ s: number }>(
      `SELECT COALESCE(SUM(-t.amount_cents), 0) AS s FROM transactions t JOIN categories tc ON tc.id = t.category_id
        WHERE t.is_transfer = 0 AND t.amount_cents < 0 AND substr(t.date, 1, 7) = ? AND (tc.id = ? OR tc.parent_id = ?)`,
      [month, categoryId, categoryId],
    )?.s ?? 0,
  );
}

const nextMonth = (m: string) => addMonths(`${m}-01`, 1, 1).slice(0, 7);

/** Budget del mese: per un gruppo conta la spesa di tutte le sue voci. Con il riporto, al tetto si somma l'avanzo dei mesi prima (al massimo 24). */
export function budgetStatus(db: Db, month: string): BudgetRow[] {
  const rows = db.all<{ category_id: number; label: string; amount_cents: number; rollover: number; since: string | null }>(
    `SELECT b.category_id, CASE WHEN p.id IS NULL THEN c.name ELSE p.name || ' › ' || c.name END AS label, b.amount_cents, b.rollover, b.since
       FROM budgets b JOIN categories c ON c.id = b.category_id LEFT JOIN categories p ON p.id = c.parent_id`,
  );
  const overrides = new Map(db.all<{ category_id: number; month: string; amount_cents: number }>('SELECT * FROM budget_months').map((o) => [`${o.category_id}|${o.month}`, o.amount_cents]));
  const amountOf = (id: number, m: string, def: number) => overrides.get(`${id}|${m}`) ?? def;
  const out = rows.map((r) => {
    const base = amountOf(r.category_id, month, r.amount_cents);
    let carry = 0;
    if (r.rollover && r.since && r.since < month) {
      let m = r.since < addMonths(`${month}-01`, -24, 1).slice(0, 7) ? addMonths(`${month}-01`, -24, 1).slice(0, 7) : r.since;
      for (; m < month; m = nextMonth(m)) carry += amountOf(r.category_id, m, r.amount_cents) - spentIn(db, r.category_id, m);
    }
    return {
      category_id: r.category_id,
      label: r.label,
      base_cents: base,
      default_cents: r.amount_cents,
      carry_cents: carry,
      budget_cents: base + carry,
      spent_cents: spentIn(db, r.category_id, month),
      rollover: r.rollover,
      custom_month: overrides.has(`${r.category_id}|${month}`) ? 1 : 0,
    };
  });
  const ratio = (b: BudgetRow) => (b.budget_cents > 0 ? b.spent_cents / b.budget_cents : Number.POSITIVE_INFINITY);
  return out.sort((a, b) => ratio(b) - ratio(a));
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

export interface BudgetForecast extends BudgetRow {
  projected_cents: number; // previsione a fine mese
  upcoming_cents: number; // scadenze già note da qui a fine mese
  level: 'verde' | 'arancio' | 'rosso';
}

/**
 * Budget con previsione a fine mese: speso finora + scadenze note della categoria + ritmo medio
 * degli ultimi 3 mesi per i giorni che restano. Semaforo: rosso se già superato o se la previsione
 * supera il tetto di oltre il 10%, arancio se lo supera di poco o si arriva oltre il 90%.
 */
export function budgetForecast(db: Db, month: string, today = todayIso()): BudgetForecast[] {
  const [y, m] = month.split('-').map(Number);
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const end = `${month}-${String(dim).padStart(2, '0')}`;
  const isCurrent = today.slice(0, 7) === month;
  const left = isCurrent ? Math.max(0, dim - Number(today.slice(8, 10))) : month > today.slice(0, 7) ? dim : 0;
  const reminders = listReminders(db);
  return budgetStatus(db, month).map((b) => {
    const kids = new Set(db.all<{ id: number }>('SELECT id FROM categories WHERE id = ? OR parent_id = ?', [b.category_id, b.category_id]).map((r) => r.id));
    let upcoming = 0;
    for (const r of reminders) {
      if (r.amount_cents == null || r.amount_cents >= 0 || r.category_id == null || !kids.has(r.category_id)) continue;
      for (const d of occurrences(r, isCurrent ? addDays(today, 1) : `${month}-01`, end)) if (d.slice(0, 7) === month) upcoming += -r.amount_cents;
    }
    const daily = averageSpend(db, b.category_id, today) / 30.44;
    const pace = Math.round(daily * left);
    const projected = b.spent_cents + Math.max(upcoming, pace);
    const ratio = b.budget_cents > 0 ? projected / b.budget_cents : Number.POSITIVE_INFINITY;
    const level: BudgetForecast['level'] = b.spent_cents >= b.budget_cents || ratio > 1.1 ? 'rosso' : ratio > 1 || b.spent_cents >= b.budget_cents * 0.9 ? 'arancio' : 'verde';
    return { ...b, projected_cents: projected, upcoming_cents: upcoming, level };
  });
}

// ---------- Salvadanai ----------

export interface Goal {
  id: number;
  name: string;
  target_cents: number;
  target_date: string | null;
  archived: number;
  saved_cents: number;
  scope: Scope;
}

export function listGoals(db: Db, scope?: Scope | 'tutto' | null): Goal[] {
  const sc = scope && scope !== 'tutto' ? scope : null;
  return db.all<Goal>(
    `SELECT g.*, COALESCE((SELECT SUM(amount_cents) FROM goal_moves m WHERE m.goal_id = g.id), 0) AS saved_cents
       FROM goals g WHERE g.archived = 0 ${sc ? 'AND g.scope = ?' : ''} ORDER BY g.target_date IS NULL, g.target_date, g.name`,
    sc ? [sc] : [],
  );
}

export function saveGoal(db: Db, g: { name: string; target_cents: number; target_date: string | null; scope?: Scope }, id?: number): number {
  if (id) {
    db.run('UPDATE goals SET name = ?, target_cents = ?, target_date = ?, scope = ? WHERE id = ?', [g.name.trim(), g.target_cents, g.target_date, g.scope ?? 'casa', id]);
    return id;
  }
  return db.run('INSERT INTO goals (name, target_cents, target_date, scope) VALUES (?, ?, ?, ?)', [g.name.trim(), g.target_cents, g.target_date, g.scope ?? 'casa']);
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
  const p = [r.title.trim(), r.amount_cents, r.due_date, r.recurrence, r.category_id, r.account_id, r.notice_days, r.notes || null, r.scope ?? null];
  if (id) {
    db.run('UPDATE reminders SET title=?, amount_cents=?, due_date=?, recurrence=?, category_id=?, account_id=?, notice_days=?, notes=?, scope=? WHERE id=?', [...p, id]);
    return id;
  }
  return db.run('INSERT INTO reminders (title, amount_cents, due_date, recurrence, category_id, account_id, notice_days, notes, scope) VALUES (?,?,?,?,?,?,?,?,?)', p);
}

export function deleteReminder(db: Db, id: number) {
  db.run('DELETE FROM reminders WHERE id = ?', [id]);
}

/** Segna come fatta: le ricorrenti passano alla scadenza successiva. Può anche registrare il movimento. */
export function completeReminder(db: Db, id: number, opts: { record?: boolean; date?: string; account_id?: number | null } = {}) {
  const r = db.get<Reminder>('SELECT * FROM reminders WHERE id = ?', [id]);
  if (!r) return;
  const key = `r${r.id}-${r.due_date}`;
  const account = opts.account_id ?? reminderAccount(db, r);
  db.transaction(() => {
    if (opts.record && r.amount_cents && account) {
      db.run(
        `INSERT INTO transactions (account_id, date, amount_cents, description, category_id, category_source) VALUES (?, ?, ?, ?, ?, ?)`,
        [account, opts.date ?? todayIso(), r.amount_cents, r.title, r.category_id, r.category_id ? 'manuale' : null],
        false,
      );
    }
    db.run('DELETE FROM plan_accounts WHERE item_key = ?', [key], false);
    const next = nextDue(r);
    if (next) db.run('UPDATE reminders SET due_date = ? WHERE id = ?', [next, id], false);
    else db.run('UPDATE reminders SET done = 1 WHERE id = ?', [id], false);
  });
}

// ---------- Conto di ogni voce pianificata ----------

/** Conti scelti per una sola voce (chiave dell'agenda → conto, null = nessuno). */
export function plannedAccountOverrides(db: Db): Map<string, number | null> {
  return new Map(db.all<{ item_key: string; account_id: number | null }>('SELECT item_key, account_id FROM plan_accounts').map((r) => [r.item_key, r.account_id] as const));
}

const IMU_ACCOUNT = (scope: Scope) => `imu_account:${scope}`;

/** Conto da cui si pagano gli F24 dell'IMU (uno per ambito), se scelto e ancora esistente. */
export function imuAccount(db: Db, scope: Scope): number | null {
  const id = Number(db.getMeta(IMU_ACCOUNT(scope)) ?? 0);
  return id && db.get<{ id: number }>('SELECT id FROM accounts WHERE id = ?', [id]) ? id : null;
}

/** Conto della prossima scadenza di un promemoria: quello scelto per quella sola volta, se c'è, altrimenti quello della serie. */
export function reminderAccount(db: Db, r: Reminder): number | null {
  const row = db.get<{ account_id: number | null }>('SELECT account_id FROM plan_accounts WHERE item_key = ?', [`r${r.id}-${r.due_date}`]);
  return row ? row.account_id : r.account_id ?? null;
}

/** Chiave comune a tutte le voci della stessa serie (per togliere le scelte singole quando si cambia tutta la serie). */
function seriesPrefix(it: AgendaItem): string {
  if (it.reminder) return `r${it.reminder.id}-`;
  if (it.loan_id != null) return `l${it.loan_id}-`;
  return 'imu';
}

/**
 * Cambia il conto di una voce pianificata. `all` = tutta la serie (la scadenza che si ripete, tutte le rate
 * del finanziamento, tutti gli F24 IMU); altrimenti solo questa voce.
 */
export function setPlannedAccount(db: Db, it: AgendaItem, accountId: number | null, all: boolean) {
  db.transaction(() => {
    if (!all) {
      db.run('INSERT INTO plan_accounts (item_key, account_id) VALUES (?, ?) ON CONFLICT(item_key) DO UPDATE SET account_id = excluded.account_id', [it.key, accountId], false);
      return;
    }
    if (it.reminder) db.run('UPDATE reminders SET account_id = ? WHERE id = ?', [accountId, it.reminder.id], false);
    else if (it.loan_id != null) db.run('UPDATE loans SET account_id = ? WHERE id = ?', [accountId, it.loan_id], false);
    else if (it.source === 'fisco') {
      if (accountId) db.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [IMU_ACCOUNT(it.scope), String(accountId)], false);
      else db.run('DELETE FROM meta WHERE key = ?', [IMU_ACCOUNT(it.scope)], false);
    }
    db.run("DELETE FROM plan_accounts WHERE item_key LIKE ? ESCAPE '\\'", [`${seriesPrefix(it).replace(/[%_\\]/g, '\\$&')}%`], false);
  });
}

/** Quante voci della stessa serie hanno un conto scelto a parte (per dirlo prima di cambiarle tutte). */
export function plannedOverridesInSeries(db: Db, it: AgendaItem): number {
  return db.get<{ n: number }>("SELECT COUNT(*) AS n FROM plan_accounts WHERE item_key LIKE ? ESCAPE '\\' AND item_key <> ?", [`${seriesPrefix(it).replace(/[%_\\]/g, '\\$&')}%`, it.key])?.n ?? 0;
}

// ---------- Agenda: scadenze + rate dei prestiti ----------

export interface AgendaItem {
  key: string;
  date: string;
  title: string;
  amount_cents: number | null;
  source: 'scadenza' | 'rata' | 'fattura' | 'fisco';
  reminder?: Reminder;
  loan_id?: number;
  invoice_id?: number;
  estimated?: boolean;
  scope: Scope;
  /** conto da cui parte (scadenza o rata collegata a un conto), se si sa */
  account_id?: number | null;
  /** il conto è stato scelto solo per questa voce, diverso da quello della serie */
  account_own?: boolean;
}

export function agenda(db: Db, from: string, to: string): AgendaItem[] {
  const items: AgendaItem[] = [];
  const own = plannedAccountOverrides(db);
  const acc = (key: string, series: number | null | undefined) => (own.has(key) ? { account_id: own.get(key) ?? null, account_own: true } : { account_id: series ?? null });
  for (const r of listReminders(db)) {
    const rs = reminderScope(db, r);
    for (const d of occurrences(r, '0000-01-01', to)) {
      if (d < from && d !== r.due_date) continue; // le scadute restano solo come prossima scadenza
      items.push({ key: `r${r.id}-${d}`, date: d, title: r.title, amount_cents: r.amount_cents, source: 'scadenza', reminder: r, scope: rs, ...acc(`r${r.id}-${d}`, r.account_id) });
    }
  }
  for (const l of listLoans(db)) {
    const ls = loanScopeOf(db, l);
    const paid = settledInstallments(db, l, from); // le rate passate da poco e non segnate restano, come le scadenze
    const schedule = amortization(l);
    for (const rata of schedule) {
      if (rata.date > to || paid.has(rata.n)) continue;
      // il numero di rate non è il numero di mesi se le rate sono trimestrali, semestrali o annuali
      items.push({ key: `l${l.id}-${rata.n}`, date: rata.date, title: `${l.name}: rata ${rata.n}/${schedule.length}`, amount_cents: -rata.payment_cents, source: 'rata', loan_id: l.id, scope: ls, ...acc(`l${l.id}-${rata.n}`, l.account_id) });
    }
  }
  // IMU di tutti gli immobili (anche quelli segnati come dell'impresa nelle versioni precedenti)
  for (const y of new Set([Number(from.slice(0, 4)), Number(to.slice(0, 4))])) {
    for (const m of imuSchedule(db, y)) {
      if (m.date < from || m.date > to) continue;
      const key = `imu${m.date}-${m.title}`;
      items.push({ key, date: m.date, title: `F24 · ${m.title}`, amount_cents: -m.cents, source: 'fisco', estimated: false, scope: m.scope, ...acc(key, imuAccount(db, m.scope)) });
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
  const withData = past.filter((m) => m.income_cents || m.expense_cents || m.ext_in_cents || m.ext_out_cents).length;
  const method = withData >= 3 ? 'media' : 'scadenze';
  // per la cassa contano anche le ricariche da/verso tuoi conti non presenti nell'app
  const avgIn = Math.round(past.reduce((s, m) => s + m.income_cents + m.ext_in_cents, 0) / 3);
  const avgOut = Math.round(past.reduce((s, m) => s + m.expense_cents + m.ext_out_cents, 0) / 3);
  const reminders = listReminders(db);
  const loans = loansWithStatus(db, today);
  const out: ForecastMonth[] = [];
  let bal = start;
  for (let k = 0; k < n; k++) {
    const month = addMonths(today, k, 1).slice(0, 7);
    const from = k === 0 ? addDays(today, 1) : `${month}-01`;
    const to = `${month}-31`;
    let known = 0;
    for (const r of reminders) {
      if (!r.amount_cents) continue;
      // scaduta, o di oggi, e non ancora segnata: i soldi non si sono mossi, quindi conta nel mese in corso
      if (k === 0 && !r.done && r.due_date <= today && (method === 'scadenze' || r.recurrence !== 'mensile')) known += r.amount_cents;
      if (method === 'media' && r.recurrence === 'mensile') continue;
      known += occurrences(r, from, to).length * r.amount_cents;
    }
    if (method === 'scadenze') {
      for (const l of loans) for (const rata of l.status.unpaid) if ((k === 0 || rata.date >= from) && rata.date <= to) known -= rata.payment_cents;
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
  scope?: Scope; // assente = vale per tutti e due
}

export function alerts(db: Db, today = todayIso()): Alert[] {
  const out: Alert[] = [];
  for (const r of listReminders(db)) {
    const d = daysUntil(r.due_date, today);
    const amount = r.amount_cents ? ` (${euro(Math.abs(r.amount_cents) / 100)})` : '';
    if (d < 0) out.push({ level: 'rosso', text: `${r.title}${amount}: scaduta da ${-d} ${-d === 1 ? 'giorno' : 'giorni'}`, target: 'piano', scope: reminderScope(db, r) });
    else if (d <= r.notice_days) out.push({ level: 'arancio', text: `${r.title}${amount}: ${d === 0 ? 'scade oggi' : d === 1 ? 'scade domani' : `scade tra ${d} giorni`}`, target: 'piano', scope: reminderScope(db, r) });
  }
  for (const l of loansWithStatus(db, today)) {
    const next = l.status.next;
    if (!next) continue;
    const d = daysUntil(next.date, today);
    if (d <= 5) out.push({ level: d < 0 ? 'rosso' : 'info', text: `${l.name}: rata di ${euro(next.payment_cents / 100)} ${d < 0 ? `scaduta da ${-d} ${-d === 1 ? 'giorno' : 'giorni'}` : d === 0 ? 'oggi' : d === 1 ? 'domani' : `tra ${d} giorni`}`, target: 'piano', scope: loanScopeOf(db, l) });
  }
  for (const b of budgetForecast(db, today.slice(0, 7), today)) {
    const eur = (c: number) => euro(c / 100);
    if (b.budget_cents <= 0) out.push({ level: 'rosso', text: `Budget ${b.label}: lo sforamento dei mesi scorsi ha già consumato il tetto di questo mese`, target: 'piano' });
    else if (b.spent_cents >= b.budget_cents) out.push({ level: 'rosso', text: `Budget ${b.label} superato: ${Math.round((b.spent_cents / b.budget_cents) * 100)}%`, target: 'piano' });
    else if (b.level !== 'verde') out.push({ level: b.level === 'rosso' ? 'rosso' : 'arancio', text: `Budget ${b.label}${b.spent_cents >= b.budget_cents * 0.9 ? ` quasi finito (${Math.round((b.spent_cents / b.budget_cents) * 100)}%)` : ''}: a questo ritmo arrivi a ${eur(b.projected_cents)} su ${eur(b.budget_cents)}`, target: 'piano' });
  }
  const doubts = new Set(listDoubts(db).map((d) => d.tx_id)).size;
  if (doubts) out.push({ level: 'arancio', text: `Sono indeciso su ${doubts === 1 ? 'un movimento' : `${doubts} movimenti`}: ${doubts === 1 ? 'è il pagamento' : 'sono pagamenti'} di un abbonamento o di una scadenza? Confermalo in Piano`, target: 'piano' });
  for (const a of peopleAlerts(db, today)) out.push({ ...a, target: 'conti', scope: 'casa' });
  for (const w of listWarranties(db, today)) {
    if (w.days_left > 30) break;
    out.push({ level: 'info', text: `Garanzia di “${w.description || 'acquisto'}” ${w.days_left === 0 ? 'scade oggi' : `scade tra ${w.days_left} giorni`}: se ha difetti, segnalali ora`, target: 'movimenti' });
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
    const amount = r.amount_cents ? ` ${euro(r.amount_cents / 100)}` : '';
    events.push({ uid: `reminder-${r.id}`, date: r.due_date, title: `${r.title}${amount}`, description: r.notes ?? undefined, rrule: reminderRrule(r.recurrence), alarmDays: r.notice_days });
  }
  for (const l of listLoans(db)) {
    for (const rata of loanStatus(l, today).schedule) {
      if (rata.date < today || rata.date > addMonths(today, 12)) continue;
      events.push({ uid: `loan-${l.id}-${rata.n}`, date: rata.date, title: `Rata ${l.name} ${euro(rata.payment_cents / 100)}`, alarmDays: 2 });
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

// ---------- Abbinamento automatico: movimenti importati ↔ scadenze e rate ----------

const LOAN_CATEGORY: Record<string, string> = {
  mutuo: 'Casa › Mutuo',
  prestito: 'Debiti e finanziamenti › Prestito personale',
  finanziamento: 'Debiti e finanziamenti › Prestito personale',
  cessione: 'Debiti e finanziamenti › Cessione del quinto',
};

const DIRECT_DEBIT = /\b(sdd|rid|addebito diretto|addebito sepa|direct debit|domiciliazione|domiciliata)\b/i;

export const IMPRESA_LOAN_CATEGORY = 'Impresa: costi › Rate dei finanziamenti';

export interface MatchResult {
  reminders: number;
  installments: number;
  /** movimenti su cui l'app è indecisa: li fa confermare (vedi matching.ts) */
  doubts?: number;
}

/**
 * Riconosce tra i movimenti nuovi i pagamenti di scadenze, abbonamenti e rate.
 * Rate: stesso segno, importo entro 1 € e data entro 7 giorni.
 * Scadenze e abbonamenti (regole in matching.ts):
 *  1. nome simile + importo entro il 3% o 1 € + data entro 10 giorni → abbinato da solo;
 *  2. nome diverso ma importo e data vicini → da solo solo se è l'unico candidato (non per gli abbonamenti);
 *  3. il resto plausibile (più candidati, nome simile ma prezzo cambiato o data lontana) → "dubbio" da confermare.
 * La scadenza ricorrente passa alla successiva; il movimento senza categoria prende quella della scadenza.
 */
export function matchPlans(db: Db, txIds: number[]): MatchResult {
  if (!txIds.length) return { reminders: 0, installments: 0, doubts: 0 };
  const txs = db.all<{ id: number; account_id: number; date: string; amount_cents: number; category_id: number | null }>(
    `SELECT id, account_id, date, amount_cents, category_id FROM transactions
      WHERE id IN (${txIds.map(() => '?').join(',')}) AND is_transfer = 0 AND plan_ref IS NULL ORDER BY date`,
    txIds,
  );
  const used = new Set<number>();
  const labels = new Map(db.all<{ id: number; label: string }>(
    `SELECT c.id, p.name || ' › ' || c.name AS label FROM categories c JOIN categories p ON p.id = c.parent_id`,
  ).map((c) => [c.label, c.id]));
  let reminders = 0;
  let installments = 0;
  let doubtCount = 0;
  const near = (a: number, b: number, tol: number) => Math.abs(Math.abs(a) - Math.abs(b)) <= tol && Math.sign(a) === Math.sign(b);
  const dist = (a: string, b: string) => Math.abs((Date.parse(a) - Date.parse(b)) / 86400000);

  const own = plannedAccountOverrides(db);
  const accOf = (key: string, series: number | null | undefined) => (own.has(key) ? own.get(key) ?? null : series ?? null);
  db.transaction(() => {
    // rate dei finanziamenti
    for (const l of listLoans(db)) {
      const sched = loanStatus(l).schedule;
      const already = new Set(db.all<{ plan_ref: string }>("SELECT plan_ref FROM transactions WHERE plan_ref LIKE ?", [`l:${l.id}:%`]).map((r) => r.plan_ref));
      for (const rata of sched) {
        const ref = `l:${l.id}:${rata.n}`;
        if (already.has(ref)) continue;
        const la = accOf(`l${l.id}-${rata.n}`, l.account_id);
        const tx = txs.find((t) => !used.has(t.id) && (!la || t.account_id === la) && near(t.amount_cents, -rata.payment_cents, 100) && dist(t.date, rata.date) <= 7);
        if (!tx) continue;
        used.add(tx.id);
        installments++;
        // un finanziamento dell'impresa non va su una categoria di casa (sarebbe un prelievo del titolare)
        const label = loanScopeOf(db, l) === 'impresa' ? IMPRESA_LOAN_CATEGORY : LOAN_CATEGORY[l.kind] ?? '';
        const cat = tx.category_id ?? labels.get(label) ?? null;
        db.run("UPDATE transactions SET plan_ref = ?, category_id = ?, category_source = CASE WHEN category_id IS NULL AND ? IS NOT NULL THEN 'regola' ELSE category_source END WHERE id = ?", [ref, cat, cat, tx.id], false);
      }
    }
    // scadenze e abbonamenti: tolleranza su importo e data, nome simile; nel dubbio si chiede
    const txFull = db.all<Candidate>(
      `SELECT id, account_id, date, amount_cents, description FROM transactions WHERE id IN (${txs.map(() => '?').join(',') || 'NULL'})`,
      txs.map((t) => t.id),
    );
    const byId = new Map(txFull.map((t) => [t.id, t]));
    const rejected = rejectedPairs(db);
    const pay = (r: Reminder, tx: { id: number; category_id: number | null }) => {
      used.add(tx.id);
      reminders++;
      const cat = tx.category_id ?? r.category_id;
      db.run("UPDATE transactions SET plan_ref = ?, category_id = ?, category_source = CASE WHEN category_id IS NULL AND ? IS NOT NULL THEN 'regola' ELSE category_source END WHERE id = ?", [`r:${r.id}:${r.due_date}`, cat, cat, tx.id], false);
      const next = nextDue(r);
      if (next) db.run('UPDATE reminders SET due_date = ? WHERE id = ?', [next, r.id], false);
      else db.run('UPDATE reminders SET done = 1 WHERE id = ?', [r.id], false);
      return next;
    };
    const fits = (r: Reminder) => {
      const ra = accOf(`r${r.id}-${r.due_date}`, r.account_id);
      return txs
        .filter((t) => !used.has(t.id) && !rejected.has(pairKey(t.id, r.id)))
        .map((t) => ({ t, f: fit(r, r.due_date, byId.get(t.id)!, ra) }))
        .filter((x): x is { t: typeof txs[number]; f: Fit } => !!x.f)
        .sort((a, b) => a.f.score - b.f.score);
    };
    const sure = (f: Fit) => f.amount === 'vicino' && f.date === 'vicino';
    // si scorre finché il movimento paga la prossima scadenza (anche più rate arretrate)
    const run = (r0: Reminder, accept: (r: Reminder, c: { t: typeof txs[number]; f: Fit }[]) => typeof txs[number] | null) => {
      let r = r0;
      for (let guard = 0; guard < 24; guard++) {
        const tx = accept(r, fits(r));
        if (!tx) return r;
        const next = pay(r, tx);
        if (!next) return null;
        r = { ...r, due_date: next };
      }
      return r;
    };
    const open = new Map<number, Reminder>(listReminders(db).filter((r) => r.amount_cents).map((r) => [r.id, r]));
    // 1. nome simile, importo e data vicini: sicuro (fra più movimenti vince il più somigliante)
    for (const [id, r0] of open) {
      const r = run(r0, (_r, c) => c.find((x) => x.f.name === 'forte' && sure(x.f))?.t ?? null);
      if (r) open.set(id, r); else open.delete(id);
    }
    // 2. nome diverso ma importo e data vicini: sicuro solo se non ci sono alternative.
    //    Per un abbonamento il nome conta: senza nome simile si chiede.
    const closeFor = (t: typeof txs[number], except: number) =>
      [...open.values()].some((o) => o.id !== except && fits(o).some((x) => x.t.id === t.id && sure(x.f)));
    for (const [id, r0] of open) {
      if (r0.kind === 'abbonamento' || r0.sub_key) continue;
      const r = run(r0, (rr, c) => {
        let ok = c.filter((x) => sure(x.f));
        // tra più movimenti uguali, una bolletta si paga di solito con addebito diretto (SDD/RID)
        if (ok.length > 1) ok = ok.filter((x) => DIRECT_DEBIT.test(byId.get(x.t.id)!.description));
        return ok.length === 1 && !closeFor(ok[0].t, rr.id) ? ok[0].t : null;
      });
      if (r) open.set(id, r); else open.delete(id);
    }
    // 3. il resto plausibile diventa una domanda: "Sono indeciso: questo movimento è X?"
    const doubts: MatchDoubt[] = [];
    for (const r of open.values()) {
      for (const { t, f } of fits(r)) {
        if (!sure(f) && f.name !== 'forte') continue; // importo o data lontani e nome diverso: non è lui
        const why = f.name === 'forte'
          ? f.amount === 'largo' ? 'il nome somiglia ma l\'importo è diverso' : 'il nome somiglia ma la data è lontana'
          : 'importo e data tornano ma il nome è diverso';
        doubts.push({ tx_id: t.id, reminder_id: r.id, due_date: r.due_date, reason: why });
      }
    }
    addDoubts(db, doubts);
    doubtCount = new Set(doubts.map((d) => d.tx_id)).size;
  });
  return { reminders, installments, doubts: doubtCount };
}

const PAID_KEY = (loanId: number) => `paid_installments:${loanId}`;

/** Rate segnate a mano come pagate, senza movimento (arriverà con l'import). */
export function markedInstallments(db: Db, loanId: number): number[] {
  try {
    return JSON.parse(db.getMeta(PAID_KEY(loanId)) ?? '[]') as number[];
  } catch {
    return [];
  }
}

/** Rate già pagate: abbinate a un movimento, oppure segnate a mano (numeri di rata). */
export function paidInstallments(db: Db, loanId: number): Set<number> {
  const matched = db.all<{ plan_ref: string }>('SELECT plan_ref FROM transactions WHERE plan_ref LIKE ?', [`l:${loanId}:%`]).map((r) => Number(r.plan_ref.split(':')[2]));
  return new Set([...matched, ...markedInstallments(db, loanId)]);
}

/** Segna pagata una rata dell'agenda (chiave "l<id>-<n>"); può anche registrare il movimento. */
export function completeInstallment(db: Db, it: AgendaItem, opts: { record?: boolean; date?: string; account_id?: number | null } = {}) {
  const loanId = it.loan_id;
  if (loanId == null) return;
  const account = opts.account_id ?? it.account_id;
  const n = Number(it.key.split('-')[1]);
  const loan = listLoans(db).find((l) => l.id === loanId);
  if (!loan || paidInstallments(db, loanId).has(n)) return;
  db.transaction(() => {
    if (opts.record && account != null && it.amount_cents) {
      const label = loanScopeOf(db, loan) === 'impresa' ? IMPRESA_LOAN_CATEGORY : LOAN_CATEGORY[loan.kind] ?? '';
      const cat = db.get<{ id: number }>(`SELECT c.id FROM categories c JOIN categories p ON p.id = c.parent_id WHERE p.name || ' › ' || c.name = ?`, [label])?.id ?? null;
      db.run(
        'INSERT INTO transactions (account_id, date, amount_cents, description, category_id, category_source, plan_ref) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [account, opts.date ?? todayIso(), it.amount_cents, it.title, cat, cat ? 'regola' : null, `l:${loanId}:${n}`],
        false,
      );
    } else {
      db.setMeta(PAID_KEY(loanId), JSON.stringify([...markedInstallments(db, loanId), n]));
    }
    db.run('DELETE FROM plan_accounts WHERE item_key = ?', [it.key], false);
  });
}

/** Annulla "Fatto" su una rata segnata a mano: torna nell'agenda e nella liquidità impegnata. */
export function unmarkInstallment(db: Db, loanId: number, n: number) {
  db.setMeta(PAID_KEY(loanId), JSON.stringify(markedInstallments(db, loanId).filter((x) => x !== n)));
}

/**
 * Scadenze ricorrenti scritte a mano che sembrano la stessa spesa di un affitto, noleggio o abbonamento
 * appena salvato (stesso importo, nome simile o, per la casa, "affitto/condominio"): chi usa l'app può eliminarle.
 */
export function similarReminders(db: Db, o: { title: string; amounts: number[]; home?: boolean; excludeId: number }): Reminder[] {
  const words = (s: string) => s.toLowerCase().split(/[^a-zàèéìòù0-9]+/).filter((w) => w.length > 3);
  const mine = words(o.title);
  return listReminders(db).filter((r) => {
    if (r.id === o.excludeId || r.kind || r.recurrence === 'nessuna' || !r.amount_cents || r.amount_cents >= 0) return false;
    const want = -r.amount_cents;
    const sameAmount = o.amounts.some((a) => a > 0 && Math.abs(a - want) <= Math.max(100, a * 0.03));
    const sameName = words(r.title).some((w) => mine.includes(w));
    return sameAmount || sameName || (!!o.home && /affitt|canone|condomin|pigion/i.test(r.title));
  });
}
