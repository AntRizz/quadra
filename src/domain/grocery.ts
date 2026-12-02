// Spesa e risparmio: lista della spesa, prezzi visti, spese al supermercato già registrate.
// Tutto collegato ai movimenti: la spesa del mese si legge dalla categoria "Spesa" (riconosciuta dal
// dizionario: Esselunga, Conad, Lidl…), il negozio dal testo del movimento, il tetto dal budget.
// Quando chiudi una spesa dalla lista, Quadra la abbina da sola al pagamento importato (stesso importo,
// pochi giorni dopo) oppure, se scegli il conto, crea il movimento. Nessuno schema nuovo: un'unica chiave meta.
import type { Db } from '../db/database';
import { DICTIONARY } from './dictionary';
import { lightNormalize } from './rules';
import { addDays, addMonths, todayIso } from './dates';
import { addTransaction, setCategory } from './repo';
import { setBudget } from './planRepo';

const META = 'grocery';

export type Unit = 'pz' | 'kg' | 'l';
export interface ListItem { id: string; name: string; qty?: string; done: boolean }
export interface PriceSeen { key: string; name: string; store: string; date: string; cents: number; unit: Unit }
export interface Trip { id: string; date: string; store: string; total_cents: number; tx_id: number | null; account_id?: number | null }
export interface GroceryData {
  list: ListItem[];
  prices: PriceSeen[];
  trips: Trip[];
  /** quante volte un prodotto è stato comprato dalla lista: base per gli "abituali" */
  bought: Record<string, { name: string; count: number; last: string }>;
}

const EMPTY: GroceryData = { list: [], prices: [], trips: [], bought: {} };

export function loadGrocery(db: Db): GroceryData {
  try {
    const raw = db.getMeta(META);
    if (!raw) return structuredClone(EMPTY);
    const d = JSON.parse(raw) as Partial<GroceryData>;
    return { list: d.list ?? [], prices: d.prices ?? [], trips: d.trips ?? [], bought: d.bought ?? {} };
  } catch {
    return structuredClone(EMPTY);
  }
}

function save(db: Db, d: GroceryData) {
  // lo storico prezzi resta leggero: al massimo 2.000 prezzi e 400 spese
  d.prices = d.prices.slice(-2000);
  d.trips = d.trips.slice(-400);
  db.setMeta(META, JSON.stringify(d));
}

let seq = 0;
const newId = () => `${Date.now().toString(36)}${(seq++).toString(36)}`;

/** Chiave di confronto di un prodotto: minuscole, senza accenti e punteggiatura. "Latte  Intero!" = "latte intero". */
export function itemKey(name: string): string {
  return lightNormalize(name).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function cleanName(name: string): string {
  const t = name.trim().replace(/\s+/g, ' ');
  return t ? t[0].toUpperCase() + t.slice(1) : t;
}

// ---------- Lista ----------

export function addItem(db: Db, name: string, qty?: string): boolean {
  const n = cleanName(name);
  if (!n) return false;
  const d = loadGrocery(db);
  const k = itemKey(n);
  if (d.list.some((i) => itemKey(i.name) === k && !i.done)) return false; // già in lista
  d.list.push({ id: newId(), name: n, qty: qty?.trim() || undefined, done: false });
  save(db, d);
  return true;
}

export function toggleItem(db: Db, id: string) {
  const d = loadGrocery(db);
  const it = d.list.find((i) => i.id === id);
  if (!it) return;
  it.done = !it.done;
  save(db, d);
}

export function removeItem(db: Db, id: string) {
  const d = loadGrocery(db);
  d.list = d.list.filter((i) => i.id !== id);
  save(db, d);
}

/** Prodotti comprati almeno 3 volte che ora non sono in lista, dai più frequenti. */
export function staples(d: GroceryData, min = 3): { key: string; name: string; count: number }[] {
  const inList = new Set(d.list.filter((i) => !i.done).map((i) => itemKey(i.name)));
  return Object.entries(d.bought)
    .filter(([k, v]) => v.count >= min && !inList.has(k))
    .map(([key, v]) => ({ key, name: v.name, count: v.count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function addStaples(db: Db): number {
  const d = loadGrocery(db);
  const add = staples(d);
  for (const s of add) d.list.push({ id: newId(), name: s.name, done: false });
  if (add.length) save(db, d);
  return add.length;
}

// ---------- Negozi riconosciuti dal testo del movimento ----------

const STORE_WORDS = (DICTIONARY.find((e) => e.category === 'Alimentari › Spesa')?.keywords ?? [])
  // le parole generiche non sono un'insegna
  .filter((k) => !['supermercato', 'market', 'alimentari', 'macelleria', 'panificio', 'forno', 'ortofrutta', 'iper'].includes(k))
  .sort((a, b) => b.length - a.length); // "pam panorama" prima di "pam", "ipercoop" prima di "coop"

const STORE_LABEL: Record<string, string> = { 'md discount': 'MD', naturasi: 'NaturaSì', 'pam panorama': 'Pam', 'pam local': 'Pam', ipercoop: 'Coop', interspar: 'Despar', eurospar: 'Despar', tuodi: 'Tuodì', 'il gigante': 'Il Gigante' };

function titleCase(s: string): string {
  return s.replace(/\b\p{L}/gu, (c) => c.toUpperCase());
}

/** Insegna del supermercato letta dalla descrizione del movimento; se non la riconosco, le prime parole pulite. */
export function storeFromDescription(description: string): string {
  const text = ` ${lightNormalize(description).replace(/[^a-z0-9]+/g, ' ').trim()} `;
  for (const w of STORE_WORDS) if (text.includes(` ${w} `)) return STORE_LABEL[w] ?? titleCase(w);
  const words = text
    .trim()
    .split(' ')
    .filter((w) => w.length > 2 && !/\d/.test(w) && !['pagamento', 'pos', 'carta', 'acquisto', 'presso', 'del', 'con', 'spa', 'srl', 'the'].includes(w));
  return titleCase(words.slice(0, 2).join(' ')) || 'Altro';
}

// ---------- Movimenti della spesa ----------

/** Categorie che contano come spesa alimentare: ogni voce chiamata "Spesa" e le sue sotto-voci. */
export function groceryCategoryIds(db: Db): number[] {
  const own = db.all<{ id: number }>("SELECT id FROM categories WHERE lower(name) = 'spesa' AND kind = 'uscita'").map((r) => r.id);
  if (!own.length) return [];
  const kids = db.all<{ id: number }>(`SELECT id FROM categories WHERE parent_id IN (${own.map(() => '?').join(',')})`, own).map((r) => r.id);
  return [...own, ...kids];
}

function categoryIdsNamed(db: Db, names: string[]): number[] {
  return db.all<{ id: number }>(`SELECT id FROM categories WHERE kind = 'uscita' AND lower(name) IN (${names.map(() => '?').join(',')})`, names.map((n) => n.toLowerCase())).map((r) => r.id);
}

interface GTx { id: number; date: string; cents: number; description: string }

function groceryTx(db: Db, from: string, to: string, ids = groceryCategoryIds(db)): GTx[] {
  if (!ids.length) return [];
  return db.all<GTx>(
    `SELECT id, date, -amount_cents AS cents, description FROM transactions
      WHERE is_transfer = 0 AND amount_cents < 0 AND date BETWEEN ? AND ? AND category_id IN (${ids.map(() => '?').join(',')})
      ORDER BY date`,
    [from, to, ...ids],
  );
}

function sumOut(db: Db, ids: number[], from: string, to: string): number {
  if (!ids.length) return 0;
  const r = db.get<{ s: number }>(
    `SELECT COALESCE(SUM(-amount_cents), 0) AS s FROM transactions WHERE is_transfer = 0 AND amount_cents < 0 AND date BETWEEN ? AND ? AND category_id IN (${ids.map(() => '?').join(',')})`,
    [from, to, ...ids],
  );
  return Number(r?.s ?? 0);
}

const monthStart = (iso: string) => `${iso.slice(0, 7)}-01`;
const monthEnd = (iso: string) => addDays(addMonths(monthStart(iso), 1, 1), -1);

export interface StoreStat { store: string; visits: number; total_cents: number; avg_cents: number }
export interface GrocerySummary {
  has_category: boolean;
  month: string;
  spent_cents: number;
  prev_month_cents: number;
  avg3_cents: number; // media dei 3 mesi completi prima di questo
  projected_cents: number; // a fine mese al ritmo attuale
  visits_month: number;
  avg_ticket_cents: number; // scontrino medio negli ultimi 3 mesi
  visits_per_month: number; // media ultimi 3 mesi
  stores: StoreStat[]; // ultimi 3 mesi
  budget_cents: number | null;
  budget_category_id: number | null;
  eating_out_cents: number; // ristoranti e consegne, media mensile 3 mesi
}

export function grocerySummary(db: Db, today = todayIso()): GrocerySummary {
  const ids = groceryCategoryIds(db);
  const ms = monthStart(today);
  const from3 = addMonths(ms, -3, 1);
  const end3 = addDays(ms, -1);
  const month = groceryTx(db, ms, today, ids);
  const last3 = groceryTx(db, from3, end3, ids);
  const spent = month.reduce((s, t) => s + t.cents, 0);
  const prevFrom = addMonths(ms, -1, 1);
  const prev = last3.filter((t) => t.date >= prevFrom).reduce((s, t) => s + t.cents, 0);
  const avg3 = Math.round(last3.reduce((s, t) => s + t.cents, 0) / 3);
  const day = Number(today.slice(8, 10));
  const dim = Number(monthEnd(today).slice(8, 10));
  // all'inizio del mese il ritmo è inaffidabile: uso la media come riferimento fino al 7
  const projected = day >= 7 || !avg3 ? Math.round((spent / day) * dim) : Math.max(spent, avg3);

  const window = [...last3, ...month];
  const byStore = new Map<string, StoreStat>();
  for (const t of window) {
    const name = storeFromDescription(t.description);
    const s = byStore.get(name) ?? { store: name, visits: 0, total_cents: 0, avg_cents: 0 };
    s.visits++;
    s.total_cents += t.cents;
    byStore.set(name, s);
  }
  const stores = [...byStore.values()].map((s) => ({ ...s, avg_cents: Math.round(s.total_cents / s.visits) })).sort((a, b) => b.total_cents - a.total_cents);

  const budget = ids.length ? db.get<{ category_id: number; amount_cents: number }>(`SELECT category_id, amount_cents FROM budgets WHERE category_id IN (${ids.map(() => '?').join(',')}) ORDER BY amount_cents DESC LIMIT 1`, ids) : undefined;
  const out = categoryIdsNamed(db, ['Ristoranti e bar', 'Consegne a domicilio']);
  return {
    has_category: ids.length > 0,
    month: today.slice(0, 7),
    spent_cents: spent,
    prev_month_cents: prev,
    avg3_cents: avg3,
    projected_cents: projected,
    visits_month: month.length,
    avg_ticket_cents: last3.length ? Math.round(last3.reduce((s, t) => s + t.cents, 0) / last3.length) : 0,
    visits_per_month: Math.round((last3.length / 3) * 10) / 10,
    stores,
    budget_cents: budget?.amount_cents ?? null,
    budget_category_id: budget?.category_id ?? ids[0] ?? null,
    eating_out_cents: Math.round(sumOut(db, out, from3, end3) / 3),
  };
}

/** Tetto proposto: media degli ultimi 3 mesi arrotondata ai 10 € sotto, meno il 5% (un obiettivo raggiungibile). */
export function suggestedBudget(s: GrocerySummary): number {
  if (s.avg3_cents <= 0) return 0;
  return Math.max(1000, Math.floor((s.avg3_cents * 0.95) / 1000) * 1000);
}

export function applySuggestedBudget(db: Db, s: GrocerySummary): boolean {
  const cents = suggestedBudget(s);
  if (!cents || s.budget_category_id == null) return false;
  setBudget(db, s.budget_category_id, cents);
  return true;
}

// ---------- Prezzi ----------

export function recordPrice(d: GroceryData, name: string, store: string, date: string, cents: number, unit: Unit = 'pz') {
  const n = cleanName(name);
  if (!n || !store.trim() || cents <= 0) return;
  d.prices.push({ key: itemKey(n), name: n, store: store.trim(), date, cents, unit });
}

export interface BestPrice { key: string; name: string; unit: Unit; best_store: string; best_cents: number; worst_store: string; worst_cents: number; saving_pct: number }

/** Per ogni prodotto visto in almeno due negozi (stessa unità): l'ultimo prezzo di ciascun negozio, il più basso e il più alto. */
export function bestPrices(d: GroceryData): BestPrice[] {
  const latest = new Map<string, PriceSeen>(); // key|unit|store → ultimo prezzo
  for (const p of [...d.prices].sort((a, b) => a.date.localeCompare(b.date))) latest.set(`${p.key}|${p.unit}|${p.store.toLowerCase()}`, p);
  const byItem = new Map<string, PriceSeen[]>();
  for (const p of latest.values()) {
    const k = `${p.key}|${p.unit}`;
    byItem.set(k, [...(byItem.get(k) ?? []), p]);
  }
  const out: BestPrice[] = [];
  for (const ps of byItem.values()) {
    if (ps.length < 2) continue;
    const sorted = [...ps].sort((a, b) => a.cents - b.cents);
    const best = sorted[0];
    const worst = sorted.at(-1)!;
    if (worst.cents === best.cents) continue;
    out.push({ key: best.key, name: best.name, unit: best.unit, best_store: best.store, best_cents: best.cents, worst_store: worst.store, worst_cents: worst.cents, saving_pct: Math.round((1 - best.cents / worst.cents) * 100) });
  }
  return out.sort((a, b) => b.saving_pct - a.saving_pct);
}

export interface PriceRise { name: string; store: string; from_cents: number; to_cents: number; pct: number; unit: Unit }

/** Rincari: l'ultimo prezzo nello stesso negozio è salito di almeno il 10% rispetto al precedente. */
export function priceRises(d: GroceryData, minPct = 10): PriceRise[] {
  const series = new Map<string, PriceSeen[]>();
  for (const p of [...d.prices].sort((a, b) => a.date.localeCompare(b.date))) {
    const k = `${p.key}|${p.unit}|${p.store.toLowerCase()}`;
    series.set(k, [...(series.get(k) ?? []), p]);
  }
  const out: PriceRise[] = [];
  for (const s of series.values()) {
    if (s.length < 2) continue;
    const [a, b] = s.slice(-2);
    const pct = Math.round((b.cents / a.cents - 1) * 100);
    if (pct >= minPct) out.push({ name: b.name, store: b.store, from_cents: a.cents, to_cents: b.cents, pct, unit: b.unit });
  }
  return out.sort((x, y) => y.pct - x.pct);
}

// ---------- Chiudere una spesa e abbinarla al pagamento ----------

export interface CloseInput {
  store: string;
  date: string;
  total_cents: number;
  /** prezzi letti sullo scontrino, per id dell'articolo spuntato */
  prices?: Record<string, { cents: number; unit?: Unit }>;
  /** se scelto e il pagamento non è ancora tra i movimenti, Quadra crea il movimento su questo conto */
  account_id?: number | null;
}

/**
 * Cerca il pagamento di una spesa: uscita dello stesso importo, dal giorno prima a 5 giorni dopo
 * (le carte addebitano con qualche giorno di ritardo), non già abbinata. Preferisce i movimenti
 * già in "Spesa" o senza categoria, poi il più vicino come data.
 */
export function findPayment(db: Db, date: string, totalCents: number, taken: Set<number>): number | null {
  const ids = groceryCategoryIds(db);
  const rows = db.all<{ id: number; date: string; category_id: number | null }>(
    `SELECT id, date, category_id FROM transactions
      WHERE is_transfer = 0 AND split_of IS NULL AND amount_cents = ? AND date BETWEEN ? AND ?`,
    [-totalCents, addDays(date, -1), addDays(date, 5)],
  );
  const score = (r: { date: string; category_id: number | null }) =>
    (r.category_id == null || ids.includes(r.category_id) ? 0 : 100) + Math.abs(new Date(r.date).getTime() - new Date(date).getTime()) / 86_400_000;
  const best = rows.filter((r) => !taken.has(r.id)).sort((a, b) => score(a) - score(b))[0];
  return best?.id ?? null;
}

function linkPayment(db: Db, txId: number) {
  const ids = groceryCategoryIds(db);
  const t = db.get<{ category_id: number | null }>('SELECT category_id FROM transactions WHERE id = ?', [txId]);
  if (t && t.category_id == null && ids.length) setCategory(db, txId, ids[0]);
}

export interface CloseResult { trip: Trip; linked: boolean; created: boolean }

/** Chiude la spesa: salva i prezzi, conta gli acquisti per gli abituali, toglie dalla lista gli spuntati e abbina il pagamento. */
export function closeTrip(db: Db, input: CloseInput): CloseResult {
  const d = loadGrocery(db);
  const store = input.store.trim() || 'Altro';
  const done = d.list.filter((i) => i.done);
  for (const it of done) {
    const k = itemKey(it.name);
    const b = d.bought[k] ?? { name: it.name, count: 0, last: input.date };
    d.bought[k] = { name: it.name, count: b.count + 1, last: input.date };
    const p = input.prices?.[it.id];
    if (p && p.cents > 0) recordPrice(d, it.name, store, input.date, p.cents, p.unit ?? 'pz');
  }
  d.list = d.list.filter((i) => !i.done);
  const taken = new Set(d.trips.map((t) => t.tx_id).filter((x): x is number => x != null));
  let txId = input.total_cents > 0 ? findPayment(db, input.date, input.total_cents, taken) : null;
  let created = false;
  if (txId == null && input.total_cents > 0 && input.account_id) {
    const cat = groceryCategoryIds(db)[0] ?? null;
    txId = addTransaction(db, { account_id: input.account_id, date: input.date, amount_cents: -input.total_cents, description: store, category_id: cat, notes: 'Spesa dalla lista' });
    created = true;
  } else if (txId != null) linkPayment(db, txId);
  const trip: Trip = { id: newId(), date: input.date, store, total_cents: input.total_cents, tx_id: txId, account_id: input.account_id ?? null };
  d.trips.push(trip);
  save(db, d);
  return { trip, linked: txId != null && !created, created };
}

/** Dopo un import: abbina da sola le spese della lista rimaste in attesa del pagamento (ultimi 30 giorni). */
export function matchPendingTrips(db: Db, today = todayIso()): number {
  const d = loadGrocery(db);
  const taken = new Set(d.trips.map((t) => t.tx_id).filter((x): x is number => x != null));
  let n = 0;
  for (const t of d.trips) {
    if (t.tx_id != null || t.total_cents <= 0 || t.date < addDays(today, -30)) continue;
    const id = findPayment(db, t.date, t.total_cents, taken);
    if (id == null) continue;
    t.tx_id = id;
    taken.add(id);
    linkPayment(db, id);
    n++;
  }
  if (n) save(db, d);
  return n;
}

// ---------- Consigli di risparmio ----------

export interface Tip { level: 'info' | 'arancio' | 'rosso'; text: string; action?: 'budget' }

const eur = (c: number) => `${Math.round(c / 100).toLocaleString('it-IT')} €`;

/** Consigli calcolati dai numeri, mai generici: ognuno nasce da un dato dell'utente. */
export function savingTips(s: GrocerySummary, d: GroceryData): Tip[] {
  const tips: Tip[] = [];
  if (s.budget_cents == null && s.avg3_cents > 0) {
    tips.push({ level: 'info', text: `Nessun tetto per la spesa. Negli ultimi 3 mesi la media è ${eur(s.avg3_cents)} al mese: un tetto di ${eur(suggestedBudget(s))} vale circa ${eur((s.avg3_cents - suggestedBudget(s)) * 12)} l'anno.`, action: 'budget' });
  }
  if (s.budget_cents != null && s.budget_cents > 0 && s.projected_cents > s.budget_cents * 1.05) {
    tips.push({ level: s.spent_cents >= s.budget_cents ? 'rosso' : 'arancio', text: `A questo ritmo il mese finisce a ${eur(s.projected_cents)}, oltre il tetto di ${eur(s.budget_cents)}.` });
  } else if (s.avg3_cents > 0 && s.projected_cents > s.avg3_cents * 1.15 && s.visits_month >= 2) {
    tips.push({ level: 'arancio', text: `Questo mese stai spendendo più del solito: circa ${eur(s.projected_cents)} contro una media di ${eur(s.avg3_cents)}.` });
  }
  if (s.visits_per_month >= 10 && s.avg_ticket_cents > 0 && s.avg_ticket_cents < 3000) {
    tips.push({ level: 'info', text: `Fai in media ${String(s.visits_per_month).replace('.', ',')} spese al mese da ${eur(s.avg_ticket_cents)}: le spese piccole e frequenti portano più acquisti d'impulso. Prova una spesa grande a settimana con la lista.` });
  }
  const big = s.stores.filter((x) => x.visits >= 3);
  if (big.length >= 2) {
    const [top] = [...big].sort((a, b) => b.avg_cents - a.avg_cents);
    const [low] = [...big].sort((a, b) => a.avg_cents - b.avg_cents);
    if (top.store !== low.store && top.avg_cents > low.avg_cents * 1.4) {
      tips.push({ level: 'info', text: `Da ${top.store} lo scontrino medio è ${eur(top.avg_cents)}, da ${low.store} ${eur(low.avg_cents)}. Non è un confronto di prezzi: segna i prezzi nella lista per sapere dove conviene davvero.` });
    }
  }
  if (s.eating_out_cents > 0 && s.avg3_cents > 0 && s.eating_out_cents > s.avg3_cents * 0.5) {
    tips.push({ level: 'info', text: `Ristoranti e consegne valgono ${eur(s.eating_out_cents)} al mese, più di metà della spesa (${eur(s.avg3_cents)}).` });
  }
  const best = bestPrices(d).filter((b) => b.saving_pct >= 10).slice(0, 3);
  for (const b of best) tips.push({ level: 'info', text: `${b.name}: da ${b.best_store} costa il ${b.saving_pct}% in meno che da ${b.worst_store}.` });
  for (const r of priceRises(d).slice(0, 2)) tips.push({ level: 'arancio', text: `${r.name} da ${r.store} è salito del ${r.pct}%.` });
  return tips;
}

/** Negozi da proporre come bottoni alla chiusura: quelli delle spese recenti e dei movimenti, i più usati prima. */
export function knownStores(s: GrocerySummary, d: GroceryData): string[] {
  const count = new Map<string, number>();
  for (const st of s.stores) count.set(st.store, (count.get(st.store) ?? 0) + st.visits);
  for (const t of d.trips.slice(-50)) count.set(t.store, (count.get(t.store) ?? 0) + 1);
  return [...count.entries()].filter(([n]) => n !== 'Altro').sort((a, b) => b[1] - a[1]).map(([n]) => n).slice(0, 8);
}
