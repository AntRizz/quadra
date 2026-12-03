// Gasolio agricolo agevolato (UMA): litri assegnati nel libretto dell'anno e prelievi fatti.
// Serve a non superare l'assegnazione e a vedere quanto resta. L'assegnazione la decide l'ufficio UMA
// della Regione: qui si scrive quella del libretto.
import type { Db } from '../db/database';

export interface UmaPurchase {
  id: string;
  date: string;
  liters: number;
  amount_cents: number | null;
}

export interface UmaYear {
  year: number;
  assigned_l: number;
  purchases: UmaPurchase[];
}

const KEY = 'uma';

function all(db: Db): UmaYear[] {
  try {
    const v = JSON.parse(db.getMeta(KEY) ?? '[]') as UmaYear[];
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function store(db: Db, list: UmaYear[]) {
  db.setMeta(KEY, JSON.stringify(list));
}

export function umaYear(db: Db, year: number): UmaYear {
  return all(db).find((y) => y.year === year) ?? { year, assigned_l: 0, purchases: [] };
}

function put(db: Db, y: UmaYear) {
  store(db, [...all(db).filter((x) => x.year !== y.year), y]);
}

export function setAssigned(db: Db, year: number, liters: number) {
  put(db, { ...umaYear(db, year), assigned_l: Math.max(0, liters) });
}

export function addPurchase(db: Db, p: Omit<UmaPurchase, 'id'>): string {
  const year = Number(p.date.slice(0, 4));
  const y = umaYear(db, year);
  const id = `u${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  put(db, { ...y, purchases: [...y.purchases, { ...p, id }].sort((a, b) => a.date.localeCompare(b.date)) });
  return id;
}

export function deletePurchase(db: Db, year: number, id: string) {
  const y = umaYear(db, year);
  put(db, { ...y, purchases: y.purchases.filter((p) => p.id !== id) });
}

export interface UmaStatus {
  assigned_l: number;
  used_l: number;
  left_l: number;
  /** prezzo medio pagato al litro, in centesimi (solo prelievi con importo) */
  avg_price_cents: number | null;
  over: boolean;
}

export function umaStatus(db: Db, year: number): UmaStatus {
  const y = umaYear(db, year);
  const used = y.purchases.reduce((s, p) => s + p.liters, 0);
  const priced = y.purchases.filter((p) => p.amount_cents != null && p.liters > 0);
  const pl = priced.reduce((s, p) => s + p.liters, 0);
  const avg = pl ? Math.round(priced.reduce((s, p) => s + (p.amount_cents ?? 0), 0) / pl) : null;
  return { assigned_l: y.assigned_l, used_l: used, left_l: y.assigned_l - used, avg_price_cents: avg, over: y.assigned_l > 0 && used > y.assigned_l };
}
