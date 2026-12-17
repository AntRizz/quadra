// Scontrino diviso su più categorie (es. supermercato: spesa + casa + animali).
// Le parti sono movimenti veri, con la loro categoria, collegati all'originale con split_of:
// così statistiche, budget, ambiti e IVA le contano senza casi speciali. L'originale tiene il resto
// e il totale del conto non cambia. Cancellare una parte (o "riunire") rimette l'importo nell'originale
// (trigger tx_split_part_back nello schema).
import type { Db } from '../db/database';
import type { Transaction } from './types';

export interface SplitPart {
  category_id: number | null;
  amount_cents: number; // valore assoluto della parte
  note?: string | null;
}

export class SplitError extends Error {}

export function splitParts(db: Db, parentId: number): (Transaction & { category_label: string | null })[] {
  return db.all(
    `SELECT t.*, CASE WHEN c.id IS NULL THEN NULL WHEN p.id IS NULL THEN c.name ELSE p.name || ' › ' || c.name END AS category_label
       FROM transactions t LEFT JOIN categories c ON c.id = t.category_id LEFT JOIN categories p ON p.id = c.parent_id
      WHERE t.split_of = ? AND t.plan_ref IS NULL ORDER BY t.id`,
    [parentId],
  );
}

/** Totale originale dello scontrino: quanto resta all'originale più tutte le parti. */
export function splitTotal(db: Db, parentId: number): number {
  const r = db.get<{ s: number }>('SELECT (SELECT amount_cents FROM transactions WHERE id = ?) + COALESCE((SELECT SUM(amount_cents) FROM transactions WHERE split_of = ?), 0) AS s', [parentId, parentId]);
  return Number(r?.s ?? 0);
}

/**
 * Divide il movimento: crea le parti indicate e lascia il resto all'originale con la sua categoria.
 * Le parti precedenti vengono sostituite (si può ridividere quante volte si vuole).
 */
export function splitTransaction(db: Db, parentId: number, parts: SplitPart[]): number[] {
  const tx = db.get<Transaction>('SELECT * FROM transactions WHERE id = ?', [parentId]);
  if (!tx) throw new SplitError('Movimento non trovato.');
  if (tx.split_of != null) throw new SplitError('Questo è già una parte: dividi lo scontrino originale.');
  if (tx.is_transfer) throw new SplitError('Un giroconto non si divide in categorie.');
  const clean = parts.filter((p) => p.amount_cents !== 0);
  if (clean.some((p) => p.amount_cents < 0)) throw new SplitError('Gli importi delle parti vanno scritti senza segno.');
  // le quote degli altri (spesa condivisa, gruppi: parti con plan_ref) restano dove sono: si divide solo il resto
  const shared = Number(db.get<{ s: number }>('SELECT COALESCE(SUM(amount_cents), 0) AS s FROM transactions WHERE split_of = ? AND plan_ref IS NOT NULL', [parentId])?.s ?? 0);
  const total = splitTotal(db, parentId) - shared;
  const sign = total < 0 ? -1 : 1;
  const sum = clean.reduce((s, p) => s + p.amount_cents, 0);
  if (sum >= Math.abs(total)) throw new SplitError('Le parti superano il totale: all’originale deve restare almeno un centesimo.');
  const ids: number[] = [];
  db.transaction(() => {
    // via le parti vecchie: il trigger rimette i loro importi nell'originale
    db.run('DELETE FROM transactions WHERE split_of = ? AND plan_ref IS NULL', [parentId], false);
    for (const p of clean) {
      ids.push(
        db.run(
          `INSERT INTO transactions (account_id, date, amount_cents, description, category_id, category_source, notes, split_of, job_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [tx.account_id, tx.date, sign * p.amount_cents, tx.description, p.category_id, p.category_id ? 'manuale' : null, p.note?.trim() || null, parentId, tx.job_id ?? null],
          false,
        ),
      );
    }
    db.run('UPDATE transactions SET amount_cents = ? WHERE id = ?', [total - sign * sum, parentId], false);
  });
  return ids;
}

/** Riunisce lo scontrino: cancella le parti, l'importo torna tutto all'originale. */
export function mergeSplit(db: Db, parentId: number) {
  db.run('DELETE FROM transactions WHERE split_of = ? AND plan_ref IS NULL', [parentId]);
}
