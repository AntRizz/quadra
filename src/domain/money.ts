// Gli importi sono sempre interi in centesimi, per evitare errori di arrotondamento.

// useGrouping 'always': in italiano il browser non separa le migliaia sotto i 10.000 ("5780,00 €");
// in contabilità si scrive sempre "5.780,00 €".
/** Separatore delle migliaia sempre presente (l'opzione 'always' manca ancora nei tipi di TypeScript). */
export const GROUP = { useGrouping: 'always' } as unknown as Intl.NumberFormatOptions;
const fmt = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', ...GROUP });

/** Importo in euro (non in centesimi) scritto all'italiana: "5.780,00 €". */
export function euro(value: number, extra: Intl.NumberFormatOptions = {}): string {
  return value.toLocaleString('it-IT', { style: 'currency', currency: 'EUR', ...GROUP, ...extra });
}

export function formatCents(cents: number, currency = 'EUR'): string {
  cents = cents || 0; // evita "-0,00 €"
  if (currency === 'EUR') return fmt.format(cents / 100);
  return new Intl.NumberFormat('it-IT', { style: 'currency', currency, ...GROUP }).format(cents / 100);
}

/**
 * Converte un importo scritto in un file bancario in centesimi.
 * Gestisce "1.234,56", "1,234.56", "-12,30", "12,30-", "(12,30)", "€ 1.234,56", "+5", numeri già numerici.
 * Restituisce null se il testo non è un importo.
 */
export function parseAmount(input: unknown): number | null {
  if (typeof input === 'number') return Number.isFinite(input) ? Math.round(input * 100) : null;
  if (typeof input !== 'string') return null;
  let s = input.trim().replace(/[\u00a0\u202f]/g, ' ').replace(/[\u2212\u2012\u2013\u2014\ufe63\uff0d]/g, '-');
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/[€$£]|EUR|USD|GBP|CHF/gi, '').replace(/\s/g, '');
  if (s.endsWith('-')) {
    negative = !negative;
    s = s.slice(0, -1);
  }
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }
  if (!/^[\d.,']+$/.test(s) || !/\d/.test(s)) return null;
  s = s.replace(/'/g, '');

  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  let decimalSep: ',' | '.' | null = null;
  if (lastComma >= 0 && lastDot >= 0) {
    decimalSep = lastComma > lastDot ? ',' : '.';
  } else if (lastComma >= 0) {
    // "1,234" è ambiguo: con esattamente 3 cifre dopo e più di un separatore lo trattiamo come migliaia
    const parts = s.split(',');
    decimalSep = parts.length > 2 ? null : ',';
  } else if (lastDot >= 0) {
    const parts = s.split('.');
    // "1.234" in un file italiano è quasi sempre milleduecentotrentaquattro: con 3 cifre dopo un solo punto
    // sono migliaia, ma solo se prima ci sono da 1 a 3 cifre senza zero iniziale ("0.500" e "1234.567" sono decimali)
    decimalSep = parts.length > 2 || (parts[1].length === 3 && /^[1-9]\d{0,2}$/.test(parts[0])) ? null : '.';
  }
  let normalized: string;
  if (decimalSep === ',') normalized = s.replace(/\./g, '').replace(',', '.');
  else if (decimalSep === '.') normalized = s.replace(/,/g, '');
  else normalized = s.replace(/[.,]/g, '');
  const n = Number(normalized);
  if (!Number.isFinite(n)) return null;
  const cents = Math.round(n * 100);
  return negative ? -cents : cents;
}
