// Abbonamenti e spese ricorrenti riconosciuti dai movimenti: stesso esercente, importo simile,
// intervallo regolare (settimana, mese, 2/3/6 mesi, anno).
import type { Db } from '../db/database';
import { addDays, daysBetween, todayIso } from './dates';
import { merchantKey, normalizeDescription } from './rules';
import type { Recurrence } from './plans';

export type Cadence = 'settimanale' | 'mensile' | 'bimestrale' | 'trimestrale' | 'semestrale' | 'annuale';

const CADENCES: { cadence: Cadence; days: number; min: number; max: number; perMonth: number; recurrence: Recurrence | null; label: string }[] = [
  { cadence: 'settimanale', days: 7, min: 5, max: 9, perMonth: 52 / 12, recurrence: null, label: 'ogni settimana' },
  { cadence: 'mensile', days: 30, min: 25, max: 36, perMonth: 1, recurrence: 'mensile', label: 'ogni mese' },
  { cadence: 'bimestrale', days: 61, min: 55, max: 68, perMonth: 1 / 2, recurrence: 'bimestrale', label: 'ogni 2 mesi' },
  { cadence: 'trimestrale', days: 91, min: 82, max: 100, perMonth: 1 / 3, recurrence: 'trimestrale', label: 'ogni 3 mesi' },
  { cadence: 'semestrale', days: 182, min: 170, max: 195, perMonth: 1 / 6, recurrence: 'semestrale', label: 'ogni 6 mesi' },
  { cadence: 'annuale', days: 365, min: 350, max: 380, perMonth: 1 / 12, recurrence: 'annuale', label: 'ogni anno' },
];
export const cadenceLabel = (c: Cadence) => CADENCES.find((x) => x.cadence === c)!.label;
export const cadenceRecurrence = (c: Cadence) => CADENCES.find((x) => x.cadence === c)!.recurrence;

export interface Subscription {
  key: string;
  /** abbonamento o bolletta, oppure spesa fissa grossa (affitto, rata, versamento): contati a parte */
  kind: 'abbonamento' | 'fissa';
  /** data dell'ultimo cambio di prezzo, se negli ultimi 12 mesi */
  changed_on: string | null;
  name: string;
  cadence: Cadence;
  amount_cents: number; // ultimo addebito (positivo)
  previous_cents: number | null; // addebito prima, se diverso (aumento o calo di prezzo)
  monthly_cents: number; // costo equivalente al mese
  yearly_cents: number;
  count: number;
  first_date: string;
  last_date: string;
  next_date: string;
  /** false = l'addebito atteso non è arrivato: forse disdetto */
  active: boolean;
  category_id: number | null;
  account_id: number;
  /** già seguito come scadenza (movimento abbinato a una scadenza) */
  tracked: boolean;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const k = Math.floor(s.length / 2);
  return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2;
};

const IGNORED_KEY = 'subs_ignored';
export function ignoredSubscriptions(db: Db): string[] {
  try {
    return JSON.parse(db.getMeta(IGNORED_KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
}
export function setSubscriptionIgnored(db: Db, key: string, ignored: boolean) {
  const cur = new Set(ignoredSubscriptions(db));
  if (ignored) cur.add(key);
  else cur.delete(key);
  db.setMeta(IGNORED_KEY, JSON.stringify([...cur]));
}

export function detectSubscriptions(db: Db, today = todayIso(), opts: { includeIgnored?: boolean } = {}): Subscription[] {
  const since = addDays(today, -800);
  const rows = db.all<{ id: number; date: string; amount_cents: number; description: string; category_id: number | null; account_id: number; plan_ref: string | null }>(
    `SELECT id, date, amount_cents, description, category_id, account_id, plan_ref FROM transactions
      WHERE is_transfer = 0 AND amount_cents < 0 AND date >= ? AND date <= ?
        AND (plan_ref IS NULL OR plan_ref LIKE 'r:%')
      ORDER BY date, id`,
    [since, today],
  );
  const groups = new Map<string, typeof rows>();
  for (const r of rows) {
    const key = merchantKey(r.description) || normalizeDescription(r.description);
    if (!key) continue;
    const g = groups.get(key) ?? [];
    g.push(r);
    groups.set(key, g);
  }
  const ignored = new Set(ignoredSubscriptions(db));
  const cats = new Map(
    db.all<{ id: number; name: string; parent: string | null }>('SELECT c.id, c.name, p.name AS parent FROM categories c LEFT JOIN categories p ON p.id = c.parent_id').map((c) => [c.id, c]),
  );
  const FIXED_GROUPS = new Set(['Debiti e finanziamenti', 'Tasse e tributi', 'Risparmio e investimenti']);
  const FIXED_ITEMS = new Set(['Affitto', 'Mutuo', 'Condominio']);
  const out: Subscription[] = [];
  for (const [key, all] of groups) {
    if (!opts.includeIgnored && ignored.has(key)) continue;
    // più addebiti nello stesso giorno (es. due caffè) non sono un abbonamento: tengo uno per giorno
    const g = all.filter((r, i) => i === 0 || r.date !== all[i - 1].date);
    if (g.length < 2) continue;
    const gaps = g.slice(1).map((r, i) => daysBetween(g[i].date, r.date));
    const mg = median(gaps);
    const cad = CADENCES.find((c) => mg >= c.min && mg <= c.max);
    if (!cad) continue;
    // servono almeno 3 addebiti, tranne per le cadenze lunghe (bastano 2)
    if (g.length < (cad.days >= 170 ? 2 : 3)) continue;
    const regular = gaps.filter((x) => x >= cad.min && x <= cad.max).length / gaps.length;
    if (regular < 0.75) continue;
    // importi simili: entro il 25% della mediana per quasi tutti gli addebiti
    const amounts = g.map((r) => -r.amount_cents);
    const ma = median(amounts);
    const similar = amounts.filter((a) => Math.abs(a - ma) <= Math.max(100, ma * 0.25)).length / amounts.length;
    if (similar < 0.8) continue;
    // la settimanale con importi diversi è più spesso la spesa al supermercato: la voglio quasi fissa
    if (cad.cadence === 'settimanale' && amounts.some((a) => Math.abs(a - ma) > Math.max(50, ma * 0.05))) continue;
    const last = g[g.length - 1];
    const amount = -last.amount_cents;
    const cat = last.category_id != null ? cats.get(last.category_id) : undefined;
    const monthly = Math.round(amount * cad.perMonth);
    const fixed = monthly >= 20000 || (cat && (FIXED_ITEMS.has(cat.name) || FIXED_GROUPS.has(cat.parent ?? cat.name)));
    // ultimo cambio di prezzo: l'addebito più recente con importo diverso dall'ultimo (negli ultimi 12 mesi)
    let prevAmount: number | null = null;
    let changedOn: string | null = null;
    for (let i = g.length - 2; i >= 0; i--) {
      if (-g[i].amount_cents !== amount) {
        if (daysBetween(g[i + 1].date, today) <= 366) { prevAmount = -g[i].amount_cents; changedOn = g[i + 1].date; }
        break;
      }
    }
    const next = addDays(last.date, cad.days);
    const grace = Math.max(7, Math.round(cad.days * 0.35));
    const names = new Map<string, number>();
    for (const r of g) names.set(r.description, (names.get(r.description) ?? 0) + 1);
    const name = [...names.entries()].sort((a, b) => b[1] - a[1])[0][0];
    out.push({
      key,
      kind: fixed ? 'fissa' : 'abbonamento',
      changed_on: changedOn,
      name,
      cadence: cad.cadence,
      amount_cents: amount,
      previous_cents: prevAmount,
      monthly_cents: monthly,
      yearly_cents: Math.round(amount * cad.perMonth * 12),
      count: g.length,
      first_date: g[0].date,
      last_date: last.date,
      next_date: next,
      active: daysBetween(next, today) <= grace,
      category_id: last.category_id,
      account_id: last.account_id,
      tracked: g.some((r) => r.plan_ref?.startsWith('r:')),
    });
  }
  return out.sort((a, b) => Number(b.active) - Number(a.active) || b.monthly_cents - a.monthly_cents);
}

export function subscriptionTotals(subs: Subscription[], kind?: Subscription['kind']): { monthly_cents: number; yearly_cents: number; count: number } {
  const act = subs.filter((s) => s.active && (!kind || s.kind === kind));
  return {
    monthly_cents: act.reduce((s, x) => s + x.monthly_cents, 0),
    yearly_cents: act.reduce((s, x) => s + x.yearly_cents, 0),
    count: act.length,
  };
}
