import { euro } from './money';
// IVA, soglie, stime di imposte e contributi, calendario F24.
// Sono stime per mettere da parte i soldi giusti e non avere sorprese: la dichiarazione resta al consulente.
import type { Db } from '../db/database';
import { addDays, todayIso } from './dates';
import { businessProfile, type BusinessProfile } from './business';
import { REVERSE_TYPES } from './fatturapa';
import type { InvDirection } from './invoices';
import { legs } from './ambiti';
import { imuSchedule, receiptsVat } from './fisco';
import { amortization, type Loan } from './plans';

// ---------- Regole 2026 ----------
// Fonti: legge di bilancio 2026 (IRPEF 23/33/43), INPS circ. 14/2026 (artigiani e commercianti),
// INPS circ. 8/2026 (gestione separata), L. 190/2014 (forfettario), L. 207/2024 (redditi agrari CD/IAP).
export const RULES_2026 = {
  irpef: [
    { upTo: 28000_00, rate: 0.23 },
    { upTo: 50000_00, rate: 0.33 },
    { upTo: Infinity, rate: 0.43 },
  ],
  forfettario: { soglia: 85000_00, uscitaImmediata: 100000_00, aliquota: 0.15, aliquotaStartup: 0.05, anniStartup: 5 },
  inps: {
    minimale: 18808_00,
    massimale: 122295_00,
    artigiani: { fisso: 4521_36, aliquota: 0.24 },
    commercianti: { fisso: 4611_64, aliquota: 0.2448 },
    riduzione35: 0.35,
    gestioneSeparata: 0.2607,
    gestioneSeparataRidotta: 0.24,
  },
  esoneroAgricolo: 7000_00,
  sogliaVersamentoIva: 25_82,
  interessiTrimestrali: 0.01,
  agrari: { rivalDominicale: 0.8, rivalAgrario: 0.7, rivalUlteriore: 0.3, esenteCdIap: 10000_00, metaCdIap: 15000_00 },
  acconti: { minimo: 51_65, unicaRata: 257_52 },
  accontoIva: { percentuale: 0.88, minimo: 103_29 },
};

// ---------- Regole per anno ----------
// Ogni anno ha le sue regole. Un anno senza tabella usa la più vicina e l'app lo dice nelle note.
// Aggiornamento annuale: a dicembre, dopo la legge di bilancio in Gazzetta, e a febbraio con le circolari INPS.

export type TaxRules = typeof RULES_2026;
export interface YearRules {
  rules: TaxRules;
  /** anno della tabella usata (può essere diverso da quello richiesto) */
  year: number;
  /** 'legge' = norme approvate; 'provvisorie' = da disegno di legge o con valori dell'anno prima */
  status: 'legge' | 'provvisorie';
  note: string | null;
}

/** Data dell'ultimo controllo delle regole, mostrata nell'app. */
export const RULES_UPDATED = '2026-11-27';

const RULES_2027: TaxRules = {
  ...RULES_2026,
  // DDL di Bilancio 2027 (Consiglio dei Ministri 28/10/2026): il 33% si estende fino a 55.000 €
  irpef: [
    { upTo: 28000_00, rate: 0.23 },
    { upTo: 55000_00, rate: 0.33 },
    { upTo: Infinity, rate: 0.43 },
  ],
};

const TABLES: Record<number, { rules: TaxRules; status: YearRules['status']; note: string | null }> = {
  2026: { rules: RULES_2026, status: 'legge', note: null },
  2027: {
    rules: RULES_2027,
    status: 'provvisorie',
    note: 'Regole 2027 provvisorie: IRPEF dal disegno di legge di Bilancio 2027 (33% fino a 55.000 €), contributi INPS con i valori 2026 finché non escono le circolari di febbraio. Il DDL porta anche il forfettario a 100.000 € per le imposte, ma con IVA ancora a 85.000 € in attesa dell’UE: qui resta la soglia di 85.000 €.',
  },
};

export function rulesFor(year: number): YearRules {
  const years = Object.keys(TABLES).map(Number).sort((a, b) => a - b);
  const used = TABLES[year] ? year : year < years[0] ? years[0] : years.filter((y) => y <= year).at(-1)!;
  const t = TABLES[used];
  const note = used !== year ? `Per il ${year} uso le regole ${used}: le cifre possono differire da quelle vere.` : t.note;
  return { rules: t.rules, year: used, status: used !== year ? 'provvisorie' : t.status, note };
}

// ---------- Date e scadenze ----------

/** Se la scadenza cade di sabato o domenica slitta al lunedì. */
export function workingDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return dow === 6 ? addDays(iso, 2) : dow === 0 ? addDays(iso, 1) : iso;
}
const pad = (n: number) => String(n).padStart(2, '0');
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

export interface VatPeriod {
  key: string;
  label: string;
  from: string;
  to: string;
  due: string;
}

export function vatPeriods(year: number, period: 'mensile' | 'trimestrale'): VatPeriod[] {
  const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
  if (period === 'mensile') {
    return MESI.map((name, i) => {
      const m = i + 1;
      // agosto: il 16 slitta al 20 (proroga estiva); dicembre si versa il 16 gennaio
      const due = m === 12 ? `${year + 1}-01-16` : m === 7 ? `${year}-08-20` : `${year}-${pad(m + 1)}-16`;
      return { key: `${year}-${pad(m)}`, label: `${name} ${year}`, from: `${year}-${pad(m)}-01`, to: `${year}-${pad(m)}-${pad(lastDay(year, m))}`, due: workingDay(due) };
    });
  }
  const dues = [`${year}-05-16`, `${year}-08-20`, `${year}-11-16`, `${year + 1}-03-16`];
  return [1, 2, 3, 4].map((q) => ({
    key: `${year}-T${q}`,
    label: `${q}° trimestre ${year}`,
    from: `${year}-${pad(q * 3 - 2)}-01`,
    to: `${year}-${pad(q * 3)}-${pad(lastDay(year, q * 3))}`,
    due: workingDay(dues[q - 1]),
  }));
}

// ---------- IVA ----------

export type VatMode = 'ordinaria' | 'agricola' | 'nessuna';
export function vatMode(p: BusinessProfile | null): VatMode {
  if (!p) return 'nessuna';
  if (p.regime === 'forfettario' || p.regime === 'agri_esonero') return 'nessuna';
  return p.regime === 'agri_art34' ? 'agricola' : 'ordinaria';
}

export interface VatRow extends VatPeriod {
  sales_vat: number; // IVA sulle vendite
  purchase_vat: number; // IVA detraibile sugli acquisti (o forfettaria nel regime agricolo)
  carry_in: number; // credito (+) o debito minimo (−) dal periodo prima
  interest: number;
  pay: number; // da versare (0 se a credito o sotto 25,82 €)
  carry_out: number;
  invoices: number;
  receipts: number; // giorni con corrispettivi
  gross_due: number; // IVA del periodo prima dell'acconto di dicembre (base del metodo storico)
  acconto: number; // acconto IVA di dicembre scalato in questo periodo
}

interface VatAgg {
  direction: InvDirection;
  doc_type: string;
  vat: number;
  taxable: number;
  comp_rate: number | null;
  vat_deductible: number;
  esig: string | null;
}

/** Liquidazione IVA dell'anno, periodo per periodo, con il riporto di crediti e importi minimi. */
export function vatLiquidation(db: Db, year: number, p = businessProfile(db), withAcconto = true): VatRow[] | null {
  const mode = vatMode(p);
  if (mode === 'nessuna' || !p) return null;
  const periods = vatPeriods(year, p.vat_period ?? 'trimestrale');
  const quarterly = (p.vat_period ?? 'trimestrale') === 'trimestrale';
  let carry = 0; // + credito, − debito sotto soglia
  const rows: VatRow[] = [];
  const acc = withAcconto ? (accontoIva(db, year, p)?.amount ?? 0) : 0;
  const R = rulesFor(year).rules;
  for (const per of periods) {
    const { sales, purchases, invoices: n, receipts } = periodVat(db, p, per.from, per.to);
    const isLast = per.key.endsWith('T4') || per.key.endsWith('-12');
    const grossDue = Math.max(0, sales - purchases - carry);
    let balance = sales - purchases - carry - (isLast ? acc : 0);
    const carryIn = carry;
    let interest = 0, pay = 0;
    if (balance > 0) {
      if (quarterly) interest = Math.round(balance * R.interessiTrimestrali); // sull'ultimo trimestre: al netto dell'acconto
      if (balance + interest < R.sogliaVersamentoIva && !isLast) {
        carry = -balance; // si somma al periodo dopo
        balance = 0;
        interest = 0;
      } else {
        pay = balance + interest;
        carry = 0;
      }
    } else {
      carry = -balance;
    }
    rows.push({ ...per, sales_vat: sales, purchase_vat: purchases, carry_in: carryIn, interest, pay, carry_out: carry, invoices: n, receipts, gross_due: grossDue, acconto: isLast ? acc : 0 });
  }
  return rows;
}

/** IVA a debito e a credito di un intervallo di date: fatture e corrispettivi. */
export function periodVat(db: Db, p: BusinessProfile, from: string, to: string): { sales: number; purchases: number; invoices: number; receipts: number } {
  const mode = vatMode(p);
  const lines = db.all<VatAgg>(
    `SELECT i.direction, i.doc_type, v.vat_cents AS vat, v.taxable_cents AS taxable, i.comp_rate, i.vat_deductible, v.esigibilita AS esig
     FROM invoice_vat v JOIN invoices i ON i.id = v.invoice_id WHERE i.date BETWEEN ? AND ?`,
    [from, to],
  );
  const n = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM invoices WHERE date BETWEEN ? AND ?', [from, to])?.n ?? 0;
  let sales = 0, purchases = 0;
  for (const l of lines) {
    if (REVERSE_TYPES.has(l.doc_type)) {
      // reverse charge: IVA a debito e a credito, effetto nullo (salvo detrazione parziale)
      sales += l.vat;
      purchases += mode === 'ordinaria' && l.vat_deductible ? l.vat : 0;
      continue;
    }
    if (l.direction === 'emessa') {
      if (l.esig !== 'S') sales += l.vat; // in scissione dei pagamenti l'IVA la versa l'ente pubblico
      if (mode === 'agricola') purchases += Math.round((l.taxable * (l.comp_rate ?? p.comp_rate ?? 0)) / 100);
    } else if (mode === 'ordinaria' && l.vat_deductible) purchases += l.vat;
  }
  // corrispettivi: IVA scorporata dagli incassi; nel regime agricolo detrazione forfettaria con la percentuale di compensazione
  let days = 0;
  for (const r of receiptsVat(db, from, to)) {
    sales += r.vat;
    days += r.days;
    if (mode === 'agricola') purchases += Math.round((r.taxable * (p.comp_rate ?? 0)) / 100);
  }
  return { sales, purchases, invoices: n, receipts: days };
}

// ---------- Acconto IVA di dicembre ----------
// Art. 6 L. 405/1990: entro il 27 dicembre, il minore tra storico (88% dell'ultimo periodo dell'anno prima),
// previsionale (88% di quanto si prevede per l'ultimo periodo) e analitico (100% dell'IVA dal 1° del periodo al 20 dicembre).
// Non si versa sotto 103,29 €.

export interface AccontoIva {
  year: number;
  due: string;
  storico: number | null; // null = l'app non ha i dati dell'anno prima
  storico_base: number | null;
  analitico: number;
  analitico_from: string;
  amount: number; // quanto versare (il metodo più conveniente tra quelli calcolabili)
  method: 'storico' | 'analitico' | null;
  notes: string[];
}

export function accontoIva(db: Db, year: number, p = businessProfile(db)): AccontoIva | null {
  if (!p || vatMode(p) === 'nessuna') return null;
  const notes: string[] = [];
  const quarterly = (p.vat_period ?? 'trimestrale') === 'trimestrale';
  const due = workingDay(`${year}-12-27`);
  const R = rulesFor(year).rules;
  const hasPrev = (db.get<{ n: number }>('SELECT (SELECT COUNT(*) FROM invoices WHERE date BETWEEN ? AND ?) + (SELECT COUNT(*) FROM receipts WHERE date BETWEEN ? AND ?) AS n',
    [`${year - 1}-01-01`, `${year - 1}-12-31`, `${year - 1}-01-01`, `${year - 1}-12-31`])?.n ?? 0) > 0;
  let storico: number | null = null, base: number | null = null;
  if (hasPrev) {
    const prev = vatLiquidation(db, year - 1, p, false);
    base = prev?.at(-1)?.gross_due ?? 0;
    storico = Math.round(base * R.accontoIva.percentuale);
  } else notes.push(`Non ho fatture o corrispettivi del ${year - 1}: per il metodo storico serve l'IVA dovuta per ${quarterly ? 'il 4° trimestre (dichiarazione annuale)' : 'dicembre'} ${year - 1}. Se era a credito o l'attività è iniziata quest'anno, l'acconto non è dovuto.`);
  // analitico: dal 1° del mese (o del trimestre) al 20 dicembre, con il credito che arriva dal periodo prima
  const cur = vatLiquidation(db, year, p, false);
  const last = cur?.at(-1);
  const aFrom = quarterly ? `${year}-10-01` : `${year}-12-01`;
  const pv = periodVat(db, p, aFrom, `${year}-12-20`);
  const analitico = Math.max(0, pv.sales - pv.purchases - (last?.carry_in ?? 0));
  const options: ['storico' | 'analitico', number][] = [['analitico', analitico]];
  if (storico != null) options.unshift(['storico', storico]);
  const [method, best] = options.reduce((a, b) => (b[1] < a[1] ? b : a));
  const amount = best >= R.accontoIva.minimo ? best : 0;
  if (best > 0 && amount === 0) notes.push('Sotto 103,29 €: non si versa.');
  notes.push('Il metodo previsionale (88% di quanto prevedi per l’ultimo periodo) può convenire se dicembre sarà più leggero: se lo scegli e sbagli in difetto si pagano sanzioni.');
  return { year, due, storico, storico_base: base, analitico, analitico_from: aFrom, amount, method: amount ? method : null, notes };
}

// ---------- Ricavi e costi (principio di cassa) ----------

export interface YearFlows {
  year: number;
  revenue: number; // ricavi incassati (senza IVA)
  costs: number; // costi pagati deducibili (senza IVA detraibile)
  to_collect: number; // fatture emesse non ancora incassate
  volume: number; // volume d'affari IVA: imponibile delle fatture emesse nell'anno
  days: number; // giorni dell'anno trascorsi (per la proiezione)
  revenue_proj: number;
  costs_proj: number;
}

const EXCLUDED_COSTS = ['Imposte e contributi', 'Investimenti (macchine, impianti)', 'IVA versata', 'Rate dei finanziamenti'];

/**
 * Interessi delle rate dei finanziamenti dell'impresa scadute tra from e to: sono un costo deducibile,
 * mentre la quota capitale no. Le rate pagate (abbinate o in "Rate dei finanziamenti") si tolgono dai costi
 * e al loro posto entrano solo gli interessi.
 */
export function businessLoanInterest(db: Db, from: string, to: string): number {
  const loans = db.all<Loan & { acc_scope: string | null }>(
    'SELECT l.*, a.scope AS acc_scope FROM loans l LEFT JOIN accounts a ON a.id = l.account_id',
  );
  let tot = 0;
  for (const l of loans) {
    if ((l.scope ?? l.acc_scope ?? 'casa') !== 'impresa') continue;
    for (const r of amortization(l)) if (r.date >= from && r.date <= to) tot += r.interest_cents;
  }
  return tot;
}

export function yearFlows(db: Db, year: number, today = todayIso()): YearFlows {
  const from = `${year}-01-01`, to = `${year}-12-31`;
  const p = businessProfile(db);
  const noVat = vatMode(p) === 'nessuna';
  const inv = (dir: InvDirection) =>
    db.get<{ net: number; gross: number; nd: number }>(
      `SELECT COALESCE(SUM(taxable_cents),0) AS net, COALESCE(SUM(total_cents),0) AS gross,
              COALESCE(SUM(CASE WHEN vat_deductible = 0 THEN vat_cents ELSE 0 END),0) AS nd
       FROM invoices WHERE direction = ? AND paid_date BETWEEN ? AND ? AND doc_type NOT IN ('TD16','TD17','TD18','TD19','TD21','TD27')`,
      [dir, from, to],
    )!;
  const sales = inv('emessa');
  const buys = inv('ricevuta');
  // movimenti dell'impresa non legati a fatture (vendite al banco, spese senza fattura elettronica, stipendi…)
  // stessa regola delle statistiche (ambiti.ts): conta la quota d'impresa di ogni movimento, da qualunque conto sia pagato
  const linked = new Set(db.all<{ id: number }>('SELECT paid_tx_id AS id FROM invoices WHERE paid_tx_id IS NOT NULL').map((r) => r.id));
  const loanTx = new Set(db.all<{ id: number }>("SELECT id FROM transactions WHERE plan_ref LIKE 'l:%'").map((r) => r.id));
  const catNames = new Map(db.all<{ id: number; name: string }>('SELECT id, name FROM categories').map((c) => [c.id, c.name]));
  const tx = { inc: 0, exp: 0 };
  for (const l of legs(db, from, to, 'impresa')) {
    if (l.kind !== 'flow' || linked.has(l.id) || loanTx.has(l.id)) continue;
    if (l.amount_cents > 0) tx.inc += l.amount_cents;
    else if (!EXCLUDED_COSTS.includes(catNames.get(l.category_id ?? -1) ?? '')) tx.exp -= l.amount_cents;
  }
  const toCollect = db.get<{ s: number }>(
    // quanto arriverà davvero: totale meno ritenuta (sulle note di credito la ritenuta riduce lo storno)
    "SELECT COALESCE(SUM(total_cents - CASE WHEN total_cents >= 0 THEN withholding_cents ELSE -withholding_cents END),0) AS s FROM invoices WHERE direction = 'emessa' AND paid_date IS NULL AND date <= ?",
    [to],
  )!.s;
  const volume = db.get<{ s: number }>(
    "SELECT COALESCE(SUM(taxable_cents),0) AS s FROM invoices WHERE direction = 'emessa' AND date BETWEEN ? AND ? AND doc_type NOT IN ('TD16','TD17','TD18','TD19','TD21')",
    [from, to],
  )!.s;
  const volumeAll = volume + receiptsVat(db, from, to).reduce((t, r) => t + r.taxable, 0);
  // senza IVA (forfettario, esonero) i ricavi sono il totale fatturato e l'IVA pagata è un costo;
  // la ritenuta d'acconto subita è un anticipo d'imposta, non riduce i ricavi
  const revenue = (noVat ? sales.gross : sales.net) + tx.inc;
  const interest = businessLoanInterest(db, from, today < to ? today : to);
  const costs = (noVat ? buys.gross : buys.net + buys.nd) + tx.exp + interest;
  const yearDays = year % 4 === 0 ? 366 : 365;
  const days = today < from ? 0 : today > to ? yearDays : Math.max(1, Math.round((Date.parse(today) - Date.parse(from)) / 86400000) + 1);
  const k = days > 0 && days < yearDays ? yearDays / days : 1;
  return { year, revenue, costs, to_collect: toCollect, volume: volumeAll, days, revenue_proj: Math.round(revenue * k), costs_proj: Math.round(costs * k) };
}

// ---------- Soglie ----------

export interface Threshold {
  level: 'rosso' | 'arancio' | 'info';
  text: string;
}

export function thresholds(db: Db, today = todayIso()): Threshold[] {
  const p = businessProfile(db);
  if (!p) return [];
  const year = Number(today.slice(0, 4));
  const f = yearFlows(db, year, today);
  const R = rulesFor(year).rules;
  const out: Threshold[] = [];
  const eur = (c: number) => euro(c / 100, { maximumFractionDigits: 0 });
  if (p.regime === 'agri_esonero') {
    const v = f.volume;
    const s = R.esoneroAgricolo;
    if (v > s) out.push({ level: 'rosso', text: `Volume d’affari ${eur(v)}: superati i 7.000 € del regime di esonero. Dall’anno prossimo passi al regime speciale IVA agricolo.` });
    else if (v >= s * 0.8) out.push({ level: 'arancio', text: `Volume d’affari ${eur(v)} su 7.000 € del regime di esonero (${Math.round((v / s) * 100)}%).` });
  }
  if (p.regime === 'forfettario') {
    const r = f.revenue;
    const { soglia, uscitaImmediata } = R.forfettario;
    if (r > uscitaImmediata) out.push({ level: 'rosso', text: `Ricavi ${eur(r)}: oltre 100.000 € si esce subito dal forfettario. Dalla fattura che ha superato la soglia va applicata l’IVA.` });
    else if (r > soglia) out.push({ level: 'arancio', text: `Ricavi ${eur(r)}: superati gli 85.000 €. Dal ${year + 1} esci dal forfettario (regime ordinario).` });
    else if (r >= soglia * 0.8) out.push({ level: 'info', text: `Ricavi ${eur(r)} su 85.000 € del forfettario (${Math.round((r / soglia) * 100)}%).` });
    else if (f.revenue_proj > soglia && f.days >= 60) out.push({ level: 'info', text: `Con questo ritmo chiuderesti l’anno a circa ${eur(f.revenue_proj)}, sopra la soglia del forfettario.` });
  }
  return out;
}

// ---------- Stime di imposte e contributi ----------

export function irpef(income: number, year = new Date().getFullYear()): number {
  let tax = 0, prev = 0;
  for (const b of rulesFor(year).rules.irpef) {
    if (income <= prev) break;
    tax += (Math.min(income, b.upTo) - prev) * b.rate;
    prev = b.upTo;
  }
  return Math.round(tax);
}

/** Detrazione per redditi di impresa minore e lavoro autonomo (art. 13, c. 5 TUIR). */
export function detrazioneAutonomi(income: number): number {
  const r = income / 100;
  if (r <= 5500) return 1265_00;
  if (r <= 28000) return Math.round((500 + (765 * (28000 - r)) / 22500) * 100);
  if (r <= 50000) return Math.round(((500 * (50000 - r)) / 22000) * 100);
  return 0;
}

export interface Contributions {
  fixed: number; // quota fissa sul minimale (rate trimestrali)
  variable: number; // quota sul reddito oltre il minimale, o gestione separata
  total: number;
  note: string | null;
}

export function contributions(p: BusinessProfile, income: number, year = new Date().getFullYear()): Contributions {
  const R = rulesFor(year).rules.inps;
  const inc = Math.max(0, Math.min(income, R.massimale));
  if (p.inps === 'artigiani' || p.inps === 'commercianti') {
    const g = R[p.inps];
    const k = p.regime === 'forfettario' && p.riduzione35 ? 1 - R.riduzione35 : 1;
    const fixed = Math.round(g.fisso * k);
    const variable = Math.round(Math.max(0, inc - R.minimale) * g.aliquota * k);
    return { fixed, variable, total: fixed + variable, note: null };
  }
  if (p.inps === 'gestione_separata') {
    const v = Math.round(inc * (p.gs_ridotta ? R.gestioneSeparataRidotta : R.gestioneSeparata));
    return { fixed: 0, variable: v, total: v, note: null };
  }
  if (p.inps === 'cd_iap' || p.inps === 'cassa') {
    const t = p.inps_annual_cents ?? 0;
    return { fixed: t, variable: 0, total: t, note: p.inps_annual_cents ? null : 'Inserisci l’importo annuo dei contributi (dall’avviso INPS o dalla cassa) nel profilo.' };
  }
  return { fixed: 0, variable: 0, total: 0, note: null };
}

export interface Estimate {
  year: number;
  kind: 'forfettario' | 'irpef' | 'agricolo';
  revenue: number;
  costs: number;
  income: number; // reddito prima dei contributi
  contributions: Contributions;
  taxable: number;
  tax: number; // imposta sostitutiva o IRPEF in più dovuta all'impresa
  surtax: number; // addizionali
  total: number; // imposte + contributi
  rate_label: string;
  notes: string[];
}

export function estimate(p: BusinessProfile, year: number, revenue: number, costs: number): Estimate {
  const notes: string[] = [];
  const yr = rulesFor(year);
  const RY = yr.rules;
  if (yr.note) notes.push(yr.note);
  const other = p.other_income_cents ?? 0;
  const addPct = (p.addizionali_pct ?? 2) / 100;
  const tx = (v: number) => irpef(v, year);
  const marginal = (taxable: number) => {
    const extra = tx(other + taxable) - tx(other);
    const det = other === 0 ? Math.min(detrazioneAutonomi(taxable), tx(taxable)) : 0;
    return Math.max(0, extra - det);
  };
  if (p.regime === 'forfettario') {
    const coeff = p.coefficient ?? 0.78;
    const income = Math.round(revenue * coeff);
    const c = contributions(p, income, year);
    const taxable = Math.max(0, income - c.total);
    const startup = p.start_year != null && year - p.start_year < RY.forfettario.anniStartup;
    const rate = startup ? RY.forfettario.aliquotaStartup : RY.forfettario.aliquota;
    const tax = Math.round(taxable * rate);
    if (!p.coefficient) notes.push('Coefficiente di redditività non impostato: uso 78%. Impostalo nel profilo secondo il tuo codice ATECO.');
    notes.push('I contributi dedotti sono quelli di competenza dell’anno: in dichiarazione si deducono quelli pagati nell’anno.');
    if (c.note) notes.push(c.note);
    return { year, kind: 'forfettario', revenue, costs: 0, income, contributions: c, taxable, tax, surtax: 0, total: tax + c.total, rate_label: `imposta sostitutiva ${Math.round(rate * 100)}%`, notes };
  }
  if (p.regime === 'semplificato') {
    const income = Math.max(0, revenue - costs);
    const c = contributions(p, income, year);
    const taxable = Math.max(0, income - c.total);
    const tax = marginal(taxable);
    const surtax = Math.round(taxable * addPct);
    notes.push('I beni strumentali (macchine, impianti) non sono contati come costo: vanno ammortizzati, li calcola il consulente.');
    if (other) notes.push('Con altri redditi la detrazione per lavoro autonomo non è applicata: la stima è prudente.');
    if (c.note) notes.push(c.note);
    return { year, kind: 'irpef', revenue, costs, income, contributions: c, taxable, tax, surtax, total: tax + surtax + c.total, rate_label: 'IRPEF a scaglioni + addizionali', notes };
  }
  // agricolo: reddito dai dati catastali, non dai ricavi
  const A = RY.agrari;
  const dom = p.rendita_dominicale_cents ?? 0;
  const agr = p.rendita_agraria_cents ?? 0;
  const income = Math.round((dom * (1 + A.rivalDominicale) + agr * (1 + A.rivalAgrario)) * (1 + A.rivalUlteriore));
  let taxable = income;
  if (p.inps === 'cd_iap') {
    taxable = income <= A.esenteCdIap ? 0 : income <= A.metaCdIap ? Math.round((income - A.esenteCdIap) * 0.5) : Math.round((A.metaCdIap - A.esenteCdIap) * 0.5 + (income - A.metaCdIap));
    notes.push('Coltivatori diretti e IAP: redditi agrari esenti fino a 10.000 €, al 50% fino a 15.000 €.');
  }
  const c = contributions(p, income, year);
  const tax = Math.max(0, tx(other + taxable) - tx(other));
  const surtax = Math.round(taxable * addPct);
  if (!dom && !agr) notes.push('Inserisci i redditi dominicale e agrario dei terreni (dalla visura catastale) nel profilo: il reddito agricolo si calcola da quelli, non dai ricavi.');
  notes.push('Attività connesse (agriturismo, trasformazione oltre i limiti, contoterzismo) non sono incluse.');
  if (c.note) notes.push(c.note);
  return { year, kind: 'agricolo', revenue, costs, income, contributions: c, taxable, tax, surtax, total: tax + surtax + c.total, rate_label: 'IRPEF su redditi catastali', notes };
}

/** Stima per l'anno dai dati dell'app; per l'anno in corso usa la proiezione a fine anno. */
export function estimateYear(db: Db, year: number, today = todayIso(), projected = true): Estimate | null {
  const p = businessProfile(db);
  if (!p) return null;
  const f = yearFlows(db, year, today);
  return estimate(p, year, projected ? f.revenue_proj : f.revenue, projected ? f.costs_proj : f.costs);
}

// ---------- Calendario F24 ----------

export interface F24Item {
  date: string;
  title: string;
  cents: number; // positivo = da pagare
  kind: 'iva' | 'imposte' | 'contributi';
  estimated: boolean;
}

function accontiSplit(prevTax: number, isa: boolean, year: number): [number, number] {
  const { minimo, unicaRata } = rulesFor(year).rules.acconti;
  if (prevTax <= minimo) return [0, 0];
  if (prevTax <= unicaRata) return [0, prevTax];
  const first = Math.round(prevTax * (isa ? 0.5 : 0.4));
  return [first, prevTax - first];
}

/** Versamenti che cadono nell'anno indicato (più quelli di gennaio-marzo dell'anno dopo legati all'anno). */
export function f24Schedule(db: Db, year: number, today = todayIso()): F24Item[] {
  const p = businessProfile(db);
  if (!p) return [];
  const out: F24Item[] = [];
  const add = (date: string, title: string, cents: number, kind: F24Item['kind'], estimated: boolean) => {
    if (cents > 0) out.push({ date: workingDay(date), title, cents, kind, estimated });
  };
  // IVA: periodi dell'anno (gli ultimi si pagano l'anno dopo) + saldo dell'anno prima
  const vat = vatLiquidation(db, year, p);
  const prevVat = vatLiquidation(db, year - 1, p);
  for (const r of [...(prevVat ?? []), ...(vat ?? [])]) {
    if (r.due.slice(0, 4) !== String(year)) continue;
    add(r.due, `IVA ${r.label}`, r.pay, 'iva', r.to >= today);
  }
  // acconto IVA di dicembre
  const acc = accontoIva(db, year, p);
  if (acc) add(acc.due, `IVA: acconto ${year}`, acc.amount, 'iva', true);
  // IMU degli immobili dell'impresa (quelli di casa sono nell'agenda)
  for (const m of imuSchedule(db, year, 'impresa')) add(m.date, m.title, m.cents, 'imposte', false);
  const est = estimateYear(db, year, today);
  if (!est) return out.sort((x, y) => x.date.localeCompare(y.date));
  const thisYear = Number(today.slice(0, 4));
  const estOf = (y: number): Estimate | null => {
    if (y === thisYear) return estimateYear(db, y, today);
    if (y > thisYear) return null;
    const f = yearFlows(db, y, today);
    return f.revenue || f.costs ? estimate(p, y, f.revenue, f.costs) : null;
  };
  const taxOf = (y: number): number | null => (y === thisYear - 1 && p.prev_tax_cents != null ? p.prev_tax_cents : estOf(y)?.tax ?? null);
  const accontiPaid = (y: number): number | null => {
    if (y === thisYear - 1 && p.prev_acconti_cents != null) return p.prev_acconti_cents;
    const t = taxOf(y - 1);
    return t == null ? null : accontiSplit(t, !!p.isa, y).reduce((x, z) => x + z, 0);
  };
  const prev = estOf(year - 1);
  const base = prev ?? est;
  // imposte: saldo dell'anno prima (30 giugno) e acconti dell'anno (metodo storico)
  const prevTax = taxOf(year - 1) ?? est.tax;
  const paid = accontiPaid(year - 1);
  if (paid != null && taxOf(year - 1) != null) add(`${year}-06-30`, `Imposte: saldo ${year - 1}`, (taxOf(year - 1) ?? 0) - paid, 'imposte', true);
  const [a1, a2] = accontiSplit(prevTax, !!p.isa, year);
  add(`${year}-06-30`, `Imposte: 1° acconto ${year}`, a1, 'imposte', true);
  add(`${year}-11-30`, `Imposte: ${a1 ? '2°' : 'unico'} acconto ${year}`, a2, 'imposte', true);
  if (base.surtax) add(`${year}-06-30`, `Addizionali ${year - 1} (saldo)`, base.surtax, 'imposte', true);
  // contributi sul reddito: saldo dell'anno prima meno gli acconti versati (calcolati sull'anno ancora prima)
  const prevVar = prev?.contributions.variable ?? null;
  const prev2Var = estOf(year - 2)?.contributions.variable ?? null;
  if (prevVar != null && prev2Var != null && (p.inps === 'artigiani' || p.inps === 'commercianti' || p.inps === 'gestione_separata')) {
    const paidVar = p.inps === 'gestione_separata' ? Math.round(prev2Var * 0.8) : prev2Var;
    add(`${year}-06-30`, `INPS: saldo ${year - 1} sul reddito`, prevVar - paidVar, 'contributi', true);
  }
  // contributi
  if (p.inps === 'artigiani' || p.inps === 'commercianti') {
    const q = Math.round(est.contributions.fixed / 4);
    add(`${year}-05-16`, `INPS ${p.inps}: 1ª rata fissa`, q, 'contributi', false);
    add(`${year}-08-20`, `INPS ${p.inps}: 2ª rata fissa`, q, 'contributi', false);
    add(`${year}-11-16`, `INPS ${p.inps}: 3ª rata fissa`, q, 'contributi', false);
    add(`${year + 1}-02-16`, `INPS ${p.inps}: 4ª rata fissa`, est.contributions.fixed - 3 * q, 'contributi', false);
    const v = base.contributions.variable;
    add(`${year}-06-30`, `INPS ${p.inps}: 1° acconto sul reddito oltre il minimale`, Math.round(v / 2), 'contributi', true);
    add(`${year}-11-30`, `INPS ${p.inps}: 2° acconto sul reddito oltre il minimale`, v - Math.round(v / 2), 'contributi', true);
  } else if (p.inps === 'gestione_separata') {
    const v = base.contributions.variable;
    add(`${year}-06-30`, 'Gestione separata: 1° acconto', Math.round(v * 0.4), 'contributi', true);
    add(`${year}-11-30`, 'Gestione separata: 2° acconto', Math.round(v * 0.4), 'contributi', true);
  } else if (p.inps === 'cd_iap' && p.inps_annual_cents) {
    const q = Math.round(p.inps_annual_cents / 4);
    add(`${year}-07-16`, 'INPS CD/IAP: 1ª rata', q, 'contributi', false);
    add(`${year}-09-16`, 'INPS CD/IAP: 2ª rata', q, 'contributi', false);
    add(`${year}-11-16`, 'INPS CD/IAP: 3ª rata', q, 'contributi', false);
    add(`${year + 1}-01-16`, 'INPS CD/IAP: 4ª rata', p.inps_annual_cents - 3 * q, 'contributi', false);
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Quanto mettere da parte ogni mese per imposte e contributi dell'anno. */
export function monthlyReserve(e: Estimate): number {
  return Math.round(e.total / 12);
}

// ---------- Salvadanaio delle tasse ----------
// I soldi per gli F24 restano sul conto dell'impresa: l'app tiene la quota "impegnata per le tasse".

export interface ReserveSettings {
  /** movimenti della quota tenuta nell'app: + messo da parte, − usato */
  moves: { date: string; cents: number; note?: string }[];
}

const RKEY = 'tax_reserve';

export function reserveSettings(db: Db): ReserveSettings {
  try {
    const r = JSON.parse(db.getMeta(RKEY) ?? '') as ReserveSettings;
    return { moves: Array.isArray(r.moves) ? r.moves : [] };
  } catch {
    return { moves: [] };
  }
}

export function saveReserveSettings(db: Db, s: ReserveSettings) {
  db.setMeta(RKEY, JSON.stringify(s));
}

export function addReserveMove(db: Db, cents: number, date = todayIso(), note?: string) {
  const s = reserveSettings(db);
  saveReserveSettings(db, { ...s, moves: [...s.moves, { date, cents, ...(note ? { note } : {}) }] });
}

export interface ReserveStatus {
  balance: number; // quota messa da parte oggi
  business_liquid: number; // saldo dei conti dell'impresa
  free: number; // saldo dei conti dell'impresa meno la quota per le tasse
  upcoming: F24Item[]; // F24 dei prossimi 12 mesi
  needed_12m: number;
  monthly: number; // quanto mettere da parte al mese per arrivare pronti a ogni scadenza
  binding: F24Item | null; // la scadenza che decide la cifra mensile
  next: F24Item | null;
  shortfall_next: number; // quanto manca per la prossima scadenza
  level: 'ok' | 'indietro' | 'scoperto';
}

const monthsBetween = (a: string, b: string) => Math.max(0, (Date.parse(b) - Date.parse(a)) / (86400000 * 30.44));

export function reserveStatus(db: Db, today = todayIso()): ReserveStatus | null {
  const p = businessProfile(db);
  if (!p) return null;
  const s = reserveSettings(db);
  // scelta di Anto (26/11): i soldi restano sul conto dell'impresa, la quota è tenuta solo nell'app
  const balance = s.moves.filter((m) => m.date <= today).reduce((t, m) => t + m.cents, 0);
  const liquid = db.get<{ s: number }>(
    `SELECT COALESCE(SUM(a.opening_balance_cents),0) + COALESCE((SELECT SUM(t.amount_cents) FROM transactions t JOIN accounts b ON b.id = t.account_id
       WHERE b.scope = 'impresa' AND b.archived = 0 AND b.kind <> 'investimenti' AND t.date <= ?),0) AS s
     FROM accounts a WHERE a.scope = 'impresa' AND a.archived = 0 AND a.kind <> 'investimenti'`,
    [today],
  )!.s;
  const y = Number(today.slice(0, 4));
  const horizon = addDays(today, 365);
  const seen = new Set<string>();
  const upcoming = [...f24Schedule(db, y, today), ...f24Schedule(db, y + 1, today)]
    .filter((f) => f.date >= today && f.date <= horizon && !seen.has(f.date + f.title) && seen.add(f.date + f.title))
    .sort((a, b) => a.date.localeCompare(b.date));
  // per ogni scadenza: (totale fino a lì − quanto c'è già) / mesi che mancano; vince la più stringente
  let cum = 0, monthly = 0;
  let binding: F24Item | null = null;
  for (const f of upcoming) {
    cum += f.cents;
    const missing = cum - balance;
    if (missing <= 0) continue;
    const need = Math.round(missing / Math.max(1, monthsBetween(today, f.date)));
    if (need > monthly) { monthly = need; binding = f; }
  }
  const next = upcoming[0] ?? null;
  const nextDate = next?.date;
  const dueNext = nextDate ? upcoming.filter((f) => f.date === nextDate).reduce((t, f) => t + f.cents, 0) : 0;
  const shortfall = Math.max(0, dueNext - balance);
  const daysToNext = nextDate ? Math.round((Date.parse(nextDate) - Date.parse(today)) / 86400000) : Infinity;
  const level = shortfall > 0 && daysToNext <= 30 ? 'scoperto' : binding && monthsBetween(today, binding.date) < 3 ? 'indietro' : 'ok';
  return {
    balance,
    business_liquid: liquid,
    free: liquid - balance,
    upcoming,
    needed_12m: cum,
    monthly,
    binding,
    next,
    shortfall_next: shortfall,
    level,
  };
}
