// Corrispettivi giornalieri e IMU.
// Fonti IMU: L. 160/2019 art. 1 commi 738-783 (basi imponibili, coefficienti, aliquote, esenzione terreni CD/IAP c. 758,
// fabbricati rurali strumentali c. 750), scadenze 16 giugno e 16 dicembre.
import type { Db } from '../db/database';
import type { Scope } from './types';
import { addDays } from './dates';

// ---------- Corrispettivi ----------

export interface Receipt {
  id: number;
  date: string;
  gross_cents: number; // incasso del giorno IVA compresa
  vat_rate: number; // aliquota IVA %
  notes: string | null;
}

export const RECEIPT_RATES = [4, 5, 10, 22];

/** Scorporo dell'IVA da un incasso lordo. */
export function scorporo(gross: number, rate: number): { taxable: number; vat: number } {
  const taxable = Math.round(gross / (1 + rate / 100));
  return { taxable, vat: gross - taxable };
}

export function listReceipts(db: Db, from: string, to: string): Receipt[] {
  return db.all<Receipt>('SELECT * FROM receipts WHERE date BETWEEN ? AND ? ORDER BY date DESC, id DESC', [from, to]);
}

export function saveReceipt(db: Db, r: Omit<Receipt, 'id'> & { id?: number }) {
  if (r.id) db.run('UPDATE receipts SET date = ?, gross_cents = ?, vat_rate = ?, notes = ? WHERE id = ?', [r.date, r.gross_cents, r.vat_rate, r.notes, r.id]);
  else return db.run('INSERT INTO receipts (date, gross_cents, vat_rate, notes) VALUES (?, ?, ?, ?)', [r.date, r.gross_cents, r.vat_rate, r.notes]);
  return r.id;
}

export function deleteReceipt(db: Db, id: number) {
  db.run('DELETE FROM receipts WHERE id = ?', [id]);
}

/** Imponibile e IVA dei corrispettivi del periodo, aliquota per aliquota. */
export function receiptsVat(db: Db, from: string, to: string): { rate: number; gross: number; taxable: number; vat: number; days: number }[] {
  const rows = db.all<{ rate: number; gross: number; days: number }>(
    'SELECT vat_rate AS rate, SUM(gross_cents) AS gross, COUNT(DISTINCT date) AS days FROM receipts WHERE date BETWEEN ? AND ? GROUP BY vat_rate ORDER BY vat_rate',
    [from, to],
  );
  return rows.map((r) => ({ ...r, ...scorporo(r.gross, r.rate) }));
}

// ---------- IMU ----------

export type PropertyKind = 'abitazione_principale' | 'fabbricato' | 'rurale_strumentale' | 'terreno' | 'area_edificabile';

export const PROPERTY_KINDS: { value: PropertyKind; label: string; rate: number; value_label: string }[] = [
  { value: 'abitazione_principale', label: 'Abitazione principale', rate: 5, value_label: 'Rendita catastale (€)' },
  { value: 'fabbricato', label: 'Altro fabbricato', rate: 8.6, value_label: 'Rendita catastale (€)' },
  { value: 'rurale_strumentale', label: 'Fabbricato rurale strumentale', rate: 1, value_label: 'Rendita catastale (€)' },
  { value: 'terreno', label: 'Terreno agricolo', rate: 7.6, value_label: 'Reddito dominicale (€)' },
  { value: 'area_edificabile', label: 'Area edificabile', rate: 8.6, value_label: 'Valore venale al 1° gennaio (€)' },
];

/** Moltiplicatori della rendita catastale per gruppo e categoria (c. 745). */
export function multiplier(catClass: string | null): number {
  const c = (catClass ?? 'A/2').toUpperCase().replace(/\s/g, '');
  if (c === 'A/10' || c === 'D/5') return 80;
  if (c.startsWith('A') || ['C/2', 'C/6', 'C/7'].includes(c)) return 160;
  if (c.startsWith('B') || ['C/3', 'C/4', 'C/5'].includes(c)) return 140;
  if (c === 'C/1') return 55;
  if (c.startsWith('D')) return 65;
  return 160;
}

export const LUXURY = ['A/1', 'A/8', 'A/9'];

export interface Property {
  id: number;
  name: string;
  kind: PropertyKind;
  cat_class: string | null;
  value_cents: number; // rendita, reddito dominicale o valore venale (non rivalutati)
  rate_permille: number;
  share_pct: number;
  months: number;
  exempt: number;
  scope: Scope;
  notes: string | null;
}

export interface ImuCalc {
  base: number;
  yearly: number;
  acconto: number; // 16 giugno
  saldo: number; // 16 dicembre
  reason: string | null; // perché è esente
}

export function imuOf(p: Omit<Property, 'id' | 'name' | 'notes' | 'scope'>): ImuCalc {
  const cls = (p.cat_class ?? '').toUpperCase().replace(/\s/g, '');
  let base = 0;
  let reason: string | null = null;
  let detrazione = 0;
  switch (p.kind) {
    case 'abitazione_principale':
      if (!LUXURY.includes(cls)) reason = 'Abitazione principale non di lusso: esente.';
      base = Math.round(p.value_cents * 1.05 * multiplier(cls || 'A/2'));
      detrazione = 200_00;
      break;
    case 'fabbricato':
    case 'rurale_strumentale':
      base = Math.round(p.value_cents * 1.05 * multiplier(cls || (p.kind === 'rurale_strumentale' ? 'D/10' : 'A/2')));
      break;
    case 'terreno':
      base = Math.round(p.value_cents * 1.25 * 135);
      if (p.exempt) reason = 'Terreno posseduto e condotto da CD o IAP iscritti alla previdenza agricola (o in comune montano): esente.';
      break;
    case 'area_edificabile':
      base = p.value_cents;
      break;
  }
  if (p.exempt && !reason) reason = 'Segnato come esente.';
  if (reason) return { base, yearly: 0, acconto: 0, saldo: 0, reason };
  const months = Math.max(0, Math.min(12, p.months));
  const gross = (base * p.rate_permille) / 1000;
  const det = (detrazione * months) / 12;
  const yearly = Math.max(0, Math.round(((gross * months) / 12 - det) * (p.share_pct / 100)));
  const acconto = Math.round(yearly / 2);
  return { base, yearly, acconto, saldo: yearly - acconto, reason: null };
}

export function listProperties(db: Db): (Property & { imu: ImuCalc })[] {
  return db.all<Property>('SELECT * FROM properties ORDER BY scope, name').map((p) => ({ ...p, imu: imuOf(p) }));
}

export function saveProperty(db: Db, p: Omit<Property, 'id'> & { id?: number }) {
  const v = [p.name, p.kind, p.cat_class, p.value_cents, p.rate_permille, p.share_pct, p.months, p.exempt ? 1 : 0, p.scope, p.notes];
  if (p.id) {
    db.run('UPDATE properties SET name=?, kind=?, cat_class=?, value_cents=?, rate_permille=?, share_pct=?, months=?, exempt=?, scope=?, notes=? WHERE id=?', [...v, p.id]);
    return p.id;
  }
  return db.run('INSERT INTO properties (name, kind, cat_class, value_cents, rate_permille, share_pct, months, exempt, scope, notes) VALUES (?,?,?,?,?,?,?,?,?,?)', v);
}

export function deleteProperty(db: Db, id: number) {
  db.run('DELETE FROM properties WHERE id = ?', [id]);
}

/** Se la scadenza cade di sabato o domenica slitta al lunedì (come workingDay in tax.ts, qui per non creare un import circolare). */
function weekdayOrMonday(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return dow === 6 ? addDays(iso, 2) : dow === 0 ? addDays(iso, 1) : iso;
}

/** Versamenti IMU dell'anno (16 giugno e 16 dicembre), per ambito. */
export function imuSchedule(db: Db, year: number, scope?: Scope): { date: string; title: string; cents: number; scope: Scope }[] {
  const props = listProperties(db).filter((p) => !scope || p.scope === scope);
  const out: { date: string; title: string; cents: number; scope: Scope }[] = [];
  for (const sc of ['casa', 'impresa'] as Scope[]) {
    const mine = props.filter((p) => p.scope === sc);
    const acc = mine.reduce((s, p) => s + p.imu.acconto, 0);
    const sal = mine.reduce((s, p) => s + p.imu.saldo, 0);
    const label = sc === 'impresa' ? 'IMU immobili dell’impresa' : 'IMU';
    if (acc > 0) out.push({ date: weekdayOrMonday(`${year}-06-16`), title: `${label}: acconto ${year}`, cents: acc, scope: sc });
    if (sal > 0) out.push({ date: weekdayOrMonday(`${year}-12-16`), title: `${label}: saldo ${year}`, cents: sal, scope: sc });
  }
  return out;
}
