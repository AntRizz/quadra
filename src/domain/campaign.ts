// Quaderno di campagna: appezzamenti e operazioni colturali.
// Il registro dei trattamenti è obbligatorio (D.Lgs. 150/2012 art. 16) e va conservato 3 anni; i contenuti seguono
// il Reg. di esecuzione (UE) 2023/564: prodotto, n. di registrazione, data e ora, dose, superficie, coltura, luogo.
// Il formato elettronico diventa obbligatorio dal 1° gennaio 2027 (Reg. UE 2025/2203).
import type { Db } from '../db/database';
import { addDays, todayIso } from './dates';
import { csv } from './accountant';

export interface Field {
  id: number;
  name: string;
  crop: string;
  variety: string | null;
  area_ha: number;
  cadastre: string | null; // foglio e particella
  notes: string | null;
  archived: number;
}

export type OpKind = 'trattamento' | 'concimazione' | 'lavorazione' | 'semina' | 'irrigazione' | 'raccolta' | 'altro';

export const OP_KINDS: { value: OpKind; label: string; icon: string }[] = [
  { value: 'trattamento', label: 'Trattamento', icon: '🧪' },
  { value: 'concimazione', label: 'Concimazione', icon: '🌱' },
  { value: 'lavorazione', label: 'Lavorazione', icon: '🚜' },
  { value: 'semina', label: 'Semina o trapianto', icon: '🌾' },
  { value: 'irrigazione', label: 'Irrigazione', icon: '💧' },
  { value: 'raccolta', label: 'Raccolta', icon: '🧺' },
  { value: 'altro', label: 'Altro', icon: '📝' },
];

export interface FieldOp {
  id: number;
  field_id: number;
  date: string;
  time: string | null;
  kind: OpKind;
  product: string | null;
  reg_number: string | null; // n. di registrazione del prodotto fitosanitario
  target: string | null; // avversità
  dose: number | null;
  dose_unit: string | null; // es. kg/ha, l/ha
  quantity: number | null; // quantità totale usata o raccolta
  unit: string | null;
  area_ha: number | null; // superficie trattata (se diversa dall'appezzamento)
  wait_days: number | null; // tempo di carenza
  operator: string | null;
  cost_cents: number | null;
  notes: string | null;
}

export type FieldInput = Omit<Field, 'id' | 'archived'>;
export type OpInput = Omit<FieldOp, 'id'>;

export function listFields(db: Db, includeArchived = false): Field[] {
  return db.all<Field>(`SELECT * FROM fields ${includeArchived ? '' : 'WHERE archived = 0'} ORDER BY name`);
}

export function saveField(db: Db, f: FieldInput, id?: number): number {
  const v = [f.name, f.crop, f.variety, f.area_ha, f.cadastre, f.notes];
  if (id) {
    db.run('UPDATE fields SET name=?, crop=?, variety=?, area_ha=?, cadastre=?, notes=? WHERE id=?', [...v, id]);
    return id;
  }
  return db.run('INSERT INTO fields (name, crop, variety, area_ha, cadastre, notes) VALUES (?,?,?,?,?,?)', v);
}

export function archiveField(db: Db, id: number, archived = true) {
  db.run('UPDATE fields SET archived = ? WHERE id = ?', [archived ? 1 : 0, id]);
}

export function deleteField(db: Db, id: number) {
  db.run('DELETE FROM fields WHERE id = ?', [id]);
}

export function listOps(db: Db, f: { field_id?: number; from?: string; to?: string; kind?: OpKind } = {}): FieldOp[] {
  const w: string[] = [];
  const p: (string | number)[] = [];
  if (f.field_id) { w.push('field_id = ?'); p.push(f.field_id); }
  if (f.from) { w.push('date >= ?'); p.push(f.from); }
  if (f.to) { w.push('date <= ?'); p.push(f.to); }
  if (f.kind) { w.push('kind = ?'); p.push(f.kind); }
  return db.all<FieldOp>(`SELECT * FROM field_ops ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY date DESC, time DESC, id DESC`, p);
}

const OP_COLS = ['field_id', 'date', 'time', 'kind', 'product', 'reg_number', 'target', 'dose', 'dose_unit', 'quantity', 'unit', 'area_ha', 'wait_days', 'operator', 'cost_cents', 'notes'] as const;

export function saveOp(db: Db, o: OpInput, id?: number): number {
  const v = OP_COLS.map((c) => o[c] ?? null);
  if (id) {
    db.run(`UPDATE field_ops SET ${OP_COLS.map((c) => `${c}=?`).join(', ')} WHERE id=?`, [...v, id]);
    return id;
  }
  return db.run(`INSERT INTO field_ops (${OP_COLS.join(', ')}) VALUES (${OP_COLS.map(() => '?').join(',')})`, v);
}

export function deleteOp(db: Db, id: number) {
  db.run('DELETE FROM field_ops WHERE id = ?', [id]);
}

/** Cosa manca a un trattamento per essere un'annotazione valida nel registro. */
export function missingForRegister(o: OpInput): string[] {
  if (o.kind !== 'trattamento') return [];
  const m: string[] = [];
  if (!o.product) m.push('prodotto');
  if (!o.reg_number) m.push('n. di registrazione');
  if (o.dose == null) m.push('dose');
  if (!o.target) m.push('avversità');
  return m;
}

/** Appezzamenti in carenza: niente raccolta prima della fine del tempo di carenza dell'ultimo trattamento. */
export function harvestBlocks(db: Db, today = todayIso()): { field: Field; until: string; product: string | null; days_left: number }[] {
  const out: { field: Field; until: string; product: string | null; days_left: number }[] = [];
  for (const f of listFields(db)) {
    let best: { until: string; product: string | null } | null = null;
    for (const o of listOps(db, { field_id: f.id, kind: 'trattamento', from: addDays(today, -365) })) {
      if (!o.wait_days) continue;
      const until = addDays(o.date, o.wait_days);
      if (until > today && (!best || until > best.until)) best = { until, product: o.product };
    }
    if (best) out.push({ field: f, ...best, days_left: Math.round((Date.parse(best.until) - Date.parse(today)) / 86400000) });
  }
  return out;
}

export interface FieldYear {
  field: Field;
  ops: number;
  treatments: number;
  cost: number;
  cost_ha: number | null;
  harvest: { quantity: number; unit: string }[];
  yield_ha: { quantity: number; unit: string }[];
  incomplete: number; // trattamenti a cui manca qualcosa per il registro
}

/** Riepilogo dell'annata per appezzamento: costi, resa, trattamenti. */
export function seasonSummary(db: Db, year: number): FieldYear[] {
  return listFields(db, true).map((f) => {
    const ops = listOps(db, { field_id: f.id, from: `${year}-01-01`, to: `${year}-12-31` });
    const cost = ops.reduce((s, o) => s + (o.cost_cents ?? 0), 0);
    const h = new Map<string, number>();
    for (const o of ops) if (o.kind === 'raccolta' && o.quantity) h.set(o.unit || 'q', (h.get(o.unit || 'q') ?? 0) + o.quantity);
    const harvest = [...h.entries()].map(([unit, quantity]) => ({ unit, quantity }));
    return {
      field: f,
      ops: ops.length,
      treatments: ops.filter((o) => o.kind === 'trattamento').length,
      cost,
      cost_ha: f.area_ha > 0 ? Math.round(cost / f.area_ha) : null,
      harvest,
      yield_ha: f.area_ha > 0 ? harvest.map((x) => ({ unit: x.unit, quantity: Math.round((x.quantity / f.area_ha) * 10) / 10 })) : [],
      incomplete: ops.filter((o) => missingForRegister(o).length > 0).length,
    };
  }).filter((r) => r.ops > 0 || !r.field.archived);
}

const n = (x: number | null | undefined) => (x == null ? '' : String(x).replace('.', ','));

/** Registro dei trattamenti in CSV, colonne del Reg. (UE) 2023/564. */
export function registerCsv(db: Db, year: number): string {
  const fields = new Map(listFields(db, true).map((f) => [f.id, f]));
  const ops = listOps(db, { kind: 'trattamento', from: `${year}-01-01`, to: `${year}-12-31` }).reverse();
  return csv(
    ['Data', 'Ora', 'Appezzamento', 'Foglio e particella', 'Coltura', 'Varietà', 'Superficie trattata (ha)', 'Prodotto commerciale', 'N. registrazione', 'Avversità', 'Dose', 'Unità dose', 'Quantità totale', 'Unità', 'Tempo di carenza (giorni)', 'Operatore', 'Note'],
    ops.map((o) => {
      const f = fields.get(o.field_id);
      return [o.date, o.time, f?.name, f?.cadastre, f?.crop, f?.variety, n(o.area_ha ?? f?.area_ha), o.product, o.reg_number, o.target, n(o.dose), o.dose_unit, n(o.quantity), o.unit, o.wait_days, o.operator, o.notes];
    }),
  );
}

/** Tutte le operazioni dell'anno, per il quaderno completo. */
export function opsCsv(db: Db, year: number): string {
  const fields = new Map(listFields(db, true).map((f) => [f.id, f]));
  const ops = listOps(db, { from: `${year}-01-01`, to: `${year}-12-31` }).reverse();
  return csv(
    ['Data', 'Ora', 'Appezzamento', 'Coltura', 'Operazione', 'Prodotto o lavoro', 'Dose', 'Unità dose', 'Quantità', 'Unità', 'Costo (€)', 'Operatore', 'Note'],
    ops.map((o) => {
      const f = fields.get(o.field_id);
      return [o.date, o.time, f?.name, f?.crop, OP_KINDS.find((k) => k.value === o.kind)?.label, o.product, n(o.dose), o.dose_unit, n(o.quantity), o.unit, o.cost_cents == null ? '' : (o.cost_cents / 100).toFixed(2).replace('.', ','), o.operator, o.notes];
    }),
  );
}
