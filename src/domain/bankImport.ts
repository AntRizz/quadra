// Import "comanda la banca": nel periodo del file, sul conto del file, restano i movimenti della banca.
// Le voci scritte a mano ritrovate nel file si uniscono (autoMerge.ts); quelle che la banca non ha vanno via.
// Niente sparisce davvero: le voci tolte stanno in set_aside e si rimettono una per una o annullando l'import.
//
// Restano al loro posto, anche se non sono nel file:
//  - quelle degli ultimi giorni del file: la banca può registrarle dopo. Le controlla l'import successivo;
//  - quelle collegate ad altro (giroconti, rate, prestiti, scontrini, spese divise, fatture, buoni).
import type { Db, Param } from '../db/database';
import { headerSignature, applyMapping, type ColumnMapping, type Grid, type ParsedRow } from '../import/mapping';
import { autoMerge, listMergeDoubts, type AutoMergeResult } from './autoMerge';
import { addDays } from './dates';
import { importRows, keepFixedBalance, listAccounts, recheckDuplicates, type ImportSummary } from './repo';
import { lightNormalize } from './rules';

/** Una spesa a mano può arrivare in banca fino a 5 giorni dopo (come nei doppioni). */
const PENDING_DAYS = 5;
/** Se tra l'ultimo movimento già importato e il file nuovo c'è un buco più lungo, il file non copre quei giorni. */
const MAX_GAP_DAYS = 10;

export interface Brief { description: string; amount_cents: number; date: string }
export interface ReplaceResult {
  removed: Brief[];
  /** scritte negli ultimi giorni del file: la banca potrebbe non averle ancora registrate */
  pending: Brief[];
  /** non sono nel file ma sono collegate ad altro: restano */
  linked: Brief[];
}

type Row = Record<string, Param>;

/** Periodo coperto dal file, compresi gli ultimi giorni dell'import precedente rimasti in attesa. */
function coverage(db: Db, accountId: number, rows: ParsedRow[]): { from: string; to: string } | null {
  if (!rows.length) return null;
  let from = rows[0].date;
  let to = rows[0].date;
  for (const r of rows) {
    if (r.date < from) from = r.date;
    if (r.date > to) to = r.date;
  }
  const prev = db.get<{ d: string | null }>('SELECT MAX(date) AS d FROM transactions WHERE account_id = ? AND import_hash IS NOT NULL AND date < ?', [accountId, from])?.d;
  if (prev && addDays(prev, MAX_GAP_DAYS) >= from) from = addDays(prev, -PENDING_DAYS);
  return { from, to };
}

/** Toglie le voci scritte a mano che il file non conferma. Da chiamare dopo autoMerge. */
function replaceManual(db: Db, accountId: number, batchId: number, rows: ParsedRow[]): ReplaceResult {
  const out: ReplaceResult = { removed: [], pending: [], linked: [] };
  const c = coverage(db, accountId, rows);
  if (!c) return out;
  const hand = db.all<{ id: number; date: string; amount_cents: number; description: string; linked: number }>(
    `SELECT t.id, t.date, t.amount_cents, t.description,
            (t.plan_ref IS NOT NULL OR t.transfer_peer_id IS NOT NULL
             OR EXISTS (SELECT 1 FROM transactions s WHERE s.split_of = t.id)
             OR EXISTS (SELECT 1 FROM attachments a WHERE a.tx_id = t.id)
             OR EXISTS (SELECT 1 FROM invoices i WHERE i.paid_tx_id = t.id)) AS linked
       FROM transactions t
      WHERE t.account_id = ? AND t.date BETWEEN ? AND ?
        AND t.import_hash IS NULL AND t.import_batch_id IS NULL AND t.split_of IS NULL AND t.vouchers IS NULL
        AND NOT EXISTS (SELECT 1 FROM set_aside r WHERE r.restored_tx = t.id)
        AND NOT EXISTS (SELECT 1 FROM moved_imports m WHERE m.tx_id = t.id)
      ORDER BY t.date, t.id`,
    [accountId, c.from, c.to],
  );
  // se la banca ha una riga che le somiglia (importo un po' diverso, più candidate) vale la banca, senza aspettare né chiedere
  const lookalike = new Set(listMergeDoubts(db).filter((d) => d.batch === batchId).flatMap((d) => d.hand));
  const settled = addDays(c.to, -PENDING_DAYS);
  for (const h of hand) {
    const brief: Brief = { description: h.description, amount_cents: h.amount_cents, date: h.date };
    if (h.linked) out.linked.push(brief);
    else if (h.date > settled && !lookalike.has(h.id)) out.pending.push(brief);
    else {
      const row = db.get<Row>('SELECT * FROM transactions WHERE id = ?', [h.id])!;
      const tags = db.all<{ t: number }>('SELECT tag_id AS t FROM tx_tags WHERE tx_id = ?', [h.id]).map((x) => x.t);
      db.run('INSERT INTO set_aside (batch_id, data) VALUES (?, ?)', [batchId, JSON.stringify({ row, tags })], false);
      db.run('DELETE FROM transactions WHERE id = ?', [h.id], false);
      out.removed.push(brief);
    }
  }
  if (out.removed.length) {
    keepFixedBalance(db, accountId);
    for (const a of new Set(out.removed.map((r) => r.amount_cents))) recheckDuplicates(db, accountId, a);
  }
  return out;
}

export interface BankImportResult {
  summary: ImportSummary;
  auto: AutoMergeResult;
  replaced: ReplaceResult | null;
}

/** Import completo di un file: righe, doppioni e (se replace) voci a mano sostituite. Un solo "Annulla" per tutto. */
export function runBankImport(
  db: Db,
  accountId: number,
  rows: ParsedRow[],
  fileName: string,
  endBalance: { date: string; balance_cents: number } | null | undefined,
  replace: boolean,
): BankImportResult {
  return db.transaction(() => {
    const summary = importRows(db, accountId, rows, fileName, endBalance);
    const auto = autoMerge(db, summary.batchId);
    const replaced = replace ? replaceManual(db, accountId, summary.batchId, rows) : null;
    if (replaced) auto.doubts = listMergeDoubts(db).filter((d) => d.batch === summary.batchId).length;
    return { summary: { ...summary, inserted: summary.inserted - auto.bankRows }, auto, replaced };
  });
}

/** Elenchi parziali della banca (solo bonifici o giroconti): non dicono niente sulle altre spese, quindi non le tolgono. */
export function looksPartial(rows: ParsedRow[]): boolean {
  return rows.length > 0 && rows.every((r) => /\b(bonific\w*|postagiro|girocont\w*|disposizion\w*)\b/.test(lightNormalize(r.description)));
}

// ---------- Voci tolte: vederle e rimetterle ----------

interface Aside { row: Row; tags: number[] }

export function listSetAside(db: Db, batchId: number): (Brief & { id: number })[] {
  return db.all<{ id: number; data: string }>('SELECT id, data FROM set_aside WHERE batch_id = ? AND restored_tx IS NULL ORDER BY id', [batchId]).map((r) => {
    const { row } = JSON.parse(r.data) as Aside;
    return { id: r.id, description: String(row.description ?? ''), amount_cents: Number(row.amount_cents), date: String(row.date) };
  });
}

/** Rimette una voce tolta. Resta segnata come voluta: gli import successivi non la tolgono più. */
export function restoreSetAside(db: Db, id: number): boolean {
  const rec = db.get<{ data: string }>('SELECT data FROM set_aside WHERE id = ? AND restored_tx IS NULL', [id]);
  if (!rec) return false;
  const { row: old, tags } = JSON.parse(rec.data) as Aside;
  const row: Row = { ...old };
  delete row.id; // il numero può essere stato riusato
  if (!db.get('SELECT 1 AS x FROM accounts WHERE id = ?', [row.account_id])) return false;
  if (row.category_id != null && !db.get('SELECT 1 AS x FROM categories WHERE id = ?', [row.category_id])) row.category_id = row.category_source = null;
  if (row.job_id != null && !db.get('SELECT 1 AS x FROM jobs WHERE id = ?', [row.job_id])) row.job_id = null;
  return db.transaction(() => {
    const keys = Object.keys(row);
    const tx = db.run(`INSERT INTO transactions (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, keys.map((k) => row[k]), false);
    for (const t of tags) db.run('INSERT INTO tx_tags (tx_id, tag_id) SELECT ?, id FROM tags WHERE id = ?', [tx, t], false);
    db.run('UPDATE set_aside SET restored_tx = ? WHERE id = ?', [tx, id], false);
    keepFixedBalance(db, Number(row.account_id));
    return true;
  });
}

export function restoreAllSetAside(db: Db, batchId: number): number {
  return db.transaction(() => listSetAside(db, batchId).filter((s) => restoreSetAside(db, s.id)).length);
}

// ---------- Di quale conto è il file? ----------

/** "movimenti_2026-11 (2).csv" e "movimenti_2026-12.csv" sono lo stesso tipo di file. */
const filePattern = (name: string) => lightNormalize(name.replace(/\.[^.]+$/, '')).replace(/\d+/g, '').replace(/\b(gen\w*|feb\w*|mar\w*|apr\w*|mag\w*|giu\w*|lug\w*|ago\w*|set\w*|ott\w*|nov\w*|dic\w*)\b/g, '').replace(/[^a-z]+/g, ' ').trim();

/**
 * Riconosce il conto di un file, dal segnale più forte al più debole: movimenti già importati lì, stesse colonne
 * dell'ultimo file, stesso nome di file, nome del conto o della banca scritto nel file. null = lo sceglie l'utente.
 */
export function guessAccount(db: Db, f: { name: string; grid?: Grid | null; rows?: ParsedRow[] }): number | null {
  const accounts = listAccounts(db).filter((a) => a.voucher !== 'pasto' && a.kind !== 'contanti');
  const only = (ids: number[]) => (new Set(ids).size === 1 ? ids[0] : null);

  const hits = new Map<number, number>();
  const count = (rows: ParsedRow[], ids: number[]) => {
    const some = rows.slice(0, 100).concat(rows.slice(-100)).map((r) => r.import_hash);
    if (!some.length || !ids.length) return;
    const n = db.all<{ a: number; n: number }>(
      `SELECT account_id AS a, COUNT(*) AS n FROM transactions WHERE import_hash IN (${some.map(() => '?').join(',')}) AND account_id IN (${ids.map(() => '?').join(',')}) GROUP BY account_id`,
      [...some, ...ids],
    );
    for (const r of n) hits.set(r.a, Math.max(hits.get(r.a) ?? 0, Number(r.n)));
  };
  count(f.rows ?? [], accounts.map((a) => a.id));
  const sameColumns: number[] = [];
  if (f.grid) {
    for (const a of accounts) {
      const m = a.import_profile ? (JSON.parse(a.import_profile) as ColumnMapping) : null;
      if (!m?.headerSig || !f.grid[m.headerRow] || headerSignature(f.grid, m.headerRow) !== m.headerSig) continue;
      sameColumns.push(a.id);
      count(applyMapping(f.grid, m).rows, [a.id]);
    }
  }
  const best = [...hits].sort((x, y) => y[1] - x[1]);
  if (best.length && (best.length === 1 || best[0][1] > best[1][1])) return best[0][0];

  const p = filePattern(f.name);
  const sameName = p.length < 4 ? [] : db.all<{ a: number; f: string }>('SELECT DISTINCT account_id AS a, file_name AS f FROM import_batches WHERE rows_total > 0').filter((b) => filePattern(b.f) === p).map((b) => b.a);
  const top = lightNormalize([f.name.replace(/[_\-.]+/g, ' '), ...(f.grid ?? []).slice(0, 15).flat().map((c) => (typeof c === 'string' ? c : ''))].join(' '));
  const named = accounts.filter((a) => [a.name, a.institution].some((n) => {
    const w = lightNormalize(n ?? '');
    return w.length >= 4 && ` ${top} `.includes(` ${w} `);
  })).map((a) => a.id);

  // con le stesse colonne su due conti (due conti della stessa banca) decide il nome
  const pool = sameColumns.length ? sameColumns : accounts.map((a) => a.id);
  return only(sameColumns) ?? only(sameName.filter((id) => pool.includes(id))) ?? only(named.filter((id) => pool.includes(id)));
}
