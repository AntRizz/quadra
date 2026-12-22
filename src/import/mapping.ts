import { parseAmount } from '../domain/money';
import { parseDate } from '../domain/dates';
import { lightNormalize } from '../domain/rules';

export type Cell = string | number | boolean | Date | null | undefined;
export type Grid = Cell[][];

/** Come leggere le colonne di un file. Si salva sul conto e si riusa ai successivi import. */
export interface ColumnMapping {
  headerRow: number;
  date: number;
  description: number[];
  amount: number | null;
  debit: number | null;
  credit: number | null;
  fee: number | null;
  currency: number | null;
  status: number | null;
  /** Colonna saldo (facoltativa): serve solo a controllare e allineare il saldo del conto. */
  balance?: number | null;
  dateOrder: 'dmy' | 'mdy';
  invertSign: boolean;
  /** Intestazioni del file su cui è stata salvata: se il file nuovo è diverso, la mappatura si rifà. */
  headerSig?: string;
  /** Colonna "tipo operazione" (facoltativa): alcuni tipi sono spostamenti tra soldi propri, non entrate/uscite. */
  kind?: number | null;
  /** Colonna buoni pasto (Satispay): se l'importo dal saldo è vuoto e c'è solo questa, la riga non tocca il conto. */
  mealVouchers?: number | null;
  /** Conto a buoni da cui scalare la colonna buoni pasto: null = non scalarli, assente = lo propone l'app. */
  voucherAccount?: number | null;
}

export function headerSignature(grid: Grid, headerRow: number): string {
  return (grid[headerRow] ?? []).map((c) => lightNormalize(cellText(c))).join('|');
}

const SYN = {
  // in ordine di preferenza
  date: ['data operazione', 'data contabile', 'completed date', 'started date', 'data', 'date', 'booking date', 'data registrazione', 'data valuta'],
  description: ['descrizione', 'descrizione operazione', 'causale', 'description', 'dettagli', 'operazione', 'transaction'],
  party: ['nome', 'name', 'beneficiario', 'controparte', 'esercente', 'merchant', 'ordinante'],
  amount: ['importo', 'amount', 'importo (eur)', 'importo eur', 'netto', 'net', 'lordo', 'gross', 'ammontare'],
  debit: ['addebiti', 'addebito', 'dare', 'uscite', 'uscita', 'debit', 'importo addebito', 'denaro in uscita', 'money out', 'paid out', 'importo uscita'],
  credit: ['accrediti', 'accredito', 'avere', 'entrate', 'entrata', 'credit', 'importo accredito', 'denaro in entrata', 'money in', 'paid in', 'importo entrata'],
  fee: ['fee', 'commissione', 'commissioni', 'tariffa', 'costo', 'spese'],
  currency: ['divisa', 'currency'],
  status: ['state', 'stato', 'status'],
  balance: ['saldo', 'balance', 'saldo contabile', 'saldo disponibile'],
  kind: ['type', 'tipo', 'tipologia', 'tipo operazione'],
};

// Tipi di operazione che spostano soldi tra posti tuoi (Satispay: salvadanaio, ricariche dalla banca).
const TRANSFER_KIND = /savings (deposit|withdrawal)|investment - (deposit|withdrawal)|from bank|to bank|salvadanaio|giroconto/;
/** Pagamento restituito: i buoni che tornano non sono buoni nuovi. */
const REFUND = /\b(refund|refunded|rimborso|rimborsato|storno|reso)\b/;


// Righe da non importare: basta che lo stato contenga una di queste radici
// (es. Revolut "OPERAZIONE ANNULLATA", "REVERTED", "In attesa").
const SKIP_STATUS = ['pending', 'revert', 'declin', 'fail', 'cancel', 'sospes', 'attesa', 'annullat', 'rifiutat', 'negat', 'stornat', 'respint'];
const skipStatus = (st: string) => SKIP_STATUS.some((k) => st.includes(k));

export function cellText(c: Cell): string {
  if (c == null) return '';
  if (c instanceof Date) return c.toISOString().slice(0, 10);
  return String(c).trim();
}

/** Testo di una cella per la descrizione: a capo diventa spazio, i segnaposto fatti di soli trattini spariscono. */
function descText(c: Cell): string {
  const t = cellText(c).replace(/\s*\n\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
  return /^[-–—\s]*$/.test(t) ? '' : t;
}

function findColumn(headers: string[], synonyms: string[], taken: Set<number>): number | null {
  for (const syn of synonyms) {
    const i = headers.findIndex((h, idx) => !taken.has(idx) && h === syn);
    if (i >= 0) return i;
  }
  for (const syn of synonyms) {
    const i = headers.findIndex((h, idx) => !taken.has(idx) && h.startsWith(syn + ' '));
    if (i >= 0) return i;
  }
  return null;
}

function headerScore(row: Cell[]): number {
  const hs = row.map((c) => lightNormalize(cellText(c)));
  const all = [...SYN.date, ...SYN.description, ...SYN.amount, ...SYN.debit, ...SYN.credit, ...SYN.party];
  return hs.filter((h) => h && all.some((s) => h === s || h.startsWith(s + ' '))).length;
}

/** Prova a riconoscere da solo la riga di intestazione e le colonne. Restituisce null se non ci riesce. */
export function detectMapping(grid: Grid): ColumnMapping | null {
  let headerRow = -1;
  let best = 0;
  for (let r = 0; r < Math.min(grid.length, 40); r++) {
    const s = headerScore(grid[r]);
    if (s > best) {
      best = s;
      headerRow = r;
    }
  }
  if (headerRow < 0 || best < 2) return null;
  const headers = grid[headerRow].map((c) => lightNormalize(cellText(c)));
  const taken = new Set<number>();
  const take = (syn: string[]) => {
    const i = findColumn(headers, syn, taken);
    if (i != null) taken.add(i);
    return i;
  };
  // Satispay: "Amount" è il totale pagato, "Balance" la parte presa dal saldo (il resto sono buoni pasto)
  // e "Balance after transaction" il saldo dopo il movimento.
  const meal = headers.findIndex((h) => h === 'meal vouchers' || h === 'buoni pasto');
  const after = headers.findIndex((h) => h === 'balance after transaction' || h === 'saldo dopo il movimento');
  const fromBalance = meal >= 0 && after >= 0 ? headers.indexOf('balance') : -1;
  if (fromBalance >= 0) {
    taken.add(meal);
    taken.add(after);
    taken.add(fromBalance);
    const total = headers.indexOf('amount');
    if (total >= 0) taken.add(total);
  }
  const date = take(SYN.date);
  const debit = take(SYN.debit);
  const credit = take(SYN.credit);
  const amount = fromBalance >= 0 ? fromBalance : take(SYN.amount);
  const fee = amount != null && headers[amount].startsWith('net') ? null : take(SYN.fee);
  const desc = take(SYN.description);
  const party = take(SYN.party);
  const currency = take(SYN.currency);
  const status = take(SYN.status);
  const balance = fromBalance >= 0 ? after : take(SYN.balance);
  const kind = take(SYN.kind);
  if (date == null) return null;
  if (amount == null && debit == null && credit == null) return null;
  const description = [party, desc].filter((x): x is number => x != null);
  return {
    headerRow,
    date,
    description,
    amount: amount ?? null,
    debit: amount == null ? debit : null,
    credit: amount == null ? credit : null,
    fee,
    currency,
    status,
    balance,
    kind,
    mealVouchers: fromBalance >= 0 ? meal : null,
    dateOrder: 'dmy',
    invertSign: false,
  };
}

export interface ParsedRow {
  date: string;
  amount_cents: number;
  description: string;
  currency: string | null;
  import_hash: string;
  sourceRow: number;
  balance_cents?: number | null;
  /** Spostamento tra soldi propri secondo il file (es. salvadanaio Satispay): né entrata né uscita. */
  transfer?: boolean;
}

/** Parte di una riga pagata (o ricevuta) in buoni pasto: va sul conto a buoni, non su quello del file. */
export interface ParsedVoucherRow {
  date: string;
  /** Valore dei buoni in centesimi: negativo = spesi, positivo = arrivati o restituiti. */
  cents: number;
  description: string;
  /** Buoni tornati indietro da un pagamento rimborsato. */
  refund: boolean;
  import_hash: string;
  sourceRow: number;
}

export interface ParseResult {
  rows: ParsedRow[];
  /** Buoni pasto letti dal file (Satispay). Le righe pagate solo con buoni restano anche in `skipped`. */
  vouchers: ParsedVoucherRow[];
  skipped: { row: number; reason: string }[];
}

/** Applica la mappatura e produce movimenti puliti, con un'impronta per riconoscere i doppioni. */
export function applyMapping(grid: Grid, m: ColumnMapping): ParseResult {
  const rows: ParsedRow[] = [];
  const vouchers: ParsedVoucherRow[] = [];
  const skipped: { row: number; reason: string }[] = [];
  const seen = new Map<string, number>();
  for (let r = m.headerRow + 1; r < grid.length; r++) {
    const row = grid[r];
    if (!row || row.every((c) => cellText(c) === '')) continue;
    if (m.status != null) {
      const st = lightNormalize(cellText(row[m.status]));
      if (skipStatus(st)) {
        skipped.push({ row: r + 1, reason: `stato "${cellText(row[m.status])}"` });
        continue;
      }
    }
    const date = parseDate(row[m.date] ?? null, m.dateOrder);
    if (!date) {
      skipped.push({ row: r + 1, reason: 'data non riconosciuta' });
      continue;
    }
    let amount: number | null = null;
    if (m.amount != null) {
      amount = parseAmount(row[m.amount]);
    } else {
      const d = m.debit != null ? parseAmount(row[m.debit]) : null;
      const c = m.credit != null ? parseAmount(row[m.credit]) : null;
      if (d != null || c != null) amount = (c != null ? Math.abs(c) : 0) - (d != null ? Math.abs(d) : 0);
    }
    const description = m.description
      .map((i) => descText(row[i]))
      .filter(Boolean)
      .join(' · ');
    const meal = m.mealVouchers != null ? parseAmount(row[m.mealVouchers]) : null;
    if (meal) {
      const cents = m.invertSign ? -meal : meal;
      const vBase = `buoni|${date}|${cents}|${lightNormalize(description)}`;
      const vn = (seen.get(vBase) ?? 0) + 1;
      seen.set(vBase, vn);
      const kindText = m.kind != null ? cellText(row[m.kind]) : '';
      const refund = cents > 0 && REFUND.test(lightNormalize(`${kindText} ${description}`));
      vouchers.push({ date, cents, description, refund, import_hash: `${vBase}|${vn}`, sourceRow: r + 1 });
    }
    if (!amount && meal) {
      skipped.push({ row: r + 1, reason: 'pagato solo con buoni pasto: il saldo non cambia' });
      continue;
    }
    if (amount == null) {
      skipped.push({ row: r + 1, reason: 'importo non riconosciuto' });
      continue;
    }
    if (m.fee != null) {
      const fee = parseAmount(row[m.fee]);
      if (fee) amount -= Math.abs(fee);
    }
    if (m.invertSign) amount = -amount;
    const currency = m.currency != null ? cellText(row[m.currency]).toUpperCase() || null : null;
    const base = `${date}|${amount}|${lightNormalize(description)}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    const balance_cents = m.balance != null ? parseAmount(row[m.balance]) : null;
    const transfer = m.kind != null && TRANSFER_KIND.test(lightNormalize(cellText(row[m.kind])));
    rows.push({ date, amount_cents: amount, description, currency, import_hash: `${base}|${n}`, sourceRow: r + 1, balance_cents, ...(transfer ? { transfer } : {}) });
  }
  return { rows, vouchers, skipped };
}

/** Movimenti con importo zero: di solito vuol dire che la colonna importo è quella sbagliata. */
export function zeroAmountCheck(grid: Grid, m: ColumnMapping, rows: ParsedRow[]): { zeros: number; sample: string | null } {
  const zeros = rows.filter((r) => r.amount_cents === 0);
  const col = m.amount ?? m.debit ?? m.credit;
  const first = zeros[0];
  const sample = first && col != null ? cellText(grid[first.sourceRow - 1]?.[col]) : null;
  return { zeros: zeros.length, sample };
}

const NOT_AMOUNT = SYN.balance;

/**
 * Se la colonna importo scelta dà quasi solo zeri (es. "Costo" o "Commissione"), cerca da sola
 * un'altra colonna con importi veri e la usa; la colonna a zero diventa la commissione.
 * Vale per qualsiasi banca: decide guardando i numeri, non il nome della banca.
 */
export function fixZeroAmountColumn(grid: Grid, m: ColumnMapping): ColumnMapping {
  if (m.amount == null) return m;
  const body = grid.slice(m.headerRow + 1).filter((r) => r && r.some((c) => cellText(c) !== ''));
  if (!body.length) return m;
  const nonZero = (col: number) => body.filter((r) => { const v = parseAmount(r[col]); return v != null && v !== 0; }).length;
  if (nonZero(m.amount) / body.length > 0.2) return m;
  const headers = (grid[m.headerRow] ?? []).map((c) => lightNormalize(cellText(c)));
  const used = new Set([m.date, ...m.description, m.currency, m.status].filter((x): x is number => x != null));
  let best: { col: number; score: number } | null = null;
  headers.forEach((h, col) => {
    if (col === m.amount || used.has(col) || NOT_AMOUNT.some((n) => h === n || h.startsWith(n + ' '))) return;
    if (body.some((r) => parseDate(r[col] ?? null, m.dateOrder) && parseAmount(r[col]) == null)) return; // è una data
    const named = SYN.amount.some((s) => h === s || h.startsWith(s + ' ')) ? 1 : 0;
    const score = nonZero(col) / body.length + named;
    if (score > 0.5 && (!best || score > best.score)) best = { col, score };
  });
  if (!best) return m;
  const pick: { col: number } = best;
  return { ...m, amount: pick.col, fee: m.fee ?? m.amount };
}

/**
 * Saldo finale secondo il file. Non ci si fida dell'ordine delle righe né della data (Revolut ordina
 * per data di completamento): l'ultimo movimento è quello il cui saldo non è il "saldo prima"
 * (saldo − importo) di nessun altro movimento. La data è la più recente del file.
 */
export function fileEndBalance(rows: ParsedRow[]): { date: string; balance_cents: number } | null {
  const withBal = rows.filter((r) => r.balance_cents != null);
  if (!withBal.length) return null;
  const maxDate = rows.reduce((d, r) => (r.date > d ? r.date : d), rows[0].date);
  const before = new Set(withBal.map((r) => r.balance_cents! - r.amount_cents));
  const ends = withBal.filter((r) => !before.has(r.balance_cents!));
  const pick = (list: ParsedRow[]) => list.reduce((a, r) => (r.date >= a.date ? r : a));
  const last = ends.length ? pick(ends) : pick(withBal);
  return { date: maxDate, balance_cents: last.balance_cents! };
}

/**
 * Liste che scrivono solo importi positivi ma sono tutte uscite (es. Poste "Lista operazioni" dei
 * bonifici e postagiro disposti: "Bonifico a favore di …"). Se nessun importo è negativo e quasi
 * tutte le descrizioni parlano di pagamenti fatti, i segni si invertono da soli.
 */
export function fixUnsignedOutflows(grid: Grid, m: ColumnMapping): ColumnMapping {
  if (m.amount == null || m.invertSign) return m;
  const body = grid.slice(m.headerRow + 1).filter((r) => r && r.some((c) => cellText(c) !== ''));
  const amounts = body.map((r) => parseAmount(r[m.amount!])).filter((v): v is number => v != null && v !== 0);
  if (amounts.length < 3 || amounts.some((v) => v < 0)) return m;
  const OUT = /\b(a favore di|pagamento|addebito|prelievo|acquisto|disposto)\b/;
  const out = body.filter((r) => OUT.test(lightNormalize(m.description.map((i) => cellText(r[i])).join(' ')))).length;
  return out / body.length >= 0.8 ? { ...m, invertSign: true } : m;
}

/** Ritocchi automatici dopo il riconoscimento delle colonne. */
export function refineMapping(grid: Grid, m: ColumnMapping): ColumnMapping {
  return fixUnsignedOutflows(grid, fixZeroAmountColumn(grid, m));
}

/**
 * Saldo scritto nelle righe sopra l'intestazione (es. BancoPosta: "Saldo al: 27/11/2026",
 * "Saldo contabile: +1.200,12 Euro"). Vale il contabile, che comprende tutti i movimenti registrati.
 */
export function headerBalance(grid: Grid, headerRow: number, rows: ParsedRow[]): { date: string; balance_cents: number } | null {
  const lines = grid.slice(0, Math.max(0, headerRow)).map((r) => r.map(cellText).filter(Boolean).join(' '));
  const amountAfter = (re: RegExp) => {
    for (const l of lines) {
      const mm = l.match(re);
      if (mm) {
        const v = parseAmount(mm[1]);
        if (v != null) return v;
      }
    }
    return null;
  };
  const NUM = '\\s*[:=]?\\s*([+-]?\\s*[\\d.,]+)';
  const bal = amountAfter(new RegExp('saldo contabile' + NUM, 'i')) ?? amountAfter(new RegExp('saldo(?: finale| disponibile)?' + NUM, 'i'));
  if (bal == null) return null;
  let date: string | null = null;
  for (const l of lines) {
    const mm = l.match(/saldo al\s*:?\s*(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})/i);
    if (mm) date = parseDate(mm[1], 'dmy');
  }
  if (!date) date = rows.reduce<string | null>((d, r) => (!d || r.date > d ? r.date : d), null);
  return date ? { date, balance_cents: bal } : null;
}

/** Saldo finale del file: dalla colonna saldo se c'è, altrimenti dalle righe sopra l'intestazione. */
export function fileBalance(grid: Grid, m: ColumnMapping, rows: ParsedRow[]): { date: string; balance_cents: number } | null {
  return fileEndBalance(rows) ?? headerBalance(grid, m.headerRow, rows);
}

export function headerLabels(grid: Grid, headerRow: number): string[] {
  return (grid[headerRow] ?? []).map((c, i) => cellText(c) || `Colonna ${i + 1}`);
}
