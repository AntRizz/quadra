// Fatture emesse e ricevute: import dai file dello SdI, collegamento ai pagamenti, scadenze.
import type { Db } from '../db/database';
import { addDays, daysBetween, todayIso } from './dates';
import { businessProfile } from './business';
import { REVERSE_TYPES, type ParsedInvoice } from './fatturapa';

export type InvDirection = 'emessa' | 'ricevuta';

export interface Invoice {
  id: number;
  direction: InvDirection;
  doc_type: string;
  number: string;
  date: string;
  counterpart: string;
  counterpart_vat: string | null;
  description: string | null;
  taxable_cents: number;
  vat_cents: number;
  total_cents: number;
  withholding_cents: number;
  due_date: string | null;
  comp_rate: number | null;
  vat_deductible: number;
  paid_tx_id: number | null;
  paid_date: string | null;
  job_id: number | null;
  source: string;
  notes: string | null;
}

export interface InvoiceVat {
  invoice_id: number;
  rate: number;
  nature: string | null;
  taxable_cents: number;
  vat_cents: number;
  esigibilita: string | null;
}

/** Documenti senza movimento di denaro (integrazioni reverse charge, autoconsumo…). */
export const NO_CASH_TYPES = new Set(['TD16', 'TD17', 'TD18', 'TD19', 'TD21', 'TD27']);

const normVat = (v: string | null | undefined) => (v ?? '').replace(/^IT/i, '').replace(/\s/g, '').toUpperCase();

/** Emessa se la partita IVA del cedente è la tua, ricevuta se è quella del cliente; altrimenti non si sa. */
export function directionOf(inv: ParsedInvoice, myVat: string | null | undefined): InvDirection | null {
  const mine = normVat(myVat);
  if (!mine) return null;
  if (normVat(inv.seller.vat) === mine || normVat(inv.seller.cf) === mine) return 'emessa';
  if (normVat(inv.buyer.vat) === mine || normVat(inv.buyer.cf) === mine) return 'ricevuta';
  return null;
}

/** Partita IVA che compare in tutte le fatture (su un lato o sull'altro): è quasi certamente la tua. */
export function guessMyVat(list: ParsedInvoice[]): string | null {
  if (list.length < 2) return null;
  const count = new Map<string, number>();
  for (const i of list) {
    for (const v of new Set([normVat(i.seller.vat), normVat(i.buyer.vat)].filter(Boolean))) count.set(v, (count.get(v) ?? 0) + 1);
  }
  const best = [...count.entries()].sort((a, b) => b[1] - a[1])[0];
  return best && best[1] === list.length ? best[0] : null;
}

export interface ImportOutcome {
  added: number;
  duplicates: number;
  unknown: ParsedInvoice[];
  matched: number;
}

export function importInvoices(db: Db, list: ParsedInvoice[], forced?: InvDirection): ImportOutcome {
  const p = businessProfile(db);
  const out: ImportOutcome = { added: 0, duplicates: 0, unknown: [], matched: 0 };
  db.transaction(() => {
    for (const inv of list) {
      const dir = forced ?? directionOf(inv, p?.vat_number);
      if (!dir) {
        out.unknown.push(inv);
        continue;
      }
      const other = dir === 'emessa' ? inv.buyer : inv.seller;
      const dedupe = `${dir}|${normVat(other.vat) || other.name.toUpperCase()}|${inv.number}|${inv.date}`;
      if (db.get('SELECT 1 FROM invoices WHERE dedupe = ?', [dedupe])) {
        out.duplicates++;
        continue;
      }
      const sign = inv.doc_type === 'TD04' ? -1 : 1;
      const due = inv.due_dates.map((d) => d.date).sort()[0] ?? null;
      const noCash = NO_CASH_TYPES.has(inv.doc_type);
      const comp = dir === 'emessa' && p?.regime === 'agri_art34' ? (p.comp_rate ?? null) : null;
      const id = db.run(
        `INSERT INTO invoices (direction, doc_type, number, date, counterpart, counterpart_vat, description, taxable_cents, vat_cents, total_cents,
           withholding_cents, due_date, comp_rate, paid_date, source, dedupe)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [dir, inv.doc_type, inv.number, inv.date, other.name, normVat(other.vat) || null, inv.description || null, sign * inv.taxable_cents, sign * inv.vat_cents,
          sign * Math.abs(inv.total_cents), inv.withholding_cents, due, comp, noCash ? inv.date : null, 'xml', dedupe],
        false,
      );
      for (const l of inv.lines) {
        db.run('INSERT INTO invoice_vat (invoice_id, rate, nature, taxable_cents, vat_cents, esigibilita) VALUES (?,?,?,?,?,?)',
          [id, l.rate, l.nature, sign * l.taxable_cents, sign * l.vat_cents, l.esigibilita], false);
      }
      out.added++;
    }
  });
  if (out.added) out.matched = matchPayments(db);
  return out;
}

export function listInvoices(db: Db, f: { direction?: InvDirection; year?: number; open?: boolean } = {}): Invoice[] {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (f.direction) { where.push('direction = ?'); params.push(f.direction); }
  if (f.year) { where.push("substr(date,1,4) = ?"); params.push(String(f.year)); }
  if (f.open) where.push('paid_date IS NULL');
  return db.all<Invoice>(`SELECT * FROM invoices ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY date DESC, id DESC`, params);
}

export function invoiceVat(db: Db, id: number): InvoiceVat[] {
  return db.all<InvoiceVat>('SELECT * FROM invoice_vat WHERE invoice_id = ? ORDER BY rate DESC', [id]);
}

export function deleteInvoice(db: Db, id: number) {
  db.run('DELETE FROM invoices WHERE id = ?', [id]);
}

export function updateInvoice(db: Db, id: number, patch: Partial<Pick<Invoice, 'due_date' | 'comp_rate' | 'vat_deductible' | 'job_id' | 'notes'>>) {
  const keys = Object.keys(patch) as (keyof typeof patch)[];
  if (!keys.length) return;
  db.run(`UPDATE invoices SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...keys.map((k) => (patch[k] ?? null) as number | string | null), id]);
}

/** Importo che arriva o esce davvero dal conto: totale meno ritenuta d'acconto. */
export const cashAmount = (i: Pick<Invoice, 'total_cents' | 'withholding_cents'>) => i.total_cents - (i.total_cents >= 0 ? i.withholding_cents : -i.withholding_cents);

export function setPaid(db: Db, id: number, paid: { tx_id: number | null; date: string } | null) {
  db.run('UPDATE invoices SET paid_tx_id = ?, paid_date = ? WHERE id = ?', [paid?.tx_id ?? null, paid?.date ?? null, id]);
}

interface Candidate {
  id: number;
  date: string;
  amount_cents: number;
  description: string;
  account: string;
}

/** Movimenti che potrebbero essere il pagamento della fattura (stesso importo, date plausibili, non già usati). */
export function paymentCandidates(db: Db, inv: Invoice, tolerance = 0): Candidate[] {
  const amount = (inv.direction === 'emessa' ? 1 : -1) * cashAmount(inv);
  const from = addDays(inv.date, -15);
  const to = addDays(inv.due_date && inv.due_date > inv.date ? inv.due_date : inv.date, 120);
  return db.all<Candidate>(
    `SELECT t.id, t.date, t.amount_cents, t.description, a.name AS account FROM transactions t JOIN accounts a ON a.id = t.account_id
     WHERE t.is_transfer = 0 AND t.date BETWEEN ? AND ? AND ABS(t.amount_cents - ?) <= ?
       AND t.id NOT IN (SELECT paid_tx_id FROM invoices WHERE paid_tx_id IS NOT NULL)
     ORDER BY CASE WHEN a.scope = 'impresa' THEN 0 ELSE 1 END, ABS(julianday(t.date) - julianday(?))`,
    [from, to, amount, tolerance, inv.due_date ?? inv.date],
  );
}

/** Collega in automatico le fatture aperte ai movimenti con lo stesso importo. Restituisce quante ne ha collegate. */
export function matchPayments(db: Db): number {
  let n = 0;
  for (const inv of listInvoices(db, { open: true })) {
    if (cashAmount(inv) === 0) continue;
    const c = paymentCandidates(db, inv)[0];
    if (!c) continue;
    db.run('UPDATE invoices SET paid_tx_id = ?, paid_date = ? WHERE id = ?', [c.id, c.date, inv.id], false);
    n++;
  }
  // fattura e nota di credito dello stesso cliente pagate con un solo bonifico (al netto)
  const groups = new Map<string, Invoice[]>();
  for (const i of listInvoices(db, { open: true })) {
    const k = `${i.direction}|${i.counterpart_vat ?? i.counterpart}`;
    groups.set(k, [...(groups.get(k) ?? []), i]);
  }
  for (const g of groups.values()) {
    if (g.length < 2 || g.length > 12) continue;
    const net = g.reduce((s, i) => s + cashAmount(i), 0);
    if (net <= 0) continue;
    const dates = g.map((i) => i.date).sort();
    const pseudo = { ...g[0], total_cents: net, withholding_cents: 0, date: dates[0], due_date: g.map((i) => i.due_date ?? i.date).sort().at(-1)! };
    const c = paymentCandidates(db, pseudo)[0];
    if (!c) continue;
    for (const i of g) db.run('UPDATE invoices SET paid_tx_id = ?, paid_date = ? WHERE id = ?', [i.id === g[0].id ? c.id : null, c.date, i.id], false);
    n += g.length;
  }
  return n;
}

export interface OpenItem {
  invoice: Invoice;
  amount_cents: number; // con segno: + da incassare, − da pagare
  due: string;
  days: number; // giorni alla scadenza (negativi = scaduta)
}

export function openItems(db: Db, today = todayIso()): OpenItem[] {
  return listInvoices(db, { open: true })
    .filter((i) => cashAmount(i) !== 0)
    .map((i) => {
      const due = i.due_date ?? i.date;
      return { invoice: i, amount_cents: (i.direction === 'emessa' ? 1 : -1) * cashAmount(i), due, days: daysBetween(today, due) };
    })
    .sort((a, b) => a.due.localeCompare(b.due));
}

export function openTotals(items: OpenItem[]) {
  let receivable = 0, payable = 0, overdueReceivable = 0, overduePayable = 0;
  for (const it of items) {
    // le note di credito riducono il totale dello stesso lato (emesse: meno da incassare)
    if (it.invoice.direction === 'emessa') { receivable += it.amount_cents; if (it.days < 0) overdueReceivable += it.amount_cents; }
    else { payable -= it.amount_cents; if (it.days < 0) overduePayable -= it.amount_cents; }
  }
  return { receivable, payable, overdueReceivable, overduePayable };
}

export const isReverse = (i: Pick<Invoice, 'doc_type'>) => REVERSE_TYPES.has(i.doc_type);
