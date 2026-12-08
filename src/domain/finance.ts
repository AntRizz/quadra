import { listAids, pendingAids } from './aids';
import { euro } from './money';
// Finanza dell'impresa: fidi, finanziamenti, beni strumentali con ammortamento, cash flow previsto, indicatori.
// Tutto per cassa e a fini gestionali: bilancio e ammortamenti fiscali restano al consulente.
import type { Db } from '../db/database';
import { addDays, addMonths, todayIso } from './dates';
import { listLoans } from './planRepo';
import { loanStatus, type Loan } from './plans';
import { legs } from './ambiti';
import { openItems } from './invoices';
import { f24Schedule } from './tax';

// ---------- Fidi ----------

export type CreditKind = 'scoperto' | 'anticipo_fatture' | 'sbf' | 'carta' | 'altro';
export const CREDIT_KINDS: { value: CreditKind; label: string }[] = [
  { value: 'scoperto', label: 'Scoperto di conto corrente' },
  { value: 'anticipo_fatture', label: 'Anticipo fatture' },
  { value: 'sbf', label: 'Salvo buon fine (SBF, Ri.Ba.)' },
  { value: 'carta', label: 'Carta di credito aziendale' },
  { value: 'altro', label: 'Altra linea di credito' },
];

export interface CreditLine {
  id: number;
  name: string;
  kind: CreditKind;
  bank: string | null;
  account_id: number | null;
  limit_cents: number;
  used_cents: number | null; // a mano, per le linee non legate a un conto
  rate: number; // TAN %
  fee_rate: number; // commissione di disponibilità fondi, % annua sull'accordato (max 2%)
  expiry: string | null;
  notes: string | null;
  archived: number;
}
export type CreditInput = Omit<CreditLine, 'id' | 'archived'>;

export interface CreditStatus extends CreditLine {
  used: number;
  available: number;
  usage: number; // 0..1
  yearly_cost: number; // interessi sull'utilizzo attuale + commissione
  days_to_expiry: number | null;
}

function accountBalance(db: Db, id: number, today: string): number {
  return db.get<{ s: number }>(
    'SELECT (SELECT opening_balance_cents FROM accounts WHERE id = ?) + COALESCE((SELECT SUM(amount_cents) FROM transactions WHERE account_id = ? AND date <= ?),0) AS s',
    [id, id, today],
  )!.s;
}

export function listCredit(db: Db, today = todayIso()): CreditStatus[] {
  return db.all<CreditLine>('SELECT * FROM credit_lines WHERE archived = 0 ORDER BY name').map((c) => {
    // scoperto: l'utilizzo è il saldo negativo del conto; le altre linee si aggiornano a mano
    const used = c.kind === 'scoperto' && c.account_id != null ? Math.max(0, -accountBalance(db, c.account_id, today)) : (c.used_cents ?? 0);
    const yearly = Math.round((used * c.rate) / 100 + (c.limit_cents * c.fee_rate) / 100);
    const days = c.expiry ? Math.round((Date.parse(c.expiry) - Date.parse(today)) / 86400000) : null;
    return { ...c, used, available: Math.max(0, c.limit_cents - used), usage: c.limit_cents ? used / c.limit_cents : 0, yearly_cost: yearly, days_to_expiry: days };
  });
}

export function saveCredit(db: Db, c: CreditInput, id?: number): number {
  const p = [c.name.trim(), c.kind, c.bank || null, c.account_id, c.limit_cents, c.used_cents, c.rate, c.fee_rate, c.expiry || null, c.notes || null];
  if (id) {
    db.run('UPDATE credit_lines SET name=?, kind=?, bank=?, account_id=?, limit_cents=?, used_cents=?, rate=?, fee_rate=?, expiry=?, notes=? WHERE id=?', [...p, id]);
    return id;
  }
  return db.run('INSERT INTO credit_lines (name, kind, bank, account_id, limit_cents, used_cents, rate, fee_rate, expiry, notes) VALUES (?,?,?,?,?,?,?,?,?,?)', p);
}

export function deleteCredit(db: Db, id: number) {
  db.run('DELETE FROM credit_lines WHERE id = ?', [id]);
}

// ---------- Finanziamenti per ambito ----------

export function loanScope(db: Db, l: Loan): 'casa' | 'impresa' {
  if (l.scope) return l.scope;
  if (l.account_id == null) return 'casa';
  return (db.get<{ scope: string }>('SELECT scope FROM accounts WHERE id = ?', [l.account_id])?.scope as 'casa' | 'impresa') ?? 'casa';
}

export function businessLoans(db: Db, today = todayIso()) {
  return listLoans(db)
    .filter((l) => loanScope(db, l) === 'impresa')
    .map((l) => ({ loan: l, status: loanStatus(l, today) }));
}

// ---------- Beni strumentali e ammortamenti ----------

export interface AssetCategory {
  value: string;
  label: string;
  rate: number; // aliquota indicativa %
}
// Aliquote indicative (coefficienti del DM 31/12/1988 più usati): vanno verificate col consulente per il proprio settore.
export const ASSET_CATEGORIES: AssetCategory[] = [
  { value: 'macchine_agricole', label: 'Trattori e macchine agricole', rate: 9 },
  { value: 'impianti', label: 'Impianti (irrigazione, serre, frigoriferi)', rate: 10 },
  { value: 'attrezzature', label: 'Attrezzature', rate: 15 },
  { value: 'fabbricati', label: 'Fabbricati strumentali', rate: 3 },
  { value: 'veicoli', label: 'Autocarri e furgoni', rate: 20 },
  { value: 'autovetture', label: 'Autovetture', rate: 25 },
  { value: 'elettronica', label: 'Computer e macchine d’ufficio', rate: 20 },
  { value: 'mobili', label: 'Mobili e arredi', rate: 12 },
  { value: 'piantagioni', label: 'Impianti arborei (vigneti, frutteti, uliveti)', rate: 4 },
  { value: 'software', label: 'Software e brevetti', rate: 20 },
  { value: 'altro', label: 'Altro', rate: 10 },
];

export interface Asset {
  id: number;
  name: string;
  category: string;
  purchase_date: string;
  cost_cents: number;
  rate: number;
  loan_id: number | null;
  sold_date: string | null;
  sale_cents: number | null;
  notes: string | null;
}
export type AssetInput = Omit<Asset, 'id'>;

export interface DepRow {
  year: number;
  quota: number;
  fund: number; // fondo a fine anno
  residual: number; // valore da ammortizzare a fine anno
}

/** Piano di ammortamento a quote costanti; il primo anno a metà aliquota (prassi fiscale). */
export function depreciation(a: Pick<Asset, 'cost_cents' | 'rate' | 'purchase_date' | 'sold_date'>): DepRow[] {
  const out: DepRow[] = [];
  const full = Math.round((a.cost_cents * a.rate) / 100);
  if (full <= 0) return out;
  let fund = 0;
  let y = Number(a.purchase_date.slice(0, 4));
  const stop = a.sold_date ? Number(a.sold_date.slice(0, 4)) : Infinity;
  for (let k = 0; fund < a.cost_cents && y <= stop && k < 200; k++, y++) {
    const q = Math.min(k === 0 ? Math.round(full / 2) : full, a.cost_cents - fund);
    fund += q;
    out.push({ year: y, quota: q, fund, residual: a.cost_cents - fund });
  }
  return out;
}

export function listAssets(db: Db, year = Number(todayIso().slice(0, 4))) {
  return db.all<Asset>('SELECT * FROM assets ORDER BY purchase_date DESC').map((a) => {
    const plan = depreciation(a);
    const row = plan.find((r) => r.year === year);
    const before = plan.filter((r) => r.year < year).at(-1);
    return {
      asset: a,
      plan,
      quota_year: row?.quota ?? 0,
      residual: row ? row.residual : before ? before.residual : year < Number(a.purchase_date.slice(0, 4)) ? a.cost_cents : 0,
      done: plan.at(-1)?.residual === 0 && (plan.at(-1)?.year ?? 0) < year,
      gain: a.sold_date && a.sale_cents != null ? a.sale_cents - (plan.filter((r) => r.year < Number(a.sold_date!.slice(0, 4))).at(-1)?.residual ?? a.cost_cents) : null,
    };
  });
}

export function saveAsset(db: Db, a: AssetInput, id?: number): number {
  const p = [a.name.trim(), a.category, a.purchase_date, a.cost_cents, a.rate, a.loan_id, a.sold_date || null, a.sale_cents, a.notes || null];
  if (id) {
    db.run('UPDATE assets SET name=?, category=?, purchase_date=?, cost_cents=?, rate=?, loan_id=?, sold_date=?, sale_cents=?, notes=? WHERE id=?', [...p, id]);
    return id;
  }
  return db.run('INSERT INTO assets (name, category, purchase_date, cost_cents, rate, loan_id, sold_date, sale_cents, notes) VALUES (?,?,?,?,?,?,?,?,?)', p);
}

export function deleteAsset(db: Db, id: number) {
  db.run('DELETE FROM assets WHERE id = ?', [id]);
}

// ---------- Cash flow previsto dell'impresa ----------

export interface CashMonth {
  month: string;
  start: number;
  inflows: number; // incassi: fatture da incassare + media ricavi senza fattura
  outflows: number; // costi medi + fatture da pagare + F24 + rate
  detail: { label: string; cents: number }[];
  end: number;
  with_credit: number; // fine mese contando i fidi disponibili
}

export interface CashForecast {
  start: number;
  credit_available: number;
  avg_in: number;
  avg_out: number;
  owner_draw: number; // prelievo medio del titolare al mese
  months: CashMonth[];
  min: CashMonth | null;
}

// stessa regola di isLiquid(): la scelta scritta nel conto, altrimenti il tipo (conti deposito esclusi)
const LIQUID_SQL = (t: string) =>
  `${t}.kind IN ('conto','carta','prepagata','contanti','pagamenti','risparmio') AND COALESCE(${t}.liquid, ${t}.kind <> 'risparmio') = 1`;

function businessLiquidity(db: Db, today: string): number {
  return db.get<{ s: number }>(
    `SELECT COALESCE(SUM(a.opening_balance_cents),0) + COALESCE((SELECT SUM(t.amount_cents) FROM transactions t JOIN accounts b ON b.id = t.account_id
       WHERE b.scope = 'impresa' AND b.archived = 0 AND ${LIQUID_SQL('b')} AND t.date <= ?),0) AS s
     FROM accounts a WHERE a.scope = 'impresa' AND a.archived = 0 AND ${LIQUID_SQL('a')}`,
    [today],
  )!.s;
}

/** Medie mensili degli ultimi 3 mesi completi: entrate e uscite dell'impresa non legate a fatture, rate e tasse, e prelievi. */
function averages(db: Db, today: string) {
  const to = addDays(`${today.slice(0, 7)}-01`, -1);
  const from = addMonths(`${today.slice(0, 7)}-01`, -3);
  const linked = new Set(db.all<{ id: number }>('SELECT paid_tx_id AS id FROM invoices WHERE paid_tx_id IS NOT NULL').map((r) => r.id));
  // PAC e contributi già collegati a un aiuto atteso: arrivano una tantum, non fanno media
  for (const a of listAids(db)) if (a.tx_id != null) linked.add(a.tx_id);
  const loanTx = new Set(db.all<{ id: number }>("SELECT id FROM transactions WHERE plan_ref LIKE 'l:%'").map((r) => r.id));
  // rate e F24 sono già nel cash flow con le loro date: qui non devono entrare anche nella media
  const taxCats = new Set(db.all<{ id: number }>("SELECT id FROM categories WHERE name IN ('Imposte e contributi','IVA versata','Rate dei finanziamenti')").map((r) => r.id));
  let inc = 0, out = 0, ext = 0;
  for (const l of legs(db, from, to, 'impresa')) {
    if (l.kind === 'ext') { ext += l.amount_cents; continue; }
    if (l.kind !== 'flow' || linked.has(l.id) || loanTx.has(l.id) || (l.category_id != null && taxCats.has(l.category_id))) continue;
    if (l.amount_cents > 0) inc += l.amount_cents;
    else out -= l.amount_cents;
  }
  return { avg_in: Math.round(inc / 3), avg_out: Math.round(out / 3), owner_draw: Math.max(0, Math.round(-ext / 3)) };
}

// ---------- Scenari ----------
// Stress test semplice, come per la banca: incassi e spese variano di una percentuale e i clienti possono pagare in ritardo.
// F24 e rate restano fisse.

export interface Scenario {
  in_pct: number; // variazione degli incassi, es. -20
  out_pct: number; // variazione delle spese, es. +10
  delay_days: number; // ritardo degli incassi delle fatture
}
export type ScenarioKey = 'previsto' | 'peggiore' | 'migliore';
export const DEFAULT_SCENARIOS: Record<Exclude<ScenarioKey, 'previsto'>, Scenario> = {
  peggiore: { in_pct: -20, out_pct: 10, delay_days: 30 },
  migliore: { in_pct: 10, out_pct: -5, delay_days: 0 },
};
const SCKEY = 'cf_scenarios';

export function scenarios(db: Db): Record<Exclude<ScenarioKey, 'previsto'>, Scenario> {
  try {
    const s = JSON.parse(db.getMeta(SCKEY) ?? '{}');
    return { peggiore: { ...DEFAULT_SCENARIOS.peggiore, ...s.peggiore }, migliore: { ...DEFAULT_SCENARIOS.migliore, ...s.migliore } };
  } catch {
    return DEFAULT_SCENARIOS;
  }
}

export function saveScenario(db: Db, key: Exclude<ScenarioKey, 'previsto'>, sc: Scenario) {
  db.setMeta(SCKEY, JSON.stringify({ ...scenarios(db), [key]: sc }));
}

export function scenarioOf(db: Db, key: ScenarioKey): Scenario | undefined {
  return key === 'previsto' ? undefined : scenarios(db)[key];
}

export function cashForecast(db: Db, n = 12, today = todayIso(), sc?: Scenario): CashForecast {
  const kIn = 1 + (sc?.in_pct ?? 0) / 100;
  const kOut = 1 + (sc?.out_pct ?? 0) / 100;
  const delay = sc?.delay_days ?? 0;
  const start = businessLiquidity(db, today);
  const credit = listCredit(db, today).reduce((s, c) => s + c.available, 0);
  const avg = averages(db, today);
  const items = openItems(db, today).map((o) => (o.amount_cents > 0 && delay ? { ...o, due: addDays(o.due < today ? today : o.due, delay) } : o));
  const y = Number(today.slice(0, 4));
  const f24 = [...f24Schedule(db, y, today), ...f24Schedule(db, y + 1, today)];
  const seen = new Set<string>();
  const loans = businessLoans(db, today);
  // aiuti attesi: quelli in ritardo si contano nel primo mese; nello scenario peggiore arrivano col ritardo scelto
  const aids = pendingAids(db).map((a) => ({ ...a, date: addDays(a.date < today ? today : a.date, delay) }));
  const months: CashMonth[] = [];
  let bal = start;
  for (let k = 0; k < n; k++) {
    const month = addMonths(today, k, 1).slice(0, 7);
    const from = k === 0 ? today : `${month}-01`;
    const to = `${month}-31`;
    const share = k === 0 ? Math.max(0, 1 - Number(today.slice(8, 10)) / 30) : 1;
    const detail: { label: string; cents: number }[] = [];
    const add = (label: string, cents: number) => { if (cents) detail.push({ label, cents }); };
    // le fatture scadute si considerano incassate o pagate nel primo mese
    const inv = items.filter((o) => (k === 0 ? o.due <= to : o.due >= from && o.due <= to));
    add('Fatture da incassare', Math.round(inv.filter((o) => o.amount_cents > 0).reduce((s, o) => s + o.amount_cents, 0) * kIn));
    add('Fatture da pagare', Math.round(inv.filter((o) => o.amount_cents < 0).reduce((s, o) => s + o.amount_cents, 0) * kOut));
    add('PAC e contributi attesi', aids.filter((a) => (k === 0 ? a.date <= to : a.date >= from && a.date <= to)).reduce((t, a) => t + a.amount_cents, 0));
    add('Altri incassi (media)', Math.round(avg.avg_in * share * kIn));
    add('Altre spese (media)', -Math.round(avg.avg_out * share * kOut));
    add('Prelievi del titolare (media)', -Math.round(avg.owner_draw * share));
    let tax = 0;
    for (const f of f24) {
      const key = f.date + f.title;
      if (f.date >= from && f.date <= to && !seen.has(key)) { seen.add(key); tax += f.cents; }
    }
    add('F24 (stima)', -tax);
    let rate = 0;
    for (const { status } of loans) for (const r of status.schedule) if (r.date >= from && r.date <= to) rate += r.payment_cents;
    add('Rate dei finanziamenti', -rate);
    const inflows = detail.filter((d) => d.cents > 0).reduce((s, d) => s + d.cents, 0);
    const outflows = -detail.filter((d) => d.cents < 0).reduce((s, d) => s + d.cents, 0);
    const startM = bal;
    bal += inflows - outflows;
    months.push({ month, start: startM, inflows, outflows, detail, end: bal, with_credit: bal + credit });
  }
  const min = months.reduce<CashMonth | null>((m, x) => (!m || x.end < m.end ? x : m), null);
  return { start, credit_available: credit, ...avg, months, min };
}

// ---------- Indicatori ----------

export interface Indicator {
  key: string;
  label: string;
  value: string;
  level: 'ok' | 'attenzione' | 'critico' | 'info';
  hint: string;
}

export function indicators(db: Db, today = todayIso()): Indicator[] {
  const from = addDays(addMonths(today, -12), 1);
  let revenue = 0, costs = 0, interest = 0;
  const interestCats = new Set(db.all<{ id: number }>("SELECT id FROM categories WHERE name IN ('Banca e commissioni')").map((r) => r.id));
  // le rate dei finanziamenti non sono costi del margine: entrano nel DSCR come servizio del debito
  const excluded = new Set(db.all<{ id: number }>("SELECT id FROM categories WHERE name IN ('Investimenti (macchine, impianti)','IVA versata','Rate dei finanziamenti')").map((r) => r.id));
  const loanTx = new Set(db.all<{ id: number }>("SELECT id FROM transactions WHERE plan_ref LIKE 'l:%'").map((r) => r.id));
  for (const l of legs(db, from, today, 'impresa')) {
    if (l.kind !== 'flow' || loanTx.has(l.id) || (l.category_id != null && excluded.has(l.category_id))) continue;
    if (l.amount_cents > 0) revenue += l.amount_cents;
    else {
      costs -= l.amount_cents;
      if (l.category_id != null && interestCats.has(l.category_id)) interest -= l.amount_cents;
    }
  }
  const loans = businessLoans(db, today);
  let debtService = 0, loanInterest = 0, residual = 0;
  const next12 = addMonths(today, 12);
  for (const { status } of loans) {
    residual += status.residual_cents;
    for (const r of status.schedule) {
      if (r.date > today && r.date <= next12) debtService += r.payment_cents;
      if (r.date > from && r.date <= today) loanInterest += r.interest_cents;
    }
  }
  const credit = listCredit(db, today);
  const limit = credit.reduce((s, c) => s + c.limit_cents, 0);
  const used = credit.reduce((s, c) => s + c.used, 0);
  const cash = businessLiquidity(db, today);
  const margin = revenue - costs;
  const dailyCost = costs / 365;
  const late = openItems(db, today).filter((o) => o.amount_cents > 0 && o.days < 0).reduce((s, o) => s + o.amount_cents, 0);
  const eur = (c: number) => euro(c / 100, { maximumFractionDigits: 0 });
  const pct = (x: number) => `${(x * 100).toLocaleString('it-IT', { maximumFractionDigits: 1 })}%`;
  const out: Indicator[] = [];
  out.push({ key: 'margine', label: 'Margine ultimi 12 mesi', value: revenue ? `${eur(margin)} (${pct(margin / revenue)})` : eur(margin), level: margin < 0 ? 'critico' : revenue && margin / revenue < 0.1 ? 'attenzione' : 'ok', hint: 'Entrate meno uscite dell’impresa, senza investimenti, IVA versata e rate dei finanziamenti.' });
  out.push({ key: 'cassa', label: 'Giorni di cassa', value: dailyCost > 0 ? `${Math.round(cash / dailyCost)} giorni` : '—', level: dailyCost > 0 && cash / dailyCost < 30 ? 'critico' : dailyCost > 0 && cash / dailyCost < 60 ? 'attenzione' : 'ok', hint: 'Quanti giorni di spese copre la liquidità dei conti dell’impresa.' });
  if (debtService) {
    const dscr = margin / debtService;
    out.push({ key: 'dscr', label: 'Copertura delle rate (DSCR)', value: dscr.toLocaleString('it-IT', { maximumFractionDigits: 2 }), level: dscr < 1 ? 'critico' : dscr < 1.2 ? 'attenzione' : 'ok', hint: 'Margine degli ultimi 12 mesi diviso le rate dei prossimi 12. Sotto 1 le rate non sono coperte; le banche guardano soglie intorno a 1,2.' });
  }
  if (limit) out.push({ key: 'fidi', label: 'Utilizzo dei fidi', value: `${pct(used / limit)} di ${eur(limit)}`, level: used / limit > 0.9 ? 'critico' : used / limit > 0.7 ? 'attenzione' : 'ok', hint: 'Un utilizzo stabilmente vicino al 100% pesa sul rating in Centrale Rischi.' });
  if (residual) out.push({ key: 'debito', label: 'Debito residuo / margine', value: margin > 0 ? `${(residual / margin).toLocaleString('it-IT', { maximumFractionDigits: 1 })} anni` : `${eur(residual)}, margine negativo`, level: margin <= 0 ? 'critico' : residual / margin > 5 ? 'attenzione' : 'ok', hint: 'In quanti anni di margine si ripaga il debito residuo dei finanziamenti.' });
  const fin = interest + loanInterest;
  if (fin && revenue) out.push({ key: 'oneri', label: 'Oneri finanziari su ricavi', value: pct(fin / revenue), level: fin / revenue > 0.05 ? 'attenzione' : 'ok', hint: 'Interessi dei finanziamenti e spese bancarie sul totale delle entrate.' });
  if (late) out.push({ key: 'crediti', label: 'Crediti scaduti', value: eur(late), level: 'attenzione', hint: 'Fatture emesse oltre la scadenza e non ancora incassate.' });
  return out;
}
