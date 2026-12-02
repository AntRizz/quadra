// Obiettivi con quota mensile (come le "buste" di Pennii) e "Ti restano da spendere" del mese.
// Le quote e l'entrata attesa stanno nei meta del database: viaggiano con il backup e non cambiano lo schema.
import type { Db } from '../db/database';
import { addDays, addMonths, daysBetween, todayIso } from './dates';
import { addGoalMove, agenda, listGoals, type Goal } from './planRepo';
import * as st from './stats';

// ---------- Entrata attesa ----------

export interface IncomePlan {
  /** quanto arriva di solito al mese (netto) */
  amount_cents: number;
  /** giorno del mese in cui arriva (1–31); null = non fisso */
  day: number | null;
  /** 'mensile' | 'quindicinale' | 'settimanale' | 'irregolare' */
  freq: 'mensile' | 'quindicinale' | 'settimanale' | 'irregolare';
}

export function incomePlan(db: Db): IncomePlan | null {
  try {
    const v = JSON.parse(db.getMeta('income_plan') ?? 'null') as IncomePlan | null;
    return v && v.amount_cents > 0 ? v : null;
  } catch {
    return null;
  }
}

export function setIncomePlan(db: Db, p: IncomePlan | null) {
  db.setMeta('income_plan', JSON.stringify(p));
}

/** Entrata attesa in un mese, secondo la frequenza (una quindicinale arriva circa 2 volte). */
export function expectedMonthlyIncome(p: IncomePlan): number {
  if (p.freq === 'quindicinale') return p.amount_cents * 2;
  if (p.freq === 'settimanale') return Math.round((p.amount_cents * 52) / 12);
  return p.amount_cents;
}

// ---------- Quote mensili degli obiettivi ----------

export interface GoalPlan {
  monthly_cents: number;
  /** giorno del mese in cui si accantona */
  day: number;
  /** primo mese da cui vale (AAAA-MM) */
  since: string;
}

export function goalPlans(db: Db): Record<number, GoalPlan> {
  try {
    return JSON.parse(db.getMeta('goal_plans') ?? '{}') as Record<number, GoalPlan>;
  } catch {
    return {};
  }
}

export function setGoalPlan(db: Db, goalId: number, p: GoalPlan | null) {
  const all = goalPlans(db);
  if (p && p.monthly_cents > 0) all[goalId] = { ...p, day: Math.min(28, Math.max(1, Math.round(p.day))) };
  else delete all[goalId];
  db.setMeta('goal_plans', JSON.stringify(all));
}

/**
 * Accantona le quote dei mesi già maturati (una per mese, il giorno scelto), finché l'obiettivo non è pieno.
 * Si può chiamare più volte: ricorda l'ultimo mese fatto. Restituisce quante quote ha aggiunto.
 */
export function applyGoalPlans(db: Db, today = todayIso()): number {
  const plans = goalPlans(db);
  const done = (() => {
    try { return JSON.parse(db.getMeta('goal_plans_done') ?? '{}') as Record<number, string>; } catch { return {}; }
  })();
  const goals = new Map(listGoals(db).map((g) => [g.id, g]));
  let added = 0;
  for (const [idStr, p] of Object.entries(plans)) {
    const id = Number(idStr);
    const g = goals.get(id);
    if (!g) continue;
    let saved = g.saved_cents;
    let month = done[id] ? addMonths(`${done[id]}-01`, 1).slice(0, 7) : p.since;
    while (month <= today.slice(0, 7)) {
      const date = addMonths(`${month}-01`, 0, p.day);
      if (date > today) break;
      const missing = g.target_cents - saved;
      if (missing <= 0) break;
      const amount = Math.min(p.monthly_cents, missing);
      addGoalMove(db, id, amount, date, 'quota mensile');
      saved += amount;
      added++;
      done[id] = month;
      month = addMonths(`${month}-01`, 1).slice(0, 7);
    }
  }
  if (added) db.setMeta('goal_plans_done', JSON.stringify(done));
  return added;
}

export interface GoalProjection {
  plan: GoalPlan | null;
  /** quando si arriva alla cifra con la quota scelta */
  eta: string | null;
  /** quota che servirebbe per arrivare entro la data scelta */
  needed_cents: number | null;
  /** mesi di ritardo (+) o anticipo (−) rispetto alla data scelta */
  late_months: number | null;
  /** percorso previsto e percorso necessario, un punto al mese (per il grafico "piano e reale") */
  path: { date: string; plan: number; needed: number | null }[];
}

export function goalProjection(g: Goal, p: GoalPlan | null, today = todayIso()): GoalProjection {
  const missing = Math.max(0, g.target_cents - g.saved_cents);
  let eta: string | null = null;
  if (missing === 0) eta = today;
  else if (p && p.monthly_cents > 0) {
    const n = Math.ceil(missing / p.monthly_cents);
    const firstThisMonth = addMonths(today, 0, p.day) > today;
    eta = addMonths(today, firstThisMonth ? n - 1 : n, p.day);
  }
  let needed: number | null = null;
  let months = 0;
  if (g.target_date) {
    const [y1, m1] = today.split('-').map(Number);
    const [y2, m2] = g.target_date.split('-').map(Number);
    months = Math.max(1, (y2 - y1) * 12 + (m2 - m1));
    needed = missing > 0 ? Math.ceil(missing / months) : 0;
  }
  const late = eta && g.target_date ? monthsDiff(g.target_date, eta) : null;
  const horizon = Math.min(120, Math.max(months, eta ? monthsDiff(today, eta) : 0, 1));
  const path: GoalProjection['path'] = [];
  for (let k = 0; k <= horizon; k++) {
    path.push({
      date: addMonths(today, k),
      plan: Math.min(g.target_cents, g.saved_cents + (p?.monthly_cents ?? 0) * k),
      needed: needed != null && k <= months ? Math.min(g.target_cents, g.saved_cents + needed * k) : null,
    });
  }
  return { plan: p, eta, needed_cents: needed, late_months: late, path };
}

function monthsDiff(a: string, b: string): number {
  const [y1, m1] = a.split('-').map(Number);
  const [y2, m2] = b.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
}

// ---------- Ti restano da spendere ----------

export interface LeftToSpend {
  month: string;
  days_left: number;
  income_cents: number; // entrate del mese: arrivate, o attese se non ancora arrivate
  income_expected: boolean;
  spent_cents: number; // uscite già fatte
  bills_cents: number; // scadenze e rate ancora da pagare entro fine mese
  goals_cents: number; // quote degli obiettivi del mese non ancora accantonate
  left_cents: number;
  per_day_cents: number;
}

export function leftToSpend(db: Db, today = todayIso(), accounts?: number[] | null): LeftToSpend {
  const month = today.slice(0, 7);
  const from = `${month}-01`;
  const end = addDays(addMonths(from, 1), -1);
  const t = st.totals(db, { from, to: today, accounts });
  const ip = incomePlan(db);
  const expected = ip ? expectedMonthlyIncome(ip) : 0;
  // se l'entrata attesa non è ancora arrivata tutta, si conta quella attesa (con i conti scelti solo se sono tutti)
  const useExpected = !accounts?.length && expected > t.income_cents;
  const income = useExpected ? expected : t.income_cents;
  const bills = agenda(db, addDays(today, 1), end)
    .filter((i) => i.amount_cents != null && i.amount_cents < 0 && (!accounts?.length || (i.reminder?.account_id != null && accounts.includes(i.reminder.account_id))))
    .reduce((s, i) => s - i.amount_cents!, 0);
  const plans = goalPlans(db);
  const goals = accounts?.length
    ? 0
    : listGoals(db).reduce((s, g) => {
        const p = plans[g.id];
        if (!p || addMonths(from, 0, p.day) <= today) return s; // già accantonata (o nessuna quota)
        return s + Math.min(p.monthly_cents, Math.max(0, g.target_cents - g.saved_cents));
      }, 0);
  const left = income - t.expense_cents - bills - goals;
  const daysLeft = daysBetween(today, end) + 1;
  return {
    month,
    days_left: daysLeft,
    income_cents: income,
    income_expected: useExpected,
    spent_cents: t.expense_cents,
    bills_cents: bills,
    goals_cents: goals,
    left_cents: left,
    per_day_cents: Math.max(0, Math.floor(left / Math.max(1, daysLeft))),
  };
}
