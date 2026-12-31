import { undoAllMerges } from './autoMerge';
import { restoreAllSetAside, runBankImport, type ReplaceResult } from './bankImport';
import type { Db, Param } from '../db/database';
import type { ParsedRow } from '../import/mapping';
import { categorize, merchantKey, ruleMatches, type DictionaryResolver, type HistoryEntry } from './rules';
import { dictionaryMatches } from './dictionary';
import { EXTRA_CATEGORIES } from './categories';
import { findTransferPairs, type TransferCandidate } from './transfers';
import { addDays, daysBetween, isIsoDate } from './dates';
import { businessCategories, isAgricultural, type BusinessProfile } from './business';
import type { Account, AccountKind, Category, CategorySource, Direction, MatchType, Rule, Scope, Transaction } from './types';

// ---------- Conti ----------

export interface AccountWithBalance extends Account {
  balance_cents: number;
  tx_count: number;
  last_date: string | null;
}

export function listAccounts(db: Db, includeArchived = false): AccountWithBalance[] {
  return db.all<AccountWithBalance>(
    `SELECT a.*,
            a.opening_balance_cents + COALESCE(SUM(t.amount_cents), 0) AS balance_cents,
            COUNT(t.id) AS tx_count,
            MAX(t.date) AS last_date
       FROM accounts a
       LEFT JOIN transactions t ON t.account_id = a.id
      WHERE (? = 1 OR a.archived = 0)
      GROUP BY a.id
      ORDER BY a.archived, a.name COLLATE NOCASE`,
    [includeArchived ? 1 : 0],
  );
}

export function getAccount(db: Db, id: number): Account | undefined {
  return db.get<Account>('SELECT * FROM accounts WHERE id = ?', [id]);
}

export interface AccountInput {
  name: string;
  kind: AccountKind;
  institution?: string | null;
  currency?: string;
  opening_balance_cents?: number;
  opening_date?: string | null;
  scope?: Scope;
  color?: string | null;
  note?: string | null;
  /** Conta nella liquidità: true/false, null = secondo il tipo, assente = non cambia. */
  liquid?: boolean | null;
}

const liquidValue = (v: boolean | null | undefined) => (v == null ? null : v ? 1 : 0);

export function createAccount(db: Db, a: AccountInput): number {
  return db.run(
    'INSERT INTO accounts (name, kind, institution, currency, opening_balance_cents, opening_date, scope, color, note, liquid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [a.name.trim(), a.kind, a.institution ?? null, a.currency ?? 'EUR', a.opening_balance_cents ?? 0, a.opening_date ?? null, a.scope ?? 'casa', a.color ?? null, a.note?.trim() || null, liquidValue(a.liquid)],
  );
}

export function updateAccount(db: Db, id: number, a: AccountInput & { archived?: boolean }) {
  const prev = db.get<{ ob: number; od: string | null }>('SELECT opening_balance_cents AS ob, opening_date AS od FROM accounts WHERE id = ?', [id]);
  // saldo iniziale riscritto a mano: il vecchio punto fermo preso dal saldo scritto non vale più
  if (prev && (Number(prev.ob) !== (a.opening_balance_cents ?? 0) || prev.od !== (a.opening_date ?? null))) {
    db.run('DELETE FROM import_batches WHERE account_id = ? AND file_name = ? AND rows_total = 0', [id, OPENING_ANCHOR_FILE]);
  }
  db.run(
    `UPDATE accounts SET name = ?, kind = ?, institution = ?, currency = ?, opening_balance_cents = ?, opening_date = ?, archived = ?, scope = ?, color = ?, note = ?
      WHERE id = ?`,
    [a.name.trim(), a.kind, a.institution ?? null, a.currency ?? 'EUR', a.opening_balance_cents ?? 0, a.opening_date ?? null, a.archived ? 1 : 0, a.scope ?? 'casa', a.color ?? null, a.note?.trim() || null, id],
  );
  if (a.liquid !== undefined) db.run('UPDATE accounts SET liquid = ? WHERE id = ?', [liquidValue(a.liquid), id]);
}

export function deleteAccount(db: Db, id: number) {
  db.transaction(() => {
    // scollega prima eventuali giroconti verso altri conti
    db.run(
      `UPDATE transactions SET transfer_peer_id = NULL, is_transfer = 0
        WHERE transfer_peer_id IN (SELECT id FROM transactions WHERE account_id = ?)`,
      [id],
      false,
    );
    db.run('DELETE FROM accounts WHERE id = ?', [id], false);
  });
}

export function saveImportProfile(db: Db, accountId: number, profile: unknown) {
  db.run('UPDATE accounts SET import_profile = ? WHERE id = ?', [JSON.stringify(profile), accountId]);
}

// ---------- Categorie ----------

export function listCategories(db: Db): Category[] {
  return db.all<Category>('SELECT * FROM categories ORDER BY kind DESC, parent_id IS NOT NULL, name COLLATE NOCASE');
}

export interface CategoryOption {
  id: number;
  label: string;
  kind: 'uscita' | 'entrata';
}

/** Elenco piatto "Gruppo › Voce" per i menu a tendina. */
export function categoryOptions(cats: Category[]): CategoryOption[] {
  const byId = new Map(cats.map((c) => [c.id, c]));
  return cats
    .filter((c) => c.parent_id != null)
    .map((c) => ({ id: c.id, label: `${byId.get(c.parent_id!)?.name ?? ''} › ${c.name}`, kind: c.kind }))
    .sort((a, b) => (a.kind === b.kind ? a.label.localeCompare(b.label, 'it') : a.kind === 'entrata' ? -1 : 1));
}

export function createCategory(db: Db, name: string, parentId: number | null, kind: 'uscita' | 'entrata'): number {
  return db.run('INSERT INTO categories (name, parent_id, kind) VALUES (?, ?, ?)', [name.trim(), parentId, kind]);
}

export function renameCategory(db: Db, id: number, name: string) {
  db.run('UPDATE categories SET name = ? WHERE id = ?', [name.trim(), id]);
}

export function deleteCategory(db: Db, id: number) {
  db.run('DELETE FROM categories WHERE id = ?', [id]);
}

// ---------- Movimenti ----------

export interface TxRow extends Transaction {
  account_name: string;
  category_label: string | null;
  peer_account_name: string | null;
  att_count?: number;
  acc_scope?: string | null;
  cat_scope?: string | null;
  tag_names?: string | null;
  warranty_until?: string | null;
  split_count?: number; // parti in cui è stato diviso (scontrino su più categorie)
  shared_count?: number; // persone con cui è condiviso (spesa condivisa: quote degli altri)
}

export interface TxFilter {
  accountId?: number;
  /** più conti insieme (la striscia dei conti scelti) */
  accountIds?: number[];
  month?: string; // AAAA-MM
  /** dal giorno (compreso), AAAA-MM-GG */
  from?: string;
  categoryId?: number | 'nessuna';
  review?: boolean;
  /** parole cercate in descrizione, note, categoria ed etichette, oppure un importo (vedi searchTerms) */
  search?: string;
  tagId?: number;
  limit?: number;
  offset?: number;
}

const ACCENTS: [string, string][] = [['à', 'a'], ['á', 'a'], ['è', 'e'], ['é', 'e'], ['ì', 'i'], ['í', 'i'], ['ò', 'o'], ['ó', 'o'], ['ù', 'u'], ['ú', 'u']];

/** Espressione SQL senza accenti né maiuscole: LOWER di SQLite tratta solo le lettere semplici, quindi si tolgono anche À, È… */
const foldSql = (expr: string) =>
  ACCENTS.reduce((s, [from, to]) => `REPLACE(REPLACE(${s}, '${from}', '${to}'), '${from.toUpperCase()}', '${to}')`, `LOWER(${expr})`);

const foldText = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/**
 * Le parole di una ricerca: devono esserci tutte, in qualsiasi ordine. Una parola che è un numero vale anche
 * come importo, senza guardare il segno: "42" trova da 42,00 a 42,99, "42,5" da 42,50 a 42,59, "42,50" solo quello.
 */
export function searchTerms(search: string): { text: string; cents: [number, number] | null }[] {
  return search.replace(/€/g, ' ').trim().split(/\s+/).filter(Boolean).map((word) => {
    const m = /^[-+]?(\d{1,3}(?:\.\d{3})+|\d+)(?:[.,](\d{1,2}))?$/.exec(word);
    if (!m) return { text: foldText(word), cents: null };
    const decimals = m[2] ?? '';
    const from = Number(m[1].replace(/\./g, '')) * 100 + Number(decimals.padEnd(2, '0'));
    return { text: foldText(word), cents: [from, from + 10 ** (2 - decimals.length) - 1] };
  });
}

export function listTransactions(db: Db, f: TxFilter = {}): TxRow[] {
  const where: string[] = [];
  const params: Param[] = [];
  if (f.accountId) {
    where.push('t.account_id = ?');
    params.push(f.accountId);
  }
  if (f.accountIds?.length) {
    where.push(`t.account_id IN (${f.accountIds.map(() => '?').join(',')})`);
    params.push(...f.accountIds);
  }
  if (f.from) {
    where.push('t.date >= ?');
    params.push(f.from);
  }
  if (f.month) {
    where.push("substr(t.date, 1, 7) = ?");
    params.push(f.month);
  }
  if (f.categoryId === 'nessuna') where.push('t.category_id IS NULL AND t.is_transfer = 0');
  else if (f.categoryId) {
    where.push('(t.category_id = ? OR c.parent_id = ?)');
    params.push(f.categoryId, f.categoryId);
  }
  if (f.review) where.push('t.review IS NOT NULL');
  if (f.tagId) {
    where.push('EXISTS (SELECT 1 FROM tx_tags tt WHERE tt.tx_id = t.id AND tt.tag_id = ?)');
    params.push(f.tagId);
  }
  for (const term of searchTerms(f.search ?? '')) {
    const text = foldSql(`t.description || ' ' || COALESCE(t.notes, '') || ' ' || COALESCE(p.name, '') || ' ' || COALESCE(c.name, '') || ' ' ||
      COALESCE((SELECT group_concat(g.name, ' ') FROM tx_tags tt JOIN tags g ON g.id = tt.tag_id WHERE tt.tx_id = t.id), '')`);
    where.push(`(${text} LIKE ? ESCAPE '\\'${term.cents ? ' OR ABS(t.amount_cents) BETWEEN ? AND ?' : ''})`);
    params.push(`%${term.text.replace(/[\\%_]/g, '\\$&')}%`, ...(term.cents ?? []));
  }
  params.push(f.limit ?? 200, f.offset ?? 0);
  return db.all<TxRow>(
    `SELECT t.*, a.name AS account_name,
            CASE WHEN c.id IS NULL THEN NULL WHEN p.id IS NULL THEN c.name ELSE p.name || ' › ' || c.name END AS category_label,
            pa.name AS peer_account_name, a.scope AS acc_scope, c.scope AS cat_scope,
            (SELECT COUNT(*) FROM attachments x WHERE x.tx_id = t.id) AS att_count,
            (SELECT group_concat(g.name, ', ') FROM tx_tags tt JOIN tags g ON g.id = tt.tag_id WHERE tt.tx_id = t.id) AS tag_names,
            (SELECT COUNT(*) FROM transactions st WHERE st.split_of = t.id AND st.plan_ref IS NULL) AS split_count,
            (SELECT COUNT(*) FROM transactions st WHERE st.split_of = t.id AND st.plan_ref LIKE 'p:%:o') AS shared_count
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       LEFT JOIN categories c ON c.id = t.category_id
       LEFT JOIN categories p ON p.id = c.parent_id
       LEFT JOIN transactions pt ON pt.id = t.transfer_peer_id
       LEFT JOIN accounts pa ON pa.id = pt.account_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY t.date DESC, t.id DESC
      LIMIT ? OFFSET ?`,
    params,
  );
}

export interface ManualTxInput {
  account_id: number;
  date: string;
  amount_cents: number;
  description: string;
  category_id: number | null;
  notes?: string | null;
}

export function addTransaction(db: Db, t: ManualTxInput): number {
  if (!isIsoDate(t.date)) throw new Error('Data del movimento non valida.');
  return db.run(
    `INSERT INTO transactions (account_id, date, amount_cents, description, category_id, category_source, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [t.account_id, t.date, t.amount_cents, t.description.trim(), t.category_id, t.category_id ? 'manuale' : null, t.notes ?? null],
  );
}

export function updateTransaction(db: Db, id: number, t: Omit<ManualTxInput, 'account_id'>) {
  if (!isIsoDate(t.date)) throw new Error('Data del movimento non valida.');
  // movimento a buoni: importo e verso restano quelli dei buoni (quantità × valore)
  const locked = db.get<{ amount_cents: number }>('SELECT amount_cents FROM transactions WHERE id = ? AND vouchers IS NOT NULL', [id]);
  if (locked) t = { ...t, amount_cents: Number(locked.amount_cents) };
  db.run(
    `UPDATE transactions SET date = ?, amount_cents = ?, description = ?, category_id = ?,
            category_source = CASE WHEN ? IS NULL THEN NULL ELSE 'manuale' END, notes = ?, review = NULL
      WHERE id = ?`,
    [t.date, t.amount_cents, t.description.trim(), t.category_id, t.category_id, t.notes ?? null, id],
  );
}

export class MoveError extends Error {}

/**
 * Sposta un movimento su un altro conto (conto sbagliato): insieme alle sue parti (scontrino diviso,
 * quote della spesa condivisa), così il totale resta unito. Il saldo dei due conti cambia come se
 * il movimento fosse stato scritto subito sul conto giusto. Eccezione, come per l'import (1.4.2):
 * un movimento importato da un file, più vecchio del saldo fissato di un conto, è già dentro quel
 * saldo e lì resta solo nello storico; il saldo fissato non cambia.
 * Restituisce quanti movimenti ha spostato e se il saldo di qualche conto è rimasto fermo.
 */
export function moveTransaction(db: Db, id: number, toAccount: number): { moved: number; history: boolean } {
  const tx = db.get<{ id: number; account_id: number; split_of: number | null }>('SELECT id, account_id, split_of FROM transactions WHERE id = ?', [id]);
  if (!tx) throw new MoveError('Movimento non trovato.');
  if (db.get('SELECT 1 AS x FROM transactions WHERE id = ? AND vouchers IS NOT NULL', [id])) throw new MoveError('Un movimento a buoni non si sposta: eliminalo e rifallo sull’altro conto.');
  const rootId = tx.split_of ?? tx.id;
  const group = db.all<{ id: number; account_id: number; date: string; amount_cents: number; imported: number; peer_account: number | null }>(
    `SELECT t.id, t.account_id, t.date, t.amount_cents, (t.import_batch_id IS NOT NULL) AS imported,
            (SELECT p.account_id FROM transactions p WHERE p.id = t.transfer_peer_id) AS peer_account
       FROM transactions t WHERE t.id = ? OR t.split_of = ?`,
    [rootId, rootId],
  );
  const from = group.find((g) => g.id === rootId)?.account_id ?? tx.account_id;
  if (from === toAccount) return { moved: 0, history: false };
  const src = getAccount(db, from);
  const dst = getAccount(db, toAccount);
  if (!dst) throw new MoveError('Conto non trovato.');
  if (src && src.currency !== dst.currency) throw new MoveError(`${dst.name} è in ${dst.currency}: si può spostare solo su un conto in ${src.currency}.`);
  if (group.some((g) => g.peer_account === toAccount)) throw new MoveError(`È un giroconto con ${dst.name}: non può stare sullo stesso conto.`);
  return db.transaction(() => {
    let history = false;
    // saldo fissato: i movimenti importati più vecchi restano fuori dal saldo di entrambi i conti
    for (const [acc, sign] of [[from, 1], [toAccount, -1]] as const) {
      const at = anchorDate(db, acc);
      const old = at ? group.filter((g) => Number(g.imported) && g.date <= at) : [];
      if (!old.length) continue;
      if (openingAnchor(db, acc)) pinOpening(db, acc);
      const cents = old.reduce((s, g) => s + Number(g.amount_cents), 0);
      if (cents) db.run('UPDATE accounts SET opening_balance_cents = opening_balance_cents + ? WHERE id = ?', [sign * cents, acc], false);
      history = true;
    }
    try {
      db.run(`UPDATE transactions SET account_id = ? WHERE id IN (${group.map(() => '?').join(',')})`, [toAccount, ...group.map((g) => g.id)], false);
    } catch {
      throw new MoveError(`Su ${dst.name} c'è già lo stesso movimento importato dalla banca.`);
    }
    // l'impronta della banca resta legata al conto del file: reimportandolo, il movimento non ricompare lì.
    // Solo il primo spostamento conta (il conto del file); tornando su quel conto il segno si toglie.
    const ids = group.map((g) => g.id);
    const marks = `(${ids.map(() => '?').join(',')})`;
    const marked = new Set(db.all<{ tx_id: number }>(`SELECT tx_id FROM moved_imports WHERE tx_id IN ${marks}`, ids).map((r) => Number(r.tx_id)));
    db.run(`DELETE FROM moved_imports WHERE account_id = ? AND tx_id IN ${marks}`, [toAccount, ...ids], false);
    for (const g of group) {
      if (marked.has(g.id)) continue;
      db.run(
        'INSERT OR REPLACE INTO moved_imports (account_id, import_hash, tx_id) SELECT ?, import_hash, id FROM transactions WHERE id = ? AND import_hash IS NOT NULL',
        [from, g.id],
        false,
      );
    }
    return { moved: group.length, history };
  });
}

export function setCategory(db: Db, id: number, categoryId: number | null) {
  db.run("UPDATE transactions SET category_id = ?, category_source = CASE WHEN ? IS NULL THEN NULL ELSE 'manuale' END, review = NULL WHERE id = ?", [
    categoryId,
    categoryId,
    id,
  ]);
}

export function deleteTransaction(db: Db, id: number) {
  db.transaction(() => {
    db.run('UPDATE transactions SET transfer_peer_id = NULL, is_transfer = 0 WHERE transfer_peer_id = ?', [id], false);
    db.run('DELETE FROM transactions WHERE id = ?', [id], false);
  });
}

export function linkTransfer(db: Db, outId: number, inId: number) {
  db.transaction(() => {
    db.run('UPDATE transactions SET transfer_peer_id = ?, is_transfer = 1, category_id = NULL, category_source = NULL WHERE id = ?', [inId, outId], false);
    db.run('UPDATE transactions SET transfer_peer_id = ?, is_transfer = 1, category_id = NULL, category_source = NULL WHERE id = ?', [outId, inId], false);
  });
}

export class TransferError extends Error {}
export const VOUCHER_TRANSFER_MSG = 'I buoni pasto non si spostano con un giroconto: sul conto dei buoni usa «Spendo buoni» o «Mi arrivano buoni».';

/**
 * Giroconto scritto a mano tra due conti propri: un'uscita sul primo e un'entrata sul secondo,
 * collegate tra loro. Non conta né come spesa né come entrata. Stessa valuta, importo positivo.
 * Restituisce gli id [uscita, entrata].
 */
export function addTransfer(db: Db, t: { from: number; to: number; amount_cents: number; date: string; description?: string; notes?: string | null; tag_ids?: number[] }): [number, number] {
  if (t.from === t.to) throw new TransferError('Scegli due conti diversi.');
  if (!Number.isInteger(t.amount_cents) || t.amount_cents <= 0) throw new TransferError('Importo non valido (es. 50,00).');
  if (!isIsoDate(t.date)) throw new TransferError('Data del giroconto non valida.');
  const a = getAccount(db, t.from);
  const b = getAccount(db, t.to);
  if (!a || !b) throw new TransferError('Conto non trovato.');
  if (a.currency !== b.currency) throw new TransferError(`I due conti hanno valute diverse (${a.currency} e ${b.currency}): scrivi due movimenti separati.`);
  // buoni pasto: si contano in buoni interi, un giroconto in € li scombinerebbe (e non si girano in banca)
  if (a.voucher === 'pasto' || b.voucher === 'pasto') throw new TransferError(VOUCHER_TRANSFER_MSG);
  const desc = t.description?.trim() || 'Giroconto';
  return db.transaction(() => {
    const outId = addTransaction(db, { account_id: a.id, date: t.date, amount_cents: -t.amount_cents, description: desc, category_id: null, notes: t.notes ?? null });
    const inId = addTransaction(db, { account_id: b.id, date: t.date, amount_cents: t.amount_cents, description: desc, category_id: null, notes: t.notes ?? null });
    linkTransfer(db, outId, inId);
    // etichette su tutte e due le metà: il giroconto si ritrova sia dal lato uscita sia dal lato entrata
    for (const tag of new Set(t.tag_ids ?? [])) {
      db.run('INSERT INTO tx_tags (tx_id, tag_id) VALUES (?, ?)', [outId, tag], false);
      db.run('INSERT INTO tx_tags (tx_id, tag_id) VALUES (?, ?)', [inId, tag], false);
    }
    return [outId, inId] as [number, number];
  });
}

/**
 * Segna un movimento come giroconto. Se sull'altro conto c'è già l'altra metà (segnata anch'essa
 * giroconto, importo opposto, entro 3 giorni) le due metà si collegano; altrimenti resta un
 * giroconto verso un conto non registrato, finché non si segna anche l'altra metà.
 */
export function markTransfer(db: Db, id: number, isTransfer: boolean) {
  db.transaction(() => {
    db.run('UPDATE transactions SET is_transfer = ?, category_id = CASE WHEN ? = 1 THEN NULL ELSE category_id END WHERE id = ?', [
      isTransfer ? 1 : 0,
      isTransfer ? 1 : 0,
      id,
    ], false);
    if (isTransfer) pairLooseTransfers(db, [id]);
  });
}

/**
 * Collega tra loro le metà di giroconto scritte a mano una per una (segnate giroconto ma senza
 * controparte): importi opposti identici, conti diversi, date distanti al massimo 3 giorni.
 * A parità vince la data più vicina, poi il movimento scritto subito prima o dopo.
 * Le etichette messe su una metà passano anche all'altra. Con ids considera solo quei movimenti.
 * Restituisce quante coppie ha collegato.
 */
export function pairLooseTransfers(db: Db, ids?: number[]): number {
  const loose = db.all<{ id: number; account_id: number; date: string; amount_cents: number }>(
    `SELECT id, account_id, date, amount_cents FROM transactions
      WHERE is_transfer = 1 AND transfer_peer_id IS NULL AND plan_ref IS NULL AND vouchers IS NULL AND amount_cents <> 0
      ORDER BY id`,
  );
  const only = ids ? new Set(ids) : null;
  const used = new Set<number>();
  let n = 0;
  db.transaction(() => {
    for (const a of loose) {
      if (used.has(a.id) || (only && !only.has(a.id))) continue;
      let best: (typeof loose)[number] | undefined;
      let bestKey = [Infinity, Infinity];
      for (const b of loose) {
        if (b.id === a.id || used.has(b.id)) continue;
        if (b.account_id === a.account_id || b.amount_cents !== -a.amount_cents) continue;
        const gap = Math.abs(daysBetween(a.date, b.date));
        if (gap > 3) continue;
        const key = [gap, Math.abs(b.id - a.id)];
        if (key[0] < bestKey[0] || (key[0] === bestKey[0] && key[1] < bestKey[1])) {
          best = b;
          bestKey = key;
        }
      }
      if (!best) continue;
      used.add(a.id);
      used.add(best.id);
      const [outId, inId] = a.amount_cents < 0 ? [a.id, best.id] : [best.id, a.id];
      linkTransfer(db, outId, inId);
      db.run('INSERT OR IGNORE INTO tx_tags (tx_id, tag_id) SELECT ?, tag_id FROM tx_tags WHERE tx_id = ?', [outId, inId], false);
      db.run('INSERT OR IGNORE INTO tx_tags (tx_id, tag_id) SELECT ?, tag_id FROM tx_tags WHERE tx_id = ?', [inId, outId], false);
      n++;
    }
  });
  return n;
}

export function unlinkTransfer(db: Db, id: number) {
  db.transaction(() => {
    const peer = db.get<{ transfer_peer_id: number | null }>('SELECT transfer_peer_id FROM transactions WHERE id = ?', [id]);
    db.run('UPDATE transactions SET transfer_peer_id = NULL, is_transfer = 0 WHERE id = ?', [id], false);
    if (peer?.transfer_peer_id) db.run('UPDATE transactions SET transfer_peer_id = NULL, is_transfer = 0 WHERE id = ?', [peer.transfer_peer_id], false);
  });
}

// ---------- Regole e storico ----------

export function listRules(db: Db): (Rule & { category_label: string | null; account_name: string | null })[] {
  return db.all(
    `SELECT r.*, CASE WHEN p.id IS NULL THEN c.name ELSE p.name || ' › ' || c.name END AS category_label, a.name AS account_name
       FROM rules r
       LEFT JOIN categories c ON c.id = r.category_id
       LEFT JOIN categories p ON p.id = c.parent_id
       LEFT JOIN accounts a ON a.id = r.account_id
      ORDER BY r.priority, r.id`,
  );
}

export interface RuleInputData {
  priority?: number;
  match_type: MatchType;
  pattern: string;
  direction?: Direction;
  amount_min_cents?: number | null;
  amount_max_cents?: number | null;
  account_id?: number | null;
  category_id: number | null;
  mark_transfer?: boolean;
}

export function createRule(db: Db, r: RuleInputData): number {
  if (!r.pattern.trim()) throw new Error('Il testo da cercare è obbligatorio');
  if (!r.category_id && !r.mark_transfer) throw new Error('Scegli una categoria o segna come giroconto');
  return db.run(
    `INSERT INTO rules (priority, match_type, pattern, direction, amount_min_cents, amount_max_cents, account_id, category_id, mark_transfer)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      r.priority ?? 100,
      r.match_type,
      r.pattern.trim(),
      r.direction ?? 'tutti',
      r.amount_min_cents ?? null,
      r.amount_max_cents ?? null,
      r.account_id ?? null,
      r.mark_transfer ? null : r.category_id,
      r.mark_transfer ? 1 : 0,
    ],
  );
}

export function toggleRule(db: Db, id: number, enabled: boolean) {
  db.run('UPDATE rules SET enabled = ? WHERE id = ?', [enabled ? 1 : 0, id]);
}

export function deleteRule(db: Db, id: number) {
  db.run('DELETE FROM rules WHERE id = ?', [id]);
}

/** Storico appreso: solo le scelte dell'utente (manuali o da sue regole), mai i suggerimenti automatici. */
export function loadHistory(db: Db): HistoryEntry[] {
  const rows = db.all<{ description: string; category_id: number; sign: number; amount_cents: number }>(
    `SELECT description, category_id, amount_cents, CASE WHEN amount_cents < 0 THEN -1 ELSE 1 END AS sign
       FROM transactions WHERE category_id IS NOT NULL AND category_source IN ('manuale', 'regola')
        -- un negozio pagato con i buoni resta una spesa normale quando lo si paga in euro
        AND vouchers IS NULL`,
  );
  const map = new Map<string, HistoryEntry>();
  for (const r of rows) {
    const merchant = merchantKey(r.description);
    if (!merchant) continue;
    const k = `${merchant}|${r.sign}|${r.category_id}|${r.amount_cents}`;
    const e = map.get(k);
    if (e) e.n++;
    else map.set(k, { merchant, category_id: r.category_id, sign: r.sign, amount_cents: r.amount_cents, n: 1 });
  }
  return [...map.values()];
}

/** Movimento verso/da se stessi (es. Revolut "To Mario Rossi", "Pagamento da ROSSI MARIO"): è un giroconto. */
export function isSelfTransfer(description: string, owner: string): boolean {
  const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const parts = norm(owner).split(' ').filter((w) => w.length >= 2);
  if (parts.length < 2) return false;
  const words = new Set(norm(description).split(' '));
  return parts.every((p) => words.has(p));
}

/**
 * Ricariche da una propria carta (Revolut: "Ricarica di Google Pay con *1234", in inglese
 * "Google Pay top-up by *1234"): soldi propri che entrano, non un'entrata.
 */
const OWN_TOPUP = /^(ricarica (di|da) (google pay|apple pay|carta)\b|((google|apple) pay )?top-?up by \*\d{4}\b)/i;

function selfTransferCheck(db: Db): (d: string) => boolean {
  const owner = db.getMeta('owner_name') ?? '';
  return (d) => OWN_TOPUP.test(d.trim()) || (!!owner && isSelfTransfer(d, owner));
}

/** Collega il dizionario di partenza alle categorie del database, scegliendo quella col segno giusto. */
export function dictionaryResolver(db: Db): DictionaryResolver {
  const byLabel = new Map(categoryOptions(listCategories(db)).map((o) => [o.label, o]));
  return (description, amount) => {
    if (!amount) return null;
    const kind = amount < 0 ? 'uscita' : 'entrata';
    for (const label of dictionaryMatches(description)) {
      const o = byLabel.get(label);
      if (o && o.kind === kind) return o.id;
    }
    return null;
  };
}

/**
 * Dopo una scelta manuale, propone la stessa categoria ai movimenti dello stesso esercente
 * (stesso segno) ancora senza categoria o categorizzati solo in automatico. Restituisce quanti.
 */
export function applyToSimilar(db: Db, id: number): number {
  const tx = db.get<Transaction>('SELECT * FROM transactions WHERE id = ?', [id]);
  if (!tx || tx.category_id == null || tx.is_transfer) return 0;
  const key = merchantKey(tx.description);
  if (!key) return 0;
  const others = db.all<Transaction>(
    `SELECT * FROM transactions
      WHERE id <> ? AND is_transfer = 0 AND (amount_cents < 0) = (? < 0)
        AND (category_id IS NULL OR (category_source IN ('dizionario', 'storico') AND category_id <> ?))`,
    [id, tx.amount_cents, tx.category_id],
  );
  let n = 0;
  db.transaction(() => {
    for (const o of others) {
      if (merchantKey(o.description) !== key) continue;
      db.run("UPDATE transactions SET category_id = ?, category_source = 'storico' WHERE id = ?", [tx.category_id, o.id], false);
      n++;
    }
  });
  return n;
}

/** Riapplica regole e storico ai movimenti senza categoria. Restituisce quanti ne ha categorizzati. */
export function categorizeUncategorized(db: Db): number {
  const rules = db.all<Rule>('SELECT * FROM rules');
  const history = loadHistory(db);
  const dict = dictionaryResolver(db);
  const self = selfTransferCheck(db);
  const txs = db.all<Transaction>('SELECT * FROM transactions WHERE category_id IS NULL AND is_transfer = 0');
  let n = 0;
  db.transaction(() => {
    for (const t of txs) {
      const c = self(t.description) ? { category_id: null, source: null, mark_transfer: true } : categorize(rules, history, t, dict);
      if (c.mark_transfer) {
        db.run('UPDATE transactions SET is_transfer = 1 WHERE id = ?', [t.id], false);
        n++;
      } else if (c.category_id) {
        db.run('UPDATE transactions SET category_id = ?, category_source = ? WHERE id = ?', [c.category_id, c.source, t.id], false);
        n++;
      }
    }
    pairLooseTransfers(db);
  });
  return n;
}

// ---------- Import ----------

export interface ImportSummary {
  total: number;
  inserted: number;
  duplicates: number;
  /** Righe già presenti perché il movimento era stato spostato su un altro conto (comprese in duplicates). */
  moved?: number;
  categorized: number;
  transfers: number;
  batchId: number;
  /**
   * Se il file riporta il saldo: saldo del file, saldo calcolato dall'app prima della correzione e
   * correzione applicata al saldo iniziale. Se nel conto c'è un saldo di file più recente, il conto
   * resta allineato a quello (aligned_to) e after_cents dice quanto risulta alla data di questo file.
   */
  balance?: { date: string; file_cents: number; app_cents: number; adjusted_cents: number; after_cents: number; aligned_to: string } | null;
  /** Movimenti importati con data non successiva al saldo fissato del conto: vanno nello storico, il saldo di oggi non cambia. */
  older?: { count: number; date: string } | null;
}

/**
 * Il saldo vero del conto a una data (es. letto oggi nell'app della banca). Resta come punto fermo:
 * il conto si allinea a questo saldo, anche dopo import di file più vecchi.
 * Restituisce la correzione applicata al saldo iniziale.
 */
/**
 * Data di un saldo fissato (estratto o scritto a mano) più recente di `date`, se c'è.
 * Vale sempre il più recente: un saldo scritto per un giorno più vecchio non cambierebbe niente.
 */
export function newerFixedBalance(db: Db, accountId: number, date: string): string | null {
  const d = db.get<{ d: string | null }>('SELECT MAX(balance_date) AS d FROM import_batches WHERE account_id = ?', [accountId])?.d ?? null;
  return d && d > date ? d : null;
}

export function setBalanceOn(db: Db, accountId: number, date: string, balanceCents: number): number {
  return db.transaction(() => {
    const batchId = db.run(
      `INSERT INTO import_batches (account_id, file_name, rows_total, rows_new, rows_duplicate, balance_date, balance_file_cents)
       VALUES (?, 'Saldo inserito a mano', 0, 0, 0, ?, ?)`,
      [accountId, date, balanceCents],
      false,
    );
    const r = realignBalance(db, accountId);
    const adj = r?.adjusted_cents ?? 0;
    if (adj) db.run('UPDATE import_batches SET balance_adjust_cents = ? WHERE id = ?', [adj, batchId], false);
    return adj;
  });
}

/**
 * Allinea il saldo iniziale del conto al saldo del file importato più recente (per data del saldo),
 * così l'ordine in cui si importano i file non conta. Restituisce la correzione applicata.
 */
export function realignBalance(db: Db, accountId: number): { date: string; adjusted_cents: number } | null {
  const a = db.get<{ d: string; c: number }>(
    'SELECT balance_date AS d, balance_file_cents AS c FROM import_batches WHERE account_id = ? AND balance_date IS NOT NULL ORDER BY balance_date DESC, id DESC LIMIT 1',
    [accountId],
  );
  if (!a) return null;
  const diff = Number(a.c) - balanceAt(db, accountId, a.d);
  if (diff !== 0) db.run('UPDATE accounts SET opening_balance_cents = opening_balance_cents + ? WHERE id = ?', [diff, accountId], false);
  return { date: a.d, adjusted_cents: diff };
}

/** Nome del punto fermo creato dal saldo scritto nel conto (configurazione guidata o scheda del conto). */
export const OPENING_ANCHOR_FILE = 'Saldo inserito nel conto';

/**
 * Il saldo scritto nel conto con la sua data è un punto fermo: i movimenti più vecchi ci sono già
 * dentro, quindi importarli dopo non deve cambiare il saldo di oggi.
 * Se il saldo è stato scritto quel giorno stesso (configurazione guidata), vale a fine giornata e
 * comprende i movimenti di quel giorno; se è di una data passata, vale a inizio giornata
 * ("saldo prima del primo movimento"). Serve solo finché il conto non ha altri saldi fissati
 * (file con saldo, "Allinea al saldo della banca").
 */
export function openingAnchor(db: Db, accountId: number): { date: string; balance_cents: number; older: number } | null {
  const a = db.get<{ ob: number; od: string | null; created: string }>(
    'SELECT opening_balance_cents AS ob, opening_date AS od, created_at AS created FROM accounts WHERE id = ?',
    [accountId],
  );
  if (!a?.od) return null;
  if (db.get('SELECT 1 AS x FROM import_batches WHERE account_id = ? AND balance_date IS NOT NULL LIMIT 1', [accountId])) return null;
  const date = a.od >= String(a.created).slice(0, 10) ? a.od : addDays(a.od, -1);
  // senza altri punti fermi il saldo iniziale è ancora quello scritto: valeva il giorno indicato,
  // più i movimenti di quel giorno già presenti se vale a fine giornata
  const r = db.get<{ same: number; older: number }>(
    `SELECT COALESCE(SUM(CASE WHEN date >= ? AND date <= ? THEN amount_cents END), 0) AS same,
            COUNT(CASE WHEN date < ? THEN 1 END) AS older
       FROM transactions WHERE account_id = ?`,
    [a.od, date, a.od, accountId],
  );
  return { date, balance_cents: Number(a.ob) + Number(r?.same ?? 0), older: Number(r?.older ?? 0) };
}

/**
 * Fissa il saldo scritto nel conto come punto fermo (se serve) e riallinea il conto: i movimenti
 * precedenti restano nello storico ma non cambiano il saldo. Si annulla come un import.
 * Restituisce la correzione applicata al saldo iniziale, o null se non c'era niente da fissare.
 */
export function fixOpeningAnchor(db: Db, accountId: number): { date: string; adjusted_cents: number } | null {
  return db.transaction(() => pinOpening(db, accountId));
}

function pinOpening(db: Db, accountId: number): { date: string; adjusted_cents: number } | null {
  const o = openingAnchor(db, accountId);
  if (!o) return null;
  const batchId = db.run(
    `INSERT INTO import_batches (account_id, file_name, rows_total, rows_new, rows_duplicate, balance_date, balance_file_cents)
     VALUES (?, ?, 0, 0, 0, ?, ?)`,
    [accountId, OPENING_ANCHOR_FILE, o.date, o.balance_cents],
    false,
  );
  const r = realignBalance(db, accountId)!;
  if (r.adjusted_cents) db.run('UPDATE import_batches SET balance_adjust_cents = ? WHERE id = ?', [r.adjusted_cents, batchId], false);
  return { date: o.date, adjusted_cents: r.adjusted_cents };
}

/** Data del saldo fissato più recente del conto (file, saldo della banca o saldo scritto nel conto). */
export function anchorDate(db: Db, accountId: number): string | null {
  const r = db.get<{ d: string | null }>('SELECT MAX(balance_date) AS d FROM import_batches WHERE account_id = ?', [accountId]);
  return r?.d ?? openingAnchor(db, accountId)?.date ?? null;
}

/** Saldo del conto calcolato dall'app a una certa data (compresa). */
export function balanceAt(db: Db, accountId: number, date: string): number {
  const r = db.get<{ b: number }>(
    `SELECT a.opening_balance_cents + COALESCE((SELECT SUM(amount_cents) FROM transactions WHERE account_id = a.id AND date <= ?), 0) AS b
       FROM accounts a WHERE a.id = ?`,
    [date, accountId],
  );
  return Number(r?.b ?? 0);
}

export function importRows(
  db: Db,
  accountId: number,
  rows: ParsedRow[],
  fileName: string,
  endBalance?: { date: string; balance_cents: number } | null,
): ImportSummary {
  const rules = db.all<Rule>('SELECT * FROM rules');
  const history = loadHistory(db);
  const dict = dictionaryResolver(db);
  const self = selfTransferCheck(db);
  return db.transaction(() => {
    // movimenti più vecchi del saldo scritto nel conto: quel saldo diventa il punto fermo prima di inserirli
    const opening = openingAnchor(db, accountId);
    const firstNew = rows.reduce<string | null>((m, r) => (m == null || r.date < m ? r.date : m), null);
    if (opening && firstNew != null && firstNew <= opening.date) pinOpening(db, accountId);
    const batchId = db.run(
      'INSERT INTO import_batches (account_id, file_name, rows_total, rows_new, rows_duplicate) VALUES (?, ?, ?, 0, 0)',
      [accountId, fileName, rows.length],
      false,
    );
    const newIds: number[] = [];
    let categorized = 0;
    // movimenti di questo file che erano stati spostati su un altro conto: già presenti, non si rimettono qui
    const moved = new Set(db.all<{ h: string }>('SELECT import_hash AS h FROM moved_imports WHERE account_id = ?', [accountId]).map((m) => m.h));
    let movedCount = 0;
    for (const r of rows) {
      if (moved.has(r.import_hash)) {
        movedCount++;
        continue;
      }
      const c = r.transfer || self(r.description)
        ? { category_id: null, source: null, mark_transfer: true }
        : categorize(rules, history, { description: r.description, amount_cents: r.amount_cents, account_id: accountId }, dict);
      const id = db.run(
        `INSERT OR IGNORE INTO transactions
           (account_id, date, amount_cents, description, category_id, category_source, is_transfer, import_hash, import_batch_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [accountId, r.date, r.amount_cents, r.description, c.mark_transfer ? null : c.category_id, c.mark_transfer ? null : (c.source as CategorySource | null), c.mark_transfer ? 1 : 0, r.import_hash, batchId],
        false,
      );
      if (db.changes() > 0) {
        newIds.push(id);
        if (c.category_id || c.mark_transfer) categorized++;
      }
    }
    const transfers = detectTransfers(db, newIds);
    markReview(db, newIds, batchId, new Set(rows.map((r) => r.import_hash)));
    db.run('UPDATE import_batches SET rows_new = ?, rows_duplicate = ? WHERE id = ?', [newIds.length, rows.length - newIds.length, batchId], false);
    // Se il file riporta il saldo, il saldo del conto deve coincidere: la differenza è il saldo
    // di partenza (movimenti precedenti al file), quindi si corregge il saldo iniziale del conto.
    let balance: ImportSummary['balance'] = null;
    if (endBalance) {
      const app = balanceAt(db, accountId, endBalance.date);
      db.run('UPDATE import_batches SET balance_date = ?, balance_file_cents = ? WHERE id = ?', [endBalance.date, endBalance.balance_cents, batchId], false);
      const r = realignBalance(db, accountId)!;
      if (r.adjusted_cents !== 0) db.run('UPDATE import_batches SET balance_adjust_cents = ? WHERE id = ?', [r.adjusted_cents, batchId], false);
      balance = {
        date: endBalance.date,
        file_cents: endBalance.balance_cents,
        app_cents: app,
        adjusted_cents: r.adjusted_cents,
        after_cents: balanceAt(db, accountId, endBalance.date),
        aligned_to: r.date,
      };
    } else if (newIds.length) {
      // movimenti senza saldo (es. un file più vecchio): il saldo più recente già noto resta quello giusto
      const r = realignBalance(db, accountId);
      if (r && r.adjusted_cents !== 0) db.run('UPDATE import_batches SET balance_adjust_cents = ? WHERE id = ?', [r.adjusted_cents, batchId], false);
    }
    // movimenti nuovi non più recenti del saldo fissato (che non è il saldo di questo file): solo storico
    let older: ImportSummary['older'] = null;
    const fixed = db.get<{ d: string | null }>('SELECT MAX(balance_date) AS d FROM import_batches WHERE account_id = ? AND id <> ?', [accountId, batchId])?.d ?? null;
    if (fixed && newIds.length && !(endBalance && endBalance.date >= fixed)) {
      const n = db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM transactions WHERE id IN (${newIds.map(() => '?').join(',')}) AND date <= ?`, [...newIds, fixed]);
      if (n?.n) older = { count: Number(n.n), date: fixed };
    }
    return { total: rows.length, inserted: newIds.length, duplicates: rows.length - newIds.length, moved: movedCount, categorized, transfers, batchId, balance, older };
  });
}

export interface ImportPreview {
  total: number;
  /** righe che entreranno come movimenti nuovi */
  inserted: number;
  /** righe già importate (stessa impronta della banca), saltate */
  already: number;
  /** righe saltate perché il movimento era stato spostato su un altro conto */
  moved: number;
  /** righe nuove che sembrano lo stesso movimento di uno già presente (a mano o da un altro file) */
  duplicates: number;
  /** di questi, quanti si possono unire con un tocco (vedi safeDuplicates) */
  safeDuplicates: number;
  /** righe riconosciute e unite da sole a movimenti già presenti (vedi autoMerge.ts) */
  merged: number;
  /** abbinamenti su cui l'app chiede conferma */
  doubts: number;
  /** voci scritte a mano che lasciano il posto a quelle della banca (null = scelta spenta) */
  replaced: ReplaceResult | null;
  /** righe nuove che vanno solo nello storico (più vecchie del saldo fissato) */
  older: number;
  balanceBefore: number;
  balanceAfter: number;
  /** saldo del file, se c'è, con la data */
  fileBalance: { date: string; cents: number } | null;
}

/** Saldo del conto come lo mostra l'app (tutti i movimenti). */
function accountBalance(db: Db, accountId: number): number {
  const r = db.get<{ b: number }>(
    'SELECT a.opening_balance_cents + COALESCE((SELECT SUM(amount_cents) FROM transactions WHERE account_id = a.id), 0) AS b FROM accounts a WHERE a.id = ?',
    [accountId],
  );
  return Number(r?.b ?? 0);
}

/**
 * Anteprima esatta di un import: lo esegue davvero e poi lo annulla, così i numeri sono quelli che
 * si avranno confermando (doppioni, righe solo nello storico, saldo prima e dopo).
 */
export function previewImport(
  db: Db,
  accountId: number,
  rows: ParsedRow[],
  endBalance?: { date: string; balance_cents: number } | null,
  replace = false,
): ImportPreview {
  const before = accountBalance(db, accountId);
  return db.dryRun(() => {
    const { summary: s, auto, replaced } = runBankImport(db, accountId, rows, 'anteprima', endBalance, replace);
    const dup = db.get<{ n: number }>("SELECT COUNT(*) AS n FROM transactions WHERE import_batch_id = ? AND review = 'doppione'", [s.batchId])?.n ?? 0;
    return {
      total: s.total,
      inserted: s.inserted,
      already: s.duplicates - (s.moved ?? 0),
      moved: s.moved ?? 0,
      duplicates: Number(dup),
      safeDuplicates: dup ? safeDuplicates(db, s.batchId).length : 0,
      merged: auto.merged,
      doubts: auto.doubts,
      replaced,
      older: s.older?.count ?? 0,
      balanceBefore: before,
      balanceAfter: accountBalance(db, accountId),
      fileBalance: endBalance ? { date: endBalance.date, cents: endBalance.balance_cents } : null,
    };
  });
}

// Un giroconto verso sé stessi riconosciuto dal nome ma senza l'altra metà resta abbinabile.
const PAIRED = 'CASE WHEN transfer_peer_id IS NOT NULL OR plan_ref IS NOT NULL THEN 1 ELSE 0 END';

/** Cerca giroconti tra i movimenti indicati e quelli degli altri conti nelle date vicine. */
export function detectTransfers(db: Db, ids: number[]): number {
  if (!ids.length) return 0;
  const placeholders = ids.map(() => '?').join(',');
  const fresh = db.all<TransferCandidate>(
    `SELECT id, account_id, date, amount_cents, description, ${PAIRED} AS is_transfer FROM transactions WHERE id IN (${placeholders})`,
    ids,
  );
  const minDate = fresh.reduce((m, t) => (t.date < m ? t.date : m), fresh[0].date);
  const maxDate = fresh.reduce((m, t) => (t.date > m ? t.date : m), fresh[0].date);
  const pool = db.all<TransferCandidate>(
    `SELECT id, account_id, date, amount_cents, description, 0 AS is_transfer FROM transactions
      WHERE date BETWEEN ? AND ? AND transfer_peer_id IS NULL AND plan_ref IS NULL AND vouchers IS NULL`,
    [addDays(minDate, -3), addDays(maxDate, 3)],
  );
  const pairs = findTransferPairs(fresh, pool);
  for (const [outId, inId] of pairs) {
    db.run('UPDATE transactions SET transfer_peer_id = ?, is_transfer = 1, category_id = NULL, category_source = NULL WHERE id = ?', [inId, outId], false);
    db.run('UPDATE transactions SET transfer_peer_id = ?, is_transfer = 1, category_id = NULL, category_source = NULL WHERE id = ?', [outId, inId], false);
  }
  return pairs.length;
}

export function listImportBatches(db: Db) {
  return db.all<{ id: number; account_name: string; file_name: string; imported_at: string; rows_total: number; rows_new: number; rows_duplicate: number }>(
    `SELECT b.*, a.name AS account_name FROM import_batches b JOIN accounts a ON a.id = b.account_id ORDER BY b.id DESC LIMIT 300`,
  );
}

/** Annulla un import: cancella i movimenti che ha aggiunto. */
export function undoImport(db: Db, batchId: number) {
  db.transaction(() => {
    // i movimenti scritti a mano e uniti alle righe del file tornano com'erano
    undoAllMerges(db, batchId);
    restoreAllSetAside(db, batchId);
    // il saldo iniziale corretto con il saldo del file torna com'era
    const b = db.get<{ account_id: number; adj: number }>('SELECT account_id, balance_adjust_cents AS adj FROM import_batches WHERE id = ?', [batchId]);
    if (b?.adj) db.run('UPDATE accounts SET opening_balance_cents = opening_balance_cents - ? WHERE id = ?', [b.adj, b.account_id], false);
    db.run(
      `UPDATE transactions SET transfer_peer_id = NULL, is_transfer = 0
        WHERE transfer_peer_id IN (SELECT id FROM transactions WHERE import_batch_id = ?)`,
      [batchId],
      false,
    );
    db.run('DELETE FROM transactions WHERE import_batch_id = ?', [batchId], false);
    db.run('DELETE FROM import_batches WHERE id = ?', [batchId], false);
    // se resta il saldo di un altro file, il conto torna allineato a quello
    if (b) realignBalance(db, b.account_id);
  });
}

/** Aggiornamenti una tantum dei dati esistenti (es. applicare il dizionario a movimenti già importati). */
const DATA_VERSION = '7';
export function upgradeData(db: Db): boolean {
  const from = Number(db.getMeta('data_version') ?? 0);
  if (from >= Number(DATA_VERSION)) return false;
  if (from < 2) categorizeUncategorized(db);
  if (from < 3) db.transaction(() => fixBusinessLoanCategory(db));
  if (from < 4) db.transaction(() => addCatalogCategories(db));
  // v5 (1.8.0): l'aiuto AI è stato tolto; la chiave API salvata non deve restare nell'archivio né nei backup futuri
  if (from < 5) db.run("DELETE FROM meta WHERE key = 'ai_settings'", [], false);
  // v6 (1.14): categorie "Spese con buoni › Buoni pasto / Welfare" anche negli archivi già esistenti
  if (from < 6 && from >= 4) db.transaction(() => addCatalogCategories(db));
  // v7 (1.15.1): le metà di giroconto segnate a mano una per una non erano collegate tra loro
  if (from < 7) pairLooseTransfers(db);
  db.setMeta('data_version', DATA_VERSION);
  return true;
}

/** v4: aggiunge le voci del catalogo esteso che mancano (per nome; i gruppi mancanti si creano). */
export function addCatalogCategories(db: Db): number {
  let added = 0;
  for (const g of EXTRA_CATEGORIES) {
    let gid = db.get<{ id: number }>('SELECT id FROM categories WHERE parent_id IS NULL AND name = ? AND kind = ?', [g.name, g.kind])?.id;
    if (!gid) {
      gid = db.run('INSERT INTO categories (name, parent_id, kind) VALUES (?, NULL, ?)', [g.name, g.kind], false);
    }
    for (const c of g.children) {
      const before = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM categories WHERE parent_id = ? AND name = ?', [gid, c.name])!.n;
      if (before) continue;
      db.run('INSERT INTO categories (name, parent_id, kind, tax_tag) VALUES (?, ?, ?, ?)', [c.name, gid, g.kind, c.taxTag ?? null], false);
      added++;
    }
  }
  return added;
}

/**
 * v3: le rate dei finanziamenti dell'impresa abbinate in automatico prendevano una categoria di casa
 * (es. "Prestito personale"), e nella vista Impresa diventavano prelievi del titolare. Si crea la
 * categoria d'impresa "Rate dei finanziamenti" e si spostano lì le rate abbinate dall'app.
 */
function fixBusinessLoanCategory(db: Db) {
  const raw = db.getMeta('business_profile');
  if (!raw) return;
  const p = JSON.parse(raw) as BusinessProfile;
  for (const g of businessCategories(isAgricultural(p))) {
    const gid = db.get<{ id: number }>('SELECT id FROM categories WHERE parent_id IS NULL AND name = ?', [g.name])?.id;
    if (gid) for (const c of g.children) db.run('INSERT OR IGNORE INTO categories (name, parent_id, kind, scope) VALUES (?, ?, ?, ?)', [c, gid, g.kind, 'impresa'], false);
  }
  const cat = db.get<{ id: number }>(
    "SELECT c.id FROM categories c JOIN categories p ON p.id = c.parent_id WHERE p.name = 'Impresa: costi' AND c.name = 'Rate dei finanziamenti'",
  )?.id;
  if (!cat) return;
  db.run(
    `UPDATE transactions SET category_id = ?
      WHERE plan_ref LIKE 'l:%' AND category_source = 'regola'
        AND category_id IN (SELECT id FROM categories WHERE scope IS NULL OR scope <> 'impresa')
        AND CAST(substr(plan_ref, 3, instr(substr(plan_ref, 3), ':') - 1) AS INTEGER) IN (
          SELECT l.id FROM loans l LEFT JOIN accounts a ON a.id = l.account_id WHERE COALESCE(l.scope, a.scope, 'casa') = 'impresa')`,
    [cat],
    false,
  );
}

// ---------- Categorizzazione a gruppi ----------

export interface UncatGroup {
  key: string;
  sample: string;
  sign: number;
  count: number;
  total_cents: number;
  ids: number[];
}

/** Movimenti senza categoria raggruppati per esercente e segno, i gruppi più numerosi prima. */
export function uncategorizedGroups(db: Db, accountId?: number): UncatGroup[] {
  const rows = db.all<{ id: number; description: string; amount_cents: number }>(
    `SELECT id, description, amount_cents FROM transactions
      WHERE category_id IS NULL AND is_transfer = 0 ${accountId ? 'AND account_id = ?' : ''} ORDER BY date DESC`,
    accountId ? [accountId] : [],
  );
  const map = new Map<string, UncatGroup>();
  for (const r of rows) {
    const sign = r.amount_cents < 0 ? -1 : 1;
    const key = `${merchantKey(r.description) || r.description.toLowerCase()}|${sign}`;
    const g = map.get(key);
    if (g) {
      g.count++;
      g.total_cents += r.amount_cents;
      g.ids.push(r.id);
    } else map.set(key, { key, sample: r.description, sign, count: 1, total_cents: r.amount_cents, ids: [r.id] });
  }
  return [...map.values()].sort((a, b) => b.count - a.count || Math.abs(b.total_cents) - Math.abs(a.total_cents));
}

/** Assegna una categoria (scelta dell'utente) a tutto il gruppo, oppure lo segna come giroconto. */
export function categorizeGroup(db: Db, ids: number[], target: number | 'giroconto') {
  db.transaction(() => {
    for (const id of ids) {
      if (target === 'giroconto') db.run('UPDATE transactions SET is_transfer = 1, category_id = NULL, category_source = NULL WHERE id = ?', [id], false);
      else db.run("UPDATE transactions SET category_id = ?, category_source = 'manuale' WHERE id = ?", [target, id], false);
    }
  });
}

// ---------- Coda "Da rivedere" dopo l'import ----------
// Entrano i movimenti nuovi senza categoria, quelli categorizzati solo dal dizionario (proposta meno sicura)
// e i possibili doppioni (stesso conto e importo, data entro 3 giorni, già presenti da un altro import o a mano).

export type ReviewReason = 'senza_categoria' | 'proposta' | 'doppione';
export const REVIEW_LABEL: Record<ReviewReason, string> = {
  senza_categoria: 'Senza categoria',
  proposta: 'Categoria proposta, da confermare',
  doppione: 'Possibile doppione',
};

/** Giorni di distanza entro cui un movimento importato può essere lo stesso di uno già presente. */
const DUP_DAYS_IMPORTED = 3; // tra due file della banca le date coincidono quasi sempre
const DUP_DAYS_MANUAL = 5; // a mano si scrive la data della spesa, la banca quella di addebito (carte: anche 3-5 giorni dopo)

export interface DuplicateMatch {
  id: number;
  date: string;
  description: string;
  manual: boolean; // inserito a mano (non da un file)
  hash?: string | null; // impronta della banca
}

/**
 * Il movimento già presente che probabilmente è lo stesso di `txId`: stesso conto, stesso importo, data vicina.
 * La descrizione non conta (a mano "Spesa Coop", in banca "POS 1234 COOP ALLEANZA 3.0"). Prima quelli scritti a mano,
 * poi il più vicino di data. Non si propongono movimenti già abbinati a un altro, né parti di uno scontrino diviso.
 */
export function duplicateMatch(db: Db, txId: number, batchId?: number | null, exclude: number[] = []): DuplicateMatch | null {
  return duplicateCandidates(db, txId, batchId, exclude, 1)[0] ?? null;
}

/** Tutti i movimenti già presenti che potrebbero essere lo stesso di `txId`, il più probabile per primo. */
function duplicateCandidates(db: Db, txId: number, batchId?: number | null, exclude: number[] = [], limit = 10): DuplicateMatch[] {
  const t = db.get<{ account_id: number; date: string; amount_cents: number; import_batch_id: number | null }>(
    'SELECT account_id, date, amount_cents, import_batch_id FROM transactions WHERE id = ?',
    [txId],
  );
  if (!t) return [];
  const batch = batchId ?? t.import_batch_id ?? -1;
  return db.all<{ id: number; date: string; description: string; manual: number; hash: string | null }>(
    `SELECT id, date, description, (import_hash IS NULL) AS manual, import_hash AS hash FROM transactions
      WHERE account_id = ? AND amount_cents = ? AND id <> ? AND split_of IS NULL
        AND (import_batch_id IS NULL OR import_batch_id <> ?)
        -- scritto a mano e già unito al suo movimento della banca: ha già trovato la sua riga
        AND NOT (import_hash IS NOT NULL AND import_batch_id IS NULL)
        ${exclude.length ? `AND id NOT IN (${exclude.map(() => '?').join(',')})` : ''}
        AND date BETWEEN date(?, '-${Math.max(DUP_DAYS_MANUAL, DUP_DAYS_IMPORTED)} days') AND date(?, '+${Math.max(DUP_DAYS_MANUAL, DUP_DAYS_IMPORTED)} days')
        AND abs(julianday(date) - julianday(?)) <= CASE WHEN import_hash IS NULL THEN ${DUP_DAYS_MANUAL} ELSE ${DUP_DAYS_IMPORTED} END
      ORDER BY manual DESC, abs(julianday(date) - julianday(?)), id
      LIMIT ${Math.max(1, Math.floor(limit))}`,
    [t.account_id, t.amount_cents, txId, batch, ...exclude, t.date, t.date, t.date, t.date],
  ).map((r) => ({ id: r.id, date: r.date, description: r.description, manual: !!r.manual, hash: r.hash }));
}

/**
 * Doppioni "sicuri", da unire tutti insieme senza guardarli uno per uno: c'è un solo movimento che può
 * essere il gemello, nessun'altra riga della coda punta allo stesso, e o è scritto a mano (la banca
 * lo conferma) o è dello stesso giorno (stesso movimento in due file). I casi dubbi restano in coda.
 */
export function safeDuplicates(db: Db, batchId?: number | null): { id: number; keep: number }[] {
  const rows = db.all<{ id: number }>(
    `SELECT id FROM transactions WHERE review = 'doppione'${batchId != null ? ' AND import_batch_id = ?' : ''} ORDER BY date, id`,
    batchId != null ? [batchId] : [],
  );
  const pairs: { id: number; keep: number; date: string; other: string }[] = [];
  const target = new Map<number, number>();
  for (const r of rows) {
    const c = duplicateCandidates(db, r.id, null, [], 2);
    if (c.length !== 1) continue;
    const me = db.get<{ date: string }>('SELECT date FROM transactions WHERE id = ?', [r.id]);
    if (!me) continue;
    if (!c[0].manual && c[0].date !== me.date) continue;
    // il gemello è a sua volta un possibile doppione di un altro: catena, meglio guardarla a mano
    if (db.get<{ r: string | null }>('SELECT review AS r FROM transactions WHERE id = ?', [c[0].id])?.r === 'doppione') continue;
    target.set(c[0].id, (target.get(c[0].id) ?? 0) + 1);
    pairs.push({ id: r.id, keep: c[0].id, date: me.date, other: c[0].date });
  }
  return pairs.filter((p) => target.get(p.keep) === 1).map(({ id, keep }) => ({ id, keep }));
}

/** Unisce tutti i doppioni sicuri (vedi safeDuplicates). Restituisce quanti ne ha uniti. */
export function mergeSafeDuplicates(db: Db, batchId?: number | null): number {
  const pairs = safeDuplicates(db, batchId);
  if (!pairs.length) return 0;
  db.transaction(() => {
    for (const p of pairs) {
      const both = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM transactions WHERE id IN (?, ?)', [p.id, p.keep])?.n;
      if (Number(both) === 2) mergeDuplicate(db, p.id, p.keep);
    }
  });
  return pairs.length;
}

/** fileHashes = impronte di tutte le righe del file: un movimento che è già un'altra riga dello stesso file non è un doppione. */
export function markReview(db: Db, ids: number[], batchId?: number, fileHashes?: Set<string>) {
  if (!ids.length) return;
  const rows = db.all<{ id: number; category_id: number | null; category_source: string | null; is_transfer: number }>(
    `SELECT id, category_id, category_source, is_transfer FROM transactions WHERE id IN (${ids.map(() => '?').join(',')})`,
    ids,
  );
  // ogni movimento già presente fa da doppione a una riga sola del file: due caffè uguali in banca
  // e uno solo scritto a mano danno un doppione, non due
  const claimed: number[] = [];
  for (const r of rows) {
    const dup = duplicateCandidates(db, r.id, batchId, claimed).find((c) => !c.hash || !fileHashes?.has(c.hash));
    if (dup) claimed.push(dup.id);
    const reason: ReviewReason | null = dup ? 'doppione' : r.is_transfer ? null : r.category_id == null ? 'senza_categoria' : r.category_source === 'dizionario' ? 'proposta' : null;
    if (reason) db.run('UPDATE transactions SET review = ? WHERE id = ?', [reason, r.id], false);
  }
}

/**
 * "Sono lo stesso movimento": tiene una riga sola.
 * - Se l'altro è stato scritto a mano, resta quello (con categoria, note, scontrini, etichette e collegamenti),
 *   prende data e impronta della banca (così un nuovo import dello stesso file lo salta) e la descrizione
 *   della banca finisce nelle note. La riga importata si cancella.
 * - Se erano due import (due file con lo stesso movimento), si cancella quello nuovo.
 * Restituisce l'id del movimento rimasto.
 */
export function mergeDuplicate(db: Db, importedId: number, keepId: number): number {
  const imp = db.get<Transaction>('SELECT * FROM transactions WHERE id = ?', [importedId]);
  const keep = db.get<Transaction>('SELECT * FROM transactions WHERE id = ?', [keepId]);
  if (!imp || !keep) throw new Error('Movimento non trovato.');
  if (imp.account_id !== keep.account_id || imp.amount_cents !== keep.amount_cents) throw new Error('Conto o importo diversi: non sono lo stesso movimento.');
  db.transaction(() => {
    db.run('UPDATE transactions SET transfer_peer_id = NULL, is_transfer = 0 WHERE transfer_peer_id = ?', [importedId], false);
    db.run('DELETE FROM transactions WHERE id = ?', [importedId], false);
    if (keep.import_hash == null && imp.import_hash != null) {
      const bank = imp.description.trim();
      const notes = bank && bank !== keep.description.trim() && !(keep.notes ?? '').includes(bank)
        ? [keep.notes?.trim(), `In banca: ${bank}`].filter(Boolean).join('\n')
        : keep.notes;
      const useBankCategory = keep.category_id == null && !keep.is_transfer && imp.category_id != null;
      db.run(
        // import_batch_id resta vuoto: annullare quell'import non deve cancellare un movimento scritto a mano
        `UPDATE transactions SET date = ?, import_hash = ?, notes = ?, review = NULL,
                category_id = CASE WHEN ? THEN ? ELSE category_id END,
                category_source = CASE WHEN ? THEN ? ELSE category_source END,
                is_transfer = CASE WHEN ? THEN 1 ELSE is_transfer END
          WHERE id = ?`,
        [imp.date, imp.import_hash, notes ?? null, useBankCategory ? 1 : 0, imp.category_id, useBankCategory ? 1 : 0, imp.category_source,
          keep.category_id == null && !keep.is_transfer && imp.is_transfer ? 1 : 0, keepId],
        false,
      );
    } else {
      db.run('UPDATE transactions SET review = NULL WHERE id = ?', [keepId], false);
    }
    if (imp.import_batch_id != null) {
      db.run('UPDATE import_batches SET rows_new = max(0, rows_new - 1), rows_duplicate = rows_duplicate + 1 WHERE id = ?', [imp.import_batch_id], false);
    }
    keepFixedBalance(db, keep.account_id);
    recheckDuplicates(db, keep.account_id, keep.amount_cents);
  });
  return keepId;
}

/** Elimina un doppione importato: come "Unisci", il saldo fissato dalla banca non si sposta. */
export function deleteDuplicate(db: Db, id: number) {
  const t = db.get<{ account_id: number; amount_cents: number; import_batch_id: number | null }>(
    'SELECT account_id, amount_cents, import_batch_id FROM transactions WHERE id = ?',
    [id],
  );
  if (!t) return;
  db.transaction(() => {
    db.run('UPDATE transactions SET transfer_peer_id = NULL, is_transfer = 0 WHERE transfer_peer_id = ?', [id], false);
    db.run('DELETE FROM transactions WHERE id = ?', [id], false);
    if (t.import_batch_id != null) {
      db.run('UPDATE import_batches SET rows_new = max(0, rows_new - 1), rows_duplicate = rows_duplicate + 1 WHERE id = ?', [t.import_batch_id], false);
    }
    keepFixedBalance(db, t.account_id);
    recheckDuplicates(db, t.account_id, t.amount_cents);
  });
}

/**
 * Dopo aver tolto un doppione: se il conto ha un saldo fissato (file con saldo, saldo della banca,
 * saldo scritto) il conto torna su quel saldo. All'import il doppione era già stato compensato nel
 * saldo iniziale; ora quella correzione si toglie, anche da quella registrata sul punto fermo,
 * così "Annulla import" rimette il conto com'era.
 */
export function keepFixedBalance(db: Db, accountId: number) {
  const a = db.get<{ id: number }>(
    'SELECT id FROM import_batches WHERE account_id = ? AND balance_date IS NOT NULL ORDER BY balance_date DESC, id DESC LIMIT 1',
    [accountId],
  );
  if (!a) return;
  const r = realignBalance(db, accountId);
  if (r && r.adjusted_cents !== 0) {
    db.run('UPDATE import_batches SET balance_adjust_cents = balance_adjust_cents + ? WHERE id = ?', [r.adjusted_cents, a.id], false);
  }
}

/** I possibili doppioni con lo stesso importo che non hanno più un movimento gemello escono dalla coda dei doppioni. */
export function recheckDuplicates(db: Db, accountId: number, amount: number) {
  const left = db.all<{ id: number; category_id: number | null; category_source: string | null; is_transfer: number }>(
    "SELECT id, category_id, category_source, is_transfer FROM transactions WHERE account_id = ? AND amount_cents = ? AND review = 'doppione'",
    [accountId, amount],
  );
  for (const r of left) {
    if (duplicateMatch(db, r.id)) continue;
    const reason: ReviewReason | null = r.is_transfer ? null : r.category_id == null ? 'senza_categoria' : r.category_source === 'dizionario' ? 'proposta' : null;
    db.run('UPDATE transactions SET review = ? WHERE id = ?', [reason, r.id], false);
  }
}

export function reviewCount(db: Db): number {
  return db.get<{ n: number }>('SELECT COUNT(*) AS n FROM transactions WHERE review IS NOT NULL')?.n ?? 0;
}

/** Conferma: il movimento esce dalla coda; una categoria proposta diventa una scelta dell'utente. */
export function confirmReview(db: Db, ids: number[]) {
  if (!ids.length) return;
  db.transaction(() => {
    for (const id of ids) {
      db.run("UPDATE transactions SET review = NULL, category_source = CASE WHEN category_source = 'dizionario' THEN 'manuale' ELSE category_source END WHERE id = ?", [id], false);
    }
  });
}

// ---------- Regole sui movimenti già presenti ----------

export interface RuleReach {
  ids_free: number[]; // senza categoria o con categoria automatica (dizionario, storico, altra regola)
  ids_manual: number[]; // categoria scelta a mano: si cambiano solo se richiesto
  uncategorized: number;
  same: number; // hanno già la categoria della regola
}

/** Movimenti già presenti a cui si applicherebbe la regola (vale anche per una regola non ancora salvata). */
export function ruleReach(db: Db, r: Omit<Rule, 'id' | 'priority' | 'enabled'> & { enabled?: number }): RuleReach {
  const rule = { id: 0, priority: 0, enabled: 1, ...r } as Rule;
  const out: RuleReach = { ids_free: [], ids_manual: [], uncategorized: 0, same: 0 };
  if (!rule.pattern.trim()) return out;
  const txs = db.all<Transaction>('SELECT * FROM transactions WHERE transfer_peer_id IS NULL AND plan_ref IS NULL');
  const kind = rule.category_id != null ? db.get<{ kind: string }>('SELECT kind FROM categories WHERE id = ?', [rule.category_id])?.kind : null;
  for (const t of txs) {
    if (!ruleMatches(rule, t)) continue;
    if (!rule.mark_transfer && ((kind === 'uscita' && t.amount_cents > 0) || (kind === 'entrata' && t.amount_cents < 0))) continue; // segno diverso dalla categoria
    if (rule.mark_transfer ? t.is_transfer : t.category_id === rule.category_id && !t.is_transfer) { out.same++; continue; }
    if (t.is_transfer && !rule.mark_transfer) continue; // i giroconti si sciolgono a mano
    if (t.category_id == null) out.uncategorized++;
    (t.category_source === 'manuale' ? out.ids_manual : out.ids_free).push(t.id);
  }
  return out;
}

/** Applica la regola ai movimenti vecchi; le scelte manuali solo con includeManual. Restituisce quanti ha cambiato. */
export function applyRuleToExisting(db: Db, ruleId: number, includeManual = false): number {
  const rule = db.get<Rule>('SELECT * FROM rules WHERE id = ?', [ruleId]);
  if (!rule) return 0;
  const reach = ruleReach(db, { ...rule, enabled: 1 });
  const ids = includeManual ? [...reach.ids_free, ...reach.ids_manual] : reach.ids_free;
  db.transaction(() => {
    for (const id of ids) {
      if (rule.mark_transfer) db.run('UPDATE transactions SET is_transfer = 1, category_id = NULL, category_source = NULL, review = NULL WHERE id = ?', [id], false);
      else db.run("UPDATE transactions SET category_id = ?, category_source = 'regola', review = NULL WHERE id = ?", [rule.category_id, id], false);
    }
  });
  return ids.length;
}
