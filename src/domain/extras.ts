// Strumenti presi dallo studio su Wallet: etichette, modifica di più movimenti insieme, filtri salvati, garanzie.
import type { Db } from '../db/database';
import { addDays, addMonths, todayIso } from './dates';

// ---------- Etichette ----------

export interface Tag {
  id: number;
  name: string;
  archived: number;
  count: number;
}

export function listTags(db: Db, includeArchived = false): Tag[] {
  return db.all<Tag>(
    `SELECT g.id, g.name, g.archived, (SELECT COUNT(*) FROM tx_tags tt WHERE tt.tag_id = g.id) AS count
       FROM tags g ${includeArchived ? '' : 'WHERE g.archived = 0'} ORDER BY g.archived, g.name COLLATE NOCASE`,
  );
}

/** Crea l'etichetta (o restituisce quella con lo stesso nome). */
export function ensureTag(db: Db, name: string): number {
  const n = name.trim();
  if (!n) throw new Error('Nome dell’etichetta vuoto');
  const found = db.get<{ id: number }>('SELECT id FROM tags WHERE name = ? COLLATE NOCASE', [n]);
  if (found) {
    db.run('UPDATE tags SET archived = 0 WHERE id = ?', [found.id]);
    return found.id;
  }
  return db.run('INSERT INTO tags (name) VALUES (?)', [n]);
}

/** Archiviata: non si propone più, ma resta sui movimenti e nelle ricerche. */
export function archiveTag(db: Db, id: number, archived = true) {
  db.run('UPDATE tags SET archived = ? WHERE id = ?', [archived ? 1 : 0, id]);
}

export function deleteTag(db: Db, id: number) {
  db.run('DELETE FROM tags WHERE id = ?', [id]);
}

/** Etichette proposte per i giroconti: dove vanno i soldi spostati tra i propri conti. */
export const TRANSFER_TAGS = ['Giroconto', 'Deposito', 'Conto deposito', "Piano d'accumulo"] as const;

export function tagIdsOf(db: Db, txId: number): number[] {
  return db.all<{ tag_id: number }>('SELECT tag_id FROM tx_tags WHERE tx_id = ?', [txId]).map((r) => r.tag_id);
}

export function setTxTags(db: Db, txId: number, tagIds: number[]) {
  db.transaction(() => {
    db.run('DELETE FROM tx_tags WHERE tx_id = ?', [txId], false);
    for (const t of new Set(tagIds)) db.run('INSERT INTO tx_tags (tx_id, tag_id) VALUES (?, ?)', [txId, t], false);
  });
}

export function addTagToMany(db: Db, txIds: number[], tagId: number): number {
  let n = 0;
  db.transaction(() => {
    for (const id of txIds) {
      db.run('INSERT OR IGNORE INTO tx_tags (tx_id, tag_id) VALUES (?, ?)', [id, tagId], false);
      n += db.changes();
    }
  });
  return n;
}

/** Etichetta "attiva" (per esempio un viaggio): va da sola su ogni movimento nuovo finché non la spegni. */
export function activeTag(db: Db): number | null {
  const v = Number(db.getMeta('active_tag'));
  if (!v) return null;
  return db.get<{ id: number }>('SELECT id FROM tags WHERE id = ? AND archived = 0', [v])?.id ?? null;
}
export function setActiveTag(db: Db, id: number | null) {
  db.setMeta('active_tag', id ? String(id) : '');
}

// ---------- Più movimenti insieme ----------

export function setCategoryMany(db: Db, txIds: number[], categoryId: number | null) {
  db.transaction(() => {
    for (const id of txIds) {
      db.run(
        "UPDATE transactions SET category_id = ?, category_source = CASE WHEN ? IS NULL THEN NULL ELSE 'manuale' END, is_transfer = 0, review = NULL WHERE id = ? AND transfer_peer_id IS NULL",
        [categoryId, categoryId, id],
        false,
      );
    }
  });
}

export function deleteMany(db: Db, txIds: number[]) {
  db.transaction(() => {
    for (const id of txIds) {
      db.run('UPDATE transactions SET transfer_peer_id = NULL WHERE transfer_peer_id = ?', [id], false);
      db.run('DELETE FROM transactions WHERE id = ?', [id], false);
    }
  });
}

// ---------- Filtri salvati ----------

export interface TxFilterState {
  accountId: number | null;
  month: string;
  cat: number | 'nessuna' | null;
  search: string;
  tagId: number | null;
}
export interface SavedFilter {
  id: number;
  name: string;
  filter: TxFilterState;
}

export function listSavedFilters(db: Db): SavedFilter[] {
  return db.all<{ id: number; name: string; filter: string }>('SELECT * FROM saved_filters ORDER BY name COLLATE NOCASE').map((r) => {
    let filter: TxFilterState = { accountId: null, month: '', cat: null, search: '', tagId: null };
    try {
      filter = { ...filter, ...JSON.parse(r.filter) };
    } catch {
      /* filtro rovinato: vale vuoto */
    }
    return { id: r.id, name: r.name, filter };
  });
}

export function saveFilter(db: Db, name: string, filter: TxFilterState): number {
  return db.run('INSERT INTO saved_filters (name, filter) VALUES (?, ?)', [name.trim() || 'Filtro', JSON.stringify(filter)]);
}

export function deleteSavedFilter(db: Db, id: number) {
  db.run('DELETE FROM saved_filters WHERE id = ?', [id]);
}

// ---------- Garanzie ----------
// In Italia la garanzia legale verso il venditore è di 24 mesi dalla consegna (Codice del consumo, art. 133).

export const WARRANTY_MONTHS = 24;

export function setWarranty(db: Db, txId: number, until: string | null) {
  db.run('UPDATE transactions SET warranty_until = ? WHERE id = ?', [until, txId]);
}

export function warrantyFrom(date: string, months = WARRANTY_MONTHS): string {
  return addDays(addMonths(date, months), -1);
}

export interface Warranty {
  tx_id: number;
  date: string;
  description: string;
  amount_cents: number;
  until: string;
  days_left: number;
  has_photo: boolean;
}

export function listWarranties(db: Db, today = todayIso(), includeExpired = false): Warranty[] {
  const rows = db.all<{ id: number; date: string; description: string; amount_cents: number; warranty_until: string; photos: number }>(
    `SELECT t.id, t.date, t.description, t.amount_cents, t.warranty_until,
            (SELECT COUNT(*) FROM attachments x WHERE x.tx_id = t.id) AS photos
       FROM transactions t WHERE t.warranty_until IS NOT NULL ${includeExpired ? '' : 'AND t.warranty_until >= ?'}
      ORDER BY t.warranty_until`,
    includeExpired ? [] : [today],
  );
  const dayMs = 86400000;
  return rows.map((r) => ({
    tx_id: r.id,
    date: r.date,
    description: r.description,
    amount_cents: r.amount_cents,
    until: r.warranty_until,
    days_left: Math.round((Date.parse(r.warranty_until) - Date.parse(today)) / dayMs),
    has_photo: r.photos > 0,
  }));
}
