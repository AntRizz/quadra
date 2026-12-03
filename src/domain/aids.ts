// Aiuti attesi: PAC (anticipo e saldo), PSR/CSR, bandi e altri contributi pubblici.
// Servono a vedere quando arrivano i soldi: entrano nel cash flow dell'impresa finché non sono incassati.
// Si riconoscono da soli quando sui conti dell'impresa arriva un'entrata simile (±5%) vicino alla data prevista.
import type { Db } from '../db/database';
import { addDays, todayIso } from './dates';

export type AidKind = 'pac' | 'psr' | 'bando' | 'altro';
export const AID_KINDS: { value: AidKind; label: string }[] = [
  { value: 'pac', label: 'PAC' },
  { value: 'psr', label: 'PSR / sviluppo rurale' },
  { value: 'bando', label: 'Bando o credito d’imposta' },
  { value: 'altro', label: 'Altro' },
];

export interface Aid {
  id: string;
  kind: AidKind;
  name: string;
  amount_cents: number;
  /** data prevista dell'incasso */
  date: string;
  /** movimento con cui è arrivato (null = ancora atteso) */
  tx_id: number | null;
}

const KEY = 'expected_aids';

export function listAids(db: Db): Aid[] {
  try {
    const v = JSON.parse(db.getMeta(KEY) ?? '[]') as Aid[];
    return Array.isArray(v) ? v.sort((a, b) => a.date.localeCompare(b.date)) : [];
  } catch {
    return [];
  }
}

function store(db: Db, list: Aid[]) {
  db.setMeta(KEY, JSON.stringify(list));
}

export function saveAid(db: Db, a: Omit<Aid, 'id' | 'tx_id'> & { id?: string; tx_id?: number | null }): string {
  const list = listAids(db);
  const id = a.id ?? `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const prev = list.find((x) => x.id === id);
  const item: Aid = { id, kind: a.kind, name: a.name.trim() || AID_KINDS.find((k) => k.value === a.kind)!.label, amount_cents: Math.abs(a.amount_cents), date: a.date, tx_id: a.tx_id ?? prev?.tx_id ?? null };
  store(db, [...list.filter((x) => x.id !== id), item]);
  return id;
}

export function deleteAid(db: Db, id: string) {
  store(db, listAids(db).filter((x) => x.id !== id));
}

export function markAidReceived(db: Db, id: string, txId: number | null) {
  store(db, listAids(db).map((x) => (x.id === id ? { ...x, tx_id: txId } : x)));
}

/** Ancora da incassare (le date passate restano attese: spesso la PAC arriva in ritardo). */
export function pendingAids(db: Db): Aid[] {
  return listAids(db).filter((a) => a.tx_id == null);
}

/**
 * Collega gli aiuti attesi alle entrate arrivate sui conti dell'impresa: importo entro il 5%,
 * da 60 giorni prima a 120 giorni dopo la data prevista. Restituisce quanti ne ha riconosciuti.
 */
export function matchAids(db: Db, today = todayIso()): number {
  const list = listAids(db);
  const used = new Set(list.map((a) => a.tx_id).filter((x): x is number => x != null));
  let n = 0;
  for (const a of list) {
    if (a.tx_id != null) continue;
    const from = addDays(a.date, -60);
    const to = addDays(a.date, 120) < today ? addDays(a.date, 120) : today;
    const rows = db.all<{ id: number; amount_cents: number; date: string }>(
      `SELECT t.id, t.amount_cents, t.date FROM transactions t JOIN accounts c ON c.id = t.account_id
        WHERE c.scope = 'impresa' AND t.is_transfer = 0 AND t.amount_cents > 0 AND t.date BETWEEN ? AND ?
          AND ABS(t.amount_cents - ?) <= ? ORDER BY ABS(julianday(t.date) - julianday(?))`,
      [from, to, a.amount_cents, Math.round(a.amount_cents * 0.05), a.date],
    );
    const hit = rows.find((r) => !used.has(r.id));
    if (!hit) continue;
    a.tx_id = hit.id;
    used.add(hit.id);
    n++;
  }
  if (n) store(db, list);
  return n;
}
