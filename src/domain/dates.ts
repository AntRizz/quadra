// Le date sono salvate come testo ISO "AAAA-MM-GG".

const pad = (n: number) => String(n).padStart(2, '0');

export function toIso(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > 2200) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/**
 * Interpreta una data da file bancario. Ordine giorno/mese di default (Italia).
 * Accetta: 31/12/2026, 31-12-26, 31.12.2026, 2026-12-31, "2026-12-31 14:05:00", oggetti Date, numeri seriali Excel.
 */
export function parseDate(input: unknown, order: 'dmy' | 'mdy' = 'dmy'): string | null {
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return null;
    return toIso(input.getUTCFullYear(), input.getUTCMonth() + 1, input.getUTCDate());
  }
  if (typeof input === 'number') {
    // seriale Excel: giorni dal 30/12/1899
    if (input < 20000 || input > 80000) return null;
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(input) * 86400000);
    return toIso(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }
  if (typeof input !== 'string') return null;
  const s = input.trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/.exec(s);
  if (m) return toIso(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?:[ T,].*)?$/.exec(s);
  if (m) {
    let y = +m[3];
    if (m[3].length === 2) y += y >= 70 ? 1900 : 2000;
    const [d, mo] = order === 'dmy' ? [+m[1], +m[2]] : [+m[2], +m[1]];
    return toIso(y, mo, d);
  }
  return null;
}

/** true se è una data vera "AAAA-MM-GG" (non vuota, non 31/02). */
export function isIsoDate(s: unknown): s is string {
  if (typeof s !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return !!m && toIso(+m[1], +m[2], +m[3]) === s;
}

export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function monthKey(iso: string): string {
  return iso.slice(0, 7);
}

export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d) + days * 86400000);
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

export function daysBetween(a: string, b: string): number {
  const t = (s: string) => {
    const [y, m, d] = s.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((t(b) - t(a)) / 86400000);
}

const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

export function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${Number(d)} ${MESI[Number(m) - 1]} ${y}`;
}

export function formatMonth(key: string): string {
  const [y, m] = key.split('-');
  return `${MESI[Number(m) - 1]} ${y.slice(2)}`;
}

/** Aggiunge mesi mantenendo il giorno (o l'ultimo giorno del mese se non esiste: 31/01 + 1 = 28/02). */
export function addMonths(iso: string, months: number, day?: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${pad(nm)}-${pad(Math.min(day ?? d, last))}`;
}
