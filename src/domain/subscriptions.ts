// Abbonamenti e spese ricorrenti riconosciuti dai movimenti: stesso esercente, importo simile,
// intervallo regolare (settimana, mese, 2/3/6 mesi, anno).
import type { Db } from '../db/database';
import { addDays, addMonths, daysBetween, todayIso } from './dates';
import { merchantKey, normalizeDescription } from './rules';
import { RECURRENCES, type Recurrence, type Reminder } from './plans';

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
  /** abbonamento inserito a mano (o aggiunto alle scadenze): id della scadenza collegata */
  manual_id: number | null;
  /** interrotto: data dell'ultimo pagamento */
  ended_on: string | null;
}

/** Abbonamenti inseriti a mano o seguiti come scadenze (anche interrotti). */
export function manualSubscriptions(db: Db): Reminder[] {
  return db.all<Reminder>("SELECT * FROM reminders WHERE kind IN ('abbonamento', 'affitto', 'noleggio') ORDER BY due_date");
}

const cadenceOfRecurrence = (r: Recurrence): Cadence | null => CADENCES.find((c) => c.recurrence === r)?.cadence ?? null;

const significant = (s: string) => normalizeDescription(s).split(' ').filter((w) => w.length > 2 && w !== 'abbonamento');

/** Il nome scritto a mano somiglia all'esercente degli addebiti? (almeno metà delle parole) */
function nameMatches(title: string, s: { key: string; name: string }): boolean {
  const words = significant(title);
  if (!words.length) return false;
  const hay = ` ${normalizeDescription(s.name)} ${s.key} `;
  const found = words.filter((w) => hay.includes(` ${w}`)).length;
  return found >= Math.ceil(words.length / 2);
}

/** Collegamento tra abbonamento a mano e addebiti riconosciuti: per id, per esercente salvato, poi per somiglianza. */
function linkManual(subs: Subscription[], manuals: Reminder[], refIds: Map<string, Set<number>>): Map<string, Reminder> {
  const links = new Map<string, Reminder>();
  const used = new Set<number>();
  const take = (s: Subscription, m: Reminder) => { links.set(s.key, m); used.add(m.id); };
  // 1. movimenti già abbinati alla scadenza dall'import
  for (const s of subs) {
    const m = manuals.find((x) => !used.has(x.id) && refIds.get(s.key)?.has(x.id));
    if (m) take(s, m);
  }
  // 2. esercente salvato in un import precedente
  for (const s of subs) {
    if (links.has(s.key)) continue;
    const m = manuals.find((x) => !used.has(x.id) && x.sub_key === s.key);
    if (m) take(s, m);
  }
  // 3. somiglianza: stessa frequenza e conto; nome simile e importo entro il 25%, oppure importo quasi identico e data vicina
  for (const m of manuals) {
    if (used.has(m.id) || m.sub_key || m.amount_cents == null || m.amount_cents >= 0) continue;
    const cad = cadenceOfRecurrence(m.recurrence);
    const want = -m.amount_cents;
    const cands = subs.filter((s) => !links.has(s.key) && s.cadence === cad && (m.account_id == null || s.account_id === m.account_id));
    const byName = cands.filter((s) => nameMatches(m.title, s) && Math.abs(s.amount_cents - want) <= Math.max(200, want * 0.25));
    const byAmount = cands.filter((s) => m.account_id != null && Math.abs(s.amount_cents - want) <= Math.max(100, want * 0.03) && Math.abs(daysBetween(s.next_date, m.due_date)) <= 10);
    const pick = byName.length ? byName : byAmount.length === 1 ? byAmount : [];
    const best = [...pick].sort((a, b) => Math.abs(a.amount_cents - want) - Math.abs(b.amount_cents - want))[0];
    if (best) take(best, m);
  }
  return links;
}

function fromManual(m: Reminder, today: string): Subscription | null {
  const cad = cadenceOfRecurrence(m.recurrence);
  if (!cad || m.amount_cents == null) return null;
  const c = CADENCES.find((x) => x.cadence === cad)!;
  const amount = Math.abs(m.amount_cents);
  const ended = m.end_date ?? null;
  return {
    key: `m:${m.id}`,
    kind: 'abbonamento',
    changed_on: null,
    name: m.title,
    cadence: cad,
    amount_cents: amount,
    previous_cents: null,
    monthly_cents: Math.round(amount * c.perMonth),
    yearly_cents: Math.round(amount * c.perMonth * 12),
    count: 0,
    first_date: m.due_date,
    last_date: ended ?? '',
    next_date: m.due_date,
    active: !ended || ended >= today,
    category_id: m.category_id,
    account_id: m.account_id ?? 0,
    tracked: true,
    manual_id: m.id,
    ended_on: ended,
  };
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
  const refIds = new Map<string, Set<number>>();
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
      manual_id: null,
      ended_on: null,
    });
    refIds.set(key, new Set(g.filter((r) => r.plan_ref?.startsWith('r:')).map((r) => Number(r.plan_ref!.split(':')[1]))));
  }
  // abbonamenti inseriti a mano: si fondono con gli addebiti riconosciuti, niente doppioni
  const manuals = manualSubscriptions(db);
  const links = linkManual(out, manuals, refIds);
  for (const s of out) {
    const m = links.get(s.key);
    if (!m) continue;
    s.manual_id = m.id;
    s.name = m.title;
    s.kind = m.kind === 'abbonamento' ? 'abbonamento' : 'fissa';
    s.tracked = true;
    s.ended_on = m.end_date ?? null;
    if (m.end_date) s.active = m.end_date >= today;
    else if (!m.done) { s.next_date = m.due_date; s.active = true; }
  }
  const linked = new Set([...links.values()].map((m) => m.id));
  for (const m of manuals) {
    if (m.kind !== 'abbonamento' || linked.has(m.id) || (!opts.includeIgnored && ignored.has(`m:${m.id}`))) continue;
    // una scadenza singola già sbrigata non è più un abbonamento da mostrare
    if (m.done && !m.end_date) continue;
    const s = fromManual(m, today);
    if (s) out.push(s);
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

/**
 * Dopo un import: salva il collegamento trovato tra abbonamenti a mano e addebiti riconosciuti,
 * porta la data di rinnovo dopo l'ultimo addebito arrivato e aggiorna l'importo se il prezzo è cambiato.
 * Restituisce quanti abbonamenti a mano sono stati riconosciuti per la prima volta.
 */
export function linkManualSubscriptions(db: Db, today = todayIso()): number {
  const subs = detectSubscriptions(db, today, { includeIgnored: true });
  const manuals = new Map(manualSubscriptions(db).map((m) => [m.id, m]));
  let fresh = 0;
  db.transaction(() => {
    for (const s of subs) {
      if (s.manual_id == null || s.count === 0) continue;
      const m = manuals.get(s.manual_id);
      if (!m) continue;
      if (m.sub_key !== s.key) {
        if (!m.sub_key) fresh++;
        db.run('UPDATE reminders SET sub_key = ? WHERE id = ?', [s.key, m.id], false);
      }
      if (m.done) continue;
      // addebito già arrivato per questo rinnovo: si passa al prossimo
      const step = RECURRENCES.find((r) => r.value === m.recurrence)?.months ?? 0;
      let due = m.due_date;
      const day = Number(due.slice(8, 10));
      for (let k = 0; step && due <= addDays(s.last_date, 10) && k < 120; k++) due = addMonths(m.due_date, (k + 1) * step, day);
      const ended = m.end_date && due > m.end_date;
      if (due !== m.due_date || ended || -s.amount_cents !== m.amount_cents) {
        db.run('UPDATE reminders SET due_date = ?, amount_cents = ?, done = ? WHERE id = ?', [due, -s.amount_cents, ended ? 1 : 0, m.id], false);
      }
    }
  });
  return fresh;
}

/** Abbonamento a mano: è una scadenza ricorrente segnata come abbonamento. */
export interface ManualSubInput {
  title: string;
  amount_cents: number; // positivo
  recurrence: Recurrence;
  account_id: number | null;
  due_date: string; // prossimo rinnovo
  category_id?: number | null;
}

export function saveManualSubscription(db: Db, s: ManualSubInput, id?: number): number {
  const p = [s.title.trim(), -Math.abs(s.amount_cents), s.due_date, s.recurrence, s.category_id ?? null, s.account_id];
  if (id) {
    db.run("UPDATE reminders SET title=?, amount_cents=?, due_date=?, recurrence=?, category_id=COALESCE(?, category_id), account_id=?, kind='abbonamento' WHERE id=?", [...p, id]);
    return id;
  }
  return db.run("INSERT INTO reminders (title, amount_cents, due_date, recurrence, category_id, account_id, notice_days, notes, kind) VALUES (?,?,?,?,?,?,3,NULL,'abbonamento')", p);
}

/**
 * Interrompe un abbonamento: dopo l'ultimo pagamento non ci sono più rinnovi nel piano.
 * Un conguaglio (negativo = da pagare, positivo = rimborso) diventa una scadenza singola.
 */
export function stopSubscription(db: Db, id: number, lastPayment: string, adjustment?: { cents: number; date: string } | null) {
  const m = db.get<Reminder>('SELECT * FROM reminders WHERE id = ?', [id]);
  if (!m) return;
  db.transaction(() => {
    db.run('UPDATE reminders SET end_date = ?, done = CASE WHEN due_date > ? THEN 1 ELSE done END WHERE id = ?', [lastPayment, lastPayment, id], false);
    if (adjustment && adjustment.cents) {
      db.run(
        "INSERT INTO reminders (title, amount_cents, due_date, recurrence, category_id, account_id, notice_days, notes) VALUES (?,?,?,'nessuna',?,?,3,?)",
        [`Conguaglio ${m.title}`, adjustment.cents, adjustment.date, m.category_id, m.account_id, 'Conguaglio alla chiusura dell\'abbonamento'],
        false,
      );
    }
  });
}

/** Riprende un abbonamento interrotto: il prossimo rinnovo è il primo da oggi in poi. */
export function resumeSubscription(db: Db, id: number, today = todayIso()) {
  const m = db.get<Reminder>('SELECT * FROM reminders WHERE id = ?', [id]);
  if (!m) return;
  const step = RECURRENCES.find((r) => r.value === m.recurrence)?.months ?? 0;
  const day = Number(m.due_date.slice(8, 10));
  let due = m.due_date;
  for (let k = 0; step && due < today && k < 600; k++) due = addMonths(m.due_date, (k + 1) * step, day);
  db.run('UPDATE reminders SET end_date = NULL, done = 0, due_date = ? WHERE id = ?', [due, id]);
}
