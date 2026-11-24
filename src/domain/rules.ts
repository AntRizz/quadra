import type { CategorySource, Rule } from './types';

/** Normalizza una descrizione bancaria: minuscole, senza accenti, numeri, date e codici. */
export function normalizeDescription(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/g, ' ')
    .replace(/\b[a-z]*\d[a-z\d]*\b/g, ' ') // parole con cifre: carte, riferimenti, orari
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Normalizzazione leggera per le regole: minuscole, senza accenti, spazi compattati. */
export function lightNormalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Chiave "esercente": le prime parole significative della descrizione. */
export function merchantKey(description: string): string {
  const stop = new Set([
    'pagamento', 'pagam', 'pos', 'carta', 'del', 'presso', 'acquisto', 'operazione', 'op', 'di', 'con', 'n', 'nr', 'ore',
    'addebito', 'sdd', 'bonifico', 'a', 'favore', 'da', 'il', 'la', 'per', 'eur', 'it', 'contactless', 'card', 'payment', 'to', 'from',
  ]);
  const words = normalizeDescription(description)
    .split(' ')
    .filter((w) => w.length > 1 && !stop.has(w));
  return words.slice(0, 3).join(' ');
}

export interface RuleInput {
  description: string;
  amount_cents: number;
  account_id: number;
}

export function ruleMatches(rule: Rule, tx: RuleInput): boolean {
  if (!rule.enabled) return false;
  if (rule.account_id != null && rule.account_id !== tx.account_id) return false;
  if (rule.direction === 'entrate' && tx.amount_cents <= 0) return false;
  if (rule.direction === 'uscite' && tx.amount_cents >= 0) return false;
  const abs = Math.abs(tx.amount_cents);
  if (rule.amount_min_cents != null && abs < rule.amount_min_cents) return false;
  if (rule.amount_max_cents != null && abs > rule.amount_max_cents) return false;
  const text = lightNormalize(tx.description);
  const pattern = lightNormalize(rule.pattern);
  if (!pattern) return false;
  switch (rule.match_type) {
    case 'contiene':
      return text.includes(pattern);
    case 'inizia':
      return text.startsWith(pattern);
    case 'uguale':
      return text === pattern;
  }
}

/** Le regole si applicano in ordine di priorità (numero più basso prima); vince la prima che corrisponde. */
export function firstMatchingRule(rules: Rule[], tx: RuleInput): Rule | undefined {
  return [...rules].sort((a, b) => a.priority - b.priority || a.id - b.id).find((r) => ruleMatches(r, tx));
}

export interface HistoryEntry {
  merchant: string;
  category_id: number;
  sign: number;
  n: number;
  /** Importo esatto (centesimi) dei casi contati; assente = qualsiasi importo. */
  amount_cents?: number;
}

/**
 * Suggerimento "appreso": se movimenti con lo stesso esercente e lo stesso segno sono già stati
 * categorizzati, propone la categoria più frequente, purché copra almeno il 60% dei casi.
 */
export function suggestFromHistory(history: HistoryEntry[], tx: RuleInput): number | null {
  const key = merchantKey(tx.description);
  if (!key) return null;
  const sign = Math.sign(tx.amount_cents);
  const candidates = history.filter((h) => h.merchant === key && h.sign === sign);
  // 1) stesso esercente e stesso importo: basta la maggioranza semplice (es. abbonamenti, rate)
  const exact = pickPrevalent(candidates.filter((h) => h.amount_cents === tx.amount_cents), 0.5);
  if (exact != null) return exact;
  // 2) stesso esercente, importi qualsiasi: serve una categoria prevalente (≥ 60%)
  return pickPrevalent(candidates, 0.6);
}

function pickPrevalent(entries: HistoryEntry[], share: number): number | null {
  const byCat = new Map<number, number>();
  for (const h of entries) byCat.set(h.category_id, (byCat.get(h.category_id) ?? 0) + h.n);
  let total = 0;
  let best: [number, number] | null = null;
  for (const [cat, n] of byCat) {
    total += n;
    if (!best || n > best[1]) best = [cat, n];
  }
  return best && best[1] / total >= share ? best[0] : null;
}

/** Trova una categoria dal dizionario di partenza, già filtrata per segno. */
export type DictionaryResolver = (description: string, amount_cents: number) => number | null;

export interface Categorization {
  category_id: number | null;
  source: CategorySource | null;
  mark_transfer: boolean;
}

export function categorize(rules: Rule[], history: HistoryEntry[], tx: RuleInput, dict?: DictionaryResolver): Categorization {
  const rule = firstMatchingRule(rules, tx);
  if (rule) return { category_id: rule.category_id, source: 'regola', mark_transfer: !!rule.mark_transfer };
  const suggested = suggestFromHistory(history, tx);
  if (suggested != null) return { category_id: suggested, source: 'storico', mark_transfer: false };
  const fromDict = dict?.(tx.description, tx.amount_cents) ?? null;
  if (fromDict != null) return { category_id: fromDict, source: 'dizionario', mark_transfer: false };
  return { category_id: null, source: null, mark_transfer: false };
}
