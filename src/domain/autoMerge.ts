// Doppioni riconosciuti da soli dopo un import: una spesa scritta a mano e la stessa riga della banca diventano
// un movimento solo anche se l'importo non è identico. Quattro casi:
//   uguale   stesso importo
//   simile   importo arrotondato a mano (434 € scritti, 433,40 € addebitati)
//   somma    una voce a mano = più addebiti dello stesso esercente
//   divisa   una riga della banca = più voci a mano (es. la mia quota + quella anticipata a un amico)
// Restano categoria, note, etichette e collegamenti scritti a mano; data, importo e impronta sono quelli della banca.
// Si unisce solo se l'abbinamento è chiaro (vedi plan): gli altri casi diventano dubbi, con una domanda.
// Ogni unione resta in merge_log e si annulla da sola o annullando l'import.
import type { Db, Param } from '../db/database';
import { formatCents } from './money';
import { nameSimilarity } from './matching';
import { keepFixedBalance, recheckDuplicates, safeDuplicates } from './repo';
import { merchantKey, normalizeDescription } from './rules';

export type MergeKind = 'uguale' | 'simile' | 'somma' | 'divisa';
export interface MergeGroup {
  kind: MergeKind;
  bank: number[];
  hand: number[];
}

const DAYS = 5; // a mano si scrive il giorno della spesa, la banca quello dell'addebito
const MAX_POOL = 12; // movimenti considerati per le somme: oltre, le coincidenze diventano probabili
const MAX_PARTS = 5;

/** Differenza così piccola da essere un arrotondamento: fino all'1%, e a mano una cifra tonda. */
const isRounding = (hand: number, diff: number) => hand % 50 === 0 && diff <= Math.max(5, Math.abs(hand) * 0.01);
/** Differenza accettabile se anche nome o categoria coincidono: fino al 5% (almeno 50 centesimi, al massimo 10 €). */
const isNear = (hand: number, diff: number) =>
  diff <= Math.min(1000, Math.max(50, Math.abs(hand) * 0.05)) && diff <= Math.abs(hand) * 0.2;

interface Item {
  id: number;
  date: string;
  day: number;
  /** importo intero, comprese le parti di uno scontrino diviso o le quote degli altri */
  total: number;
  description: string;
  category_id: number | null;
  grp: number | null;
  is_transfer: number;
  plan_ref: string | null;
  peer: number | null;
  parts: number;
  review: string | null;
}

const ITEM = `SELECT t.id, t.date, CAST(julianday(t.date) AS INTEGER) AS day, t.description, t.category_id, COALESCE(c.parent_id, c.id) AS grp,
    t.is_transfer, t.plan_ref, t.transfer_peer_id AS peer, t.review,
    t.amount_cents + COALESCE((SELECT SUM(s.amount_cents) FROM transactions s WHERE s.split_of = t.id), 0) AS total,
    (SELECT COUNT(*) FROM transactions s WHERE s.split_of = t.id) AS parts
  FROM transactions t LEFT JOIN categories c ON c.id = t.category_id`;
const HAND = 't.import_hash IS NULL AND t.import_batch_id IS NULL AND t.split_of IS NULL AND t.vouchers IS NULL';

const near = (a: Item, b: Item) => Math.abs(a.day - b.day) <= DAYS && Math.sign(a.total) === Math.sign(b.total);
const sameName = (hand: Item, bank: Item) => nameSimilarity(hand.description, bank.description) === 'forte';
const agrees = (hand: Item, bank: Item) => sameName(hand, bank) || (hand.grp != null && hand.grp === bank.grp);
/** Categorie note e di gruppi diversi (o giroconto contro spesa), e il nome non aiuta: meglio chiedere. */
const conflicts = (hand: Item, bank: Item) =>
  !sameName(hand, bank) && ((hand.grp != null && bank.grp != null && hand.grp !== bank.grp) || (!!bank.is_transfer && !hand.is_transfer && hand.grp != null));
const shop = (t: Item) => merchantKey(t.description).split(' ')[0] ?? '';

/** Sottoinsiemi di 2..MAX_PARTS elementi che sommano esattamente a target; si ferma al secondo (basta sapere se è unico). */
function subsets(items: Item[], target: number): Item[][] {
  const out: Item[][] = [];
  const pool = items.slice(0, MAX_POOL);
  const walk = (from: number, left: number, picked: Item[]) => {
    if (out.length > 1) return;
    if (left === 0 && picked.length > 1) { out.push([...picked]); return; }
    if (picked.length === MAX_PARTS) return;
    for (let i = from; i < pool.length; i++) {
      if (Math.abs(pool[i].total) > Math.abs(left)) continue;
      walk(i + 1, left - pool[i].total, [...picked, pool[i]]);
    }
  };
  walk(0, target, []);
  return out;
}

/** Decide gli abbinamenti sicuri e quelli da chiedere. Non scrive nulla. */
function plan(bankAll: Item[], handAll: Item[]): { sure: MergeGroup[]; ask: MergeGroup[] } {
  const sure: MergeGroup[] = [];
  const ask: MergeGroup[] = [];
  const used = new Set<number>();
  const free = (l: Item[]) => l.filter((t) => !used.has(t.id));
  const take = (list: MergeGroup[], kind: MergeKind, bank: Item[], hand: Item[]) => {
    list.push({ kind, bank: bank.map((t) => t.id), hand: hand.map((t) => t.id) });
    for (const t of [...bank, ...hand]) used.add(t.id);
  };

  // 1. stesso importo: prima le coppie con nome o categoria uguali, poi le date più vicine
  const byTotal = new Map<number, Item[]>();
  for (const h of handAll) byTotal.set(h.total, [...(byTotal.get(h.total) ?? []), h]);
  const equal: { b: Item; h: Item; ok: boolean; gap: number }[] = [];
  for (const b of bankAll) for (const h of byTotal.get(b.total) ?? []) if (near(h, b)) equal.push({ b, h, ok: agrees(h, b), gap: Math.abs(h.day - b.day) });
  equal.sort((x, y) => Number(y.ok) - Number(x.ok) || x.gap - y.gap || x.b.id - y.b.id || x.h.id - y.h.id);
  const pairs: typeof equal = [];
  const paired = new Set<number>();
  for (const e of equal) {
    if (paired.has(e.b.id) || paired.has(e.h.id)) continue;
    paired.add(e.b.id).add(e.h.id);
    pairs.push(e);
  }
  for (const e of pairs) {
    // chi resta fuori poteva essere quello giusto? Conta solo se è davvero diverso e niente li distingue
    const rivals = equal.filter((x) => (x.b === e.b && !paired.has(x.h.id)) || (x.h === e.h && !paired.has(x.b.id)));
    const twin = (x: (typeof equal)[number]) =>
      x.b === e.b
        ? x.h.category_id === e.h.category_id && normalizeDescription(x.h.description) === normalizeDescription(e.h.description)
        : merchantKey(x.b.description) === merchantKey(e.b.description);
    const clear = rivals.every((x) => twin(x) || (e.ok && !x.ok));
    if (clear && !conflicts(e.h, e.b)) take(sure, 'uguale', [e.b], [e.h]);
    else if (e.b.review !== 'doppione') take(ask, 'uguale', [e.b], [e.h]);
  }
  // i casi con lo stesso importo ancora aperti stanno già in «Da rivedere»: non si usano per altro
  for (const e of equal) used.add(e.b.id).add(e.h.id);

  // 2. una riga della banca = più voci scritte a mano
  for (const b of free(bankAll)) {
    const pool = free(handAll).filter((h) => near(h, b) && !h.parts && h.peer == null && (h.plan_ref == null || h.plan_ref.startsWith('p:')));
    const similar = subsets(pool.filter((h) => sameName(h, b)), b.total);
    if (similar.length === 1) { take(sure, 'divisa', [b], similar[0]); continue; }
    const any = subsets(pool, b.total);
    if (any.length !== 1) continue;
    const names = new Set(any[0].map((h) => normalizeDescription(h.description)));
    const sameDay = any[0].every((h) => h.day === any[0][0].day);
    const together = sameDay && names.size === 1 && !names.has('');
    if (together && any[0].some((h) => agrees(h, b))) take(sure, 'divisa', [b], any[0]);
    else if (sameDay) take(ask, 'divisa', [b], any[0]);
  }

  // 3. una voce a mano = più righe della banca dello stesso esercente
  const lone = (h: Item) => !h.parts && h.peer == null && h.plan_ref == null && !h.is_transfer;
  for (const h of free(handAll).filter(lone)) {
    const pool = free(bankAll).filter((b) => near(h, b) && !b.is_transfer);
    const named = pool.filter((b) => sameName(h, b));
    const exact = subsets(named, h.total);
    if (exact.length === 1) { take(sure, 'somma', exact[0], [h]); continue; }
    if (exact.length > 1) continue;
    const sum = named.reduce((s, b) => s + b.total, 0);
    if (named.length > 1 && named.length <= MAX_PARTS && isRounding(h.total, Math.abs(sum - h.total))) { take(ask, 'somma', named, [h]); continue; }
    for (const s of new Set(pool.map(shop).filter(Boolean))) {
      const found = subsets(pool.filter((b) => shop(b) === s), h.total);
      if (found.length !== 1) continue;
      take(found[0].every((b) => agrees(h, b)) ? sure : ask, 'somma', found[0], [h]);
      break;
    }
  }

  // 4. importo quasi uguale
  const close: { b: Item; h: Item; diff: number; ok: boolean; tiny: boolean }[] = [];
  for (const h of free(handAll)) {
    if (h.peer != null || h.plan_ref?.startsWith('p:')) continue; // giroconti e prestiti: l'importo è legato ad altro
    for (const b of free(bankAll)) {
      const diff = Math.abs(h.total - b.total);
      if (!near(h, b) || !isNear(h.total, diff)) continue;
      const tiny = isRounding(h.total, diff);
      if (conflicts(h, b) && !tiny) continue;
      close.push({ b, h, diff, ok: agrees(h, b), tiny });
    }
  }
  close.sort((x, y) => Number(y.ok) - Number(x.ok) || x.diff - y.diff || x.b.id - y.b.id);
  for (const e of close) {
    if (used.has(e.b.id) || used.has(e.h.id)) continue;
    const rivals = close.filter((x) => x !== e && (x.b === e.b || x.h === e.h) && !(e.ok && !x.ok));
    const clear = !rivals.length && !conflicts(e.h, e.b) && (e.ok || e.tiny);
    take(clear ? sure : ask, 'simile', [e.b], [e.h]);
  }
  return { sure, ask };
}

// ---------- Unire e annullare ----------

type Row = Record<string, Param>;
interface Change { id: number; before: Row; after: Row; tags?: number[] }
interface MergeLog {
  kind: MergeKind;
  account_id: number;
  /** righe della banca tolte, per intero */
  removed: Row[];
  changed: Change[];
  /** per il riepilogo: cosa c'era a mano e cosa in banca */
  hand: { description: string; amount_cents: number; date: string }[];
  bank: { description: string; amount_cents: number; date: string }[];
}

const txRow = (db: Db, id: number) => db.get<Row>('SELECT * FROM transactions WHERE id = ?', [id]);

function change(db: Db, log: MergeLog, row: Row, after: Row, tags?: number[]) {
  const before: Row = {};
  for (const k of Object.keys(after)) before[k] = row[k];
  const keys = Object.keys(after);
  db.run(`UPDATE transactions SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...keys.map((k) => after[k]), row.id], false);
  log.changed.push({ id: Number(row.id), before, after, tags });
}

/** Unisce il gruppo. Restituisce l'id del movimento principale rimasto, o null se nel frattempo è cambiato qualcosa. */
export function applyMerge(db: Db, batchId: number, g: MergeGroup): number | null {
  return db.transaction(() => {
    const load = (ids: number[]) => ids.map((id) => db.get<Item>(`${ITEM} WHERE t.id = ?`, [id])).filter((x): x is Item => !!x);
    const bankItems = load(g.bank);
    const handItems = load(g.hand);
    if (bankItems.length !== g.bank.length || handItems.length !== g.hand.length) return null;
    // il movimento principale di una spesa divisa è una spesa vera, non la quota di un altro
    if (g.hand.length > 1) handItems.sort((a, b) => a.is_transfer - b.is_transfer || Math.abs(b.total) - Math.abs(a.total) || a.id - b.id);
    const bank = bankItems.map((b) => txRow(db, b.id)!);
    const hand = handItems.map((h) => txRow(db, h.id)!);
    const [main, ...others] = hand;
    const [first, ...rest] = bank;
    if ([...bank, ...hand].some((r) => r.account_id !== main.account_id) || hand.some((r) => r.import_hash != null) || first.import_hash == null) return null;
    if (g.hand.length > 1 && bankItems[0].total !== handItems.reduce((s, h) => s + h.total, 0)) return null;
    const brief = (r: Item) => ({ description: r.description, amount_cents: r.total, date: r.date });
    const log: MergeLog = { kind: g.kind, account_id: Number(main.account_id), removed: [first], changed: [], hand: handItems.map(brief), bank: bankItems.map(brief) };

    // la differenza di importo va sul movimento principale; con le parti già divise non può cambiare segno
    const amount = Number(main.amount_cents) + (g.hand.length === 1 ? Number(first.amount_cents) - handItems[0].total : 0);
    if (Math.sign(amount) !== Math.sign(Number(main.amount_cents))) return null;

    db.run('UPDATE attachments SET tx_id = ? WHERE tx_id = ?', [main.id, first.id], false);
    db.run('INSERT OR IGNORE INTO tx_tags (tx_id, tag_id) SELECT ?, tag_id FROM tx_tags WHERE tx_id = ?', [main.id, first.id], false);
    db.run('DELETE FROM transactions WHERE id = ?', [first.id], false);

    const text = String(first.description ?? '').trim();
    const old = String(main.notes ?? '').trim();
    const extra = [
      text && text !== String(main.description).trim() && !old.includes(text) ? `In banca: ${text}` : '',
      g.kind === 'simile' || g.kind === 'somma' ? `Scritto a mano: ${formatCents(Math.abs(handItems[0].total))}${g.kind === 'somma' ? ` (${bank.length} addebiti)` : ''}` : '',
    ].filter(Boolean);
    const useBank = main.category_id == null && !main.is_transfer;
    change(db, log, main, {
      date: first.date,
      amount_cents: amount,
      import_hash: first.import_hash,
      notes: [old, ...extra].filter(Boolean).join('\n') || null,
      review: null,
      ...(useBank ? { category_id: first.category_id, category_source: first.category_source, is_transfer: first.is_transfer } : {}),
    });
    db.run('UPDATE transactions SET date = ? WHERE split_of = ?', [first.date, main.id], false);

    // più voci a mano: diventano le parti dello stesso scontrino
    for (const o of others) change(db, log, o, { split_of: main.id, date: first.date });
    // più addebiti: gli altri prendono categoria ed etichette scritte a mano
    const tags = db.all<{ t: number }>('SELECT tag_id AS t FROM tx_tags WHERE tx_id = ?', [main.id]).map((x) => x.t);
    for (const b of rest) {
      const added = tags.filter((t) => !db.get('SELECT 1 AS x FROM tx_tags WHERE tx_id = ? AND tag_id = ?', [b.id, t]));
      for (const t of added) db.run('INSERT INTO tx_tags (tx_id, tag_id) VALUES (?, ?)', [b.id, t], false);
      change(db, log, b, main.category_id != null ? { category_id: main.category_id, category_source: 'manuale', review: null } : { review: b.review }, added);
    }
    db.run('INSERT INTO merge_log (batch_id, data) VALUES (?, ?)', [batchId, JSON.stringify(log)], false);
    db.run('UPDATE import_batches SET rows_new = max(0, rows_new - 1), rows_duplicate = rows_duplicate + 1 WHERE id = ?', [batchId], false);
    keepFixedBalance(db, log.account_id);
    return Number(main.id);
  });
}

/**
 * Annulla un'unione: la voce a mano torna com'era e la riga della banca ricompare. Quello che è stato cambiato
 * a mano dopo l'unione (una nota, un'altra categoria) resta. false se il movimento non c'è più o è su un altro conto.
 */
export function undoMerge(db: Db, id: number): boolean {
  const rec = db.get<{ batch_id: number; data: string }>('SELECT batch_id, data FROM merge_log WHERE id = ?', [id]);
  if (!rec) return false;
  const log = JSON.parse(rec.data) as MergeLog;
  const main = txRow(db, log.changed[0].id);
  if (!main || main.account_id !== log.account_id || main.import_hash !== log.changed[0].after.import_hash) return false;
  db.transaction(() => {
    for (const c of log.changed) {
      const now = txRow(db, c.id);
      if (!now) continue;
      const set: Row = {};
      for (const k of Object.keys(c.after)) {
        // l'importo si corregge della differenza: nel frattempo la spesa può essere stata divisa
        if (k === 'amount_cents') set[k] = Number(now[k]) + Number(c.before[k]) - Number(c.after[k]);
        else if (now[k] === c.after[k]) set[k] = c.before[k];
      }
      const keys = Object.keys(set);
      if (keys.length) db.run(`UPDATE transactions SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...keys.map((k) => set[k]), c.id], false);
      for (const t of c.tags ?? []) db.run('DELETE FROM tx_tags WHERE tx_id = ? AND tag_id = ?', [c.id, t], false);
    }
    if (log.changed[0].before.date) db.run('UPDATE transactions SET date = ? WHERE split_of = ?', [log.changed[0].before.date, log.changed[0].id], false);
    for (const r of log.removed) {
      const row: Row = { ...r, review: r.review !== 'doppione' ? r.review : r.category_id == null && !r.is_transfer ? 'senza_categoria' : null, transfer_peer_id: null };
      delete row.id; // il numero può essere stato riusato
      if (row.category_id != null && !db.get('SELECT 1 AS x FROM categories WHERE id = ?', [row.category_id])) row.category_id = null;
      const keys = Object.keys(row);
      db.run(`INSERT OR IGNORE INTO transactions (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, keys.map((k) => row[k]), false);
    }
    db.run('DELETE FROM merge_log WHERE id = ?', [id], false);
    db.run('UPDATE import_batches SET rows_new = rows_new + 1, rows_duplicate = max(0, rows_duplicate - 1) WHERE id = ?', [rec.batch_id], false);
    keepFixedBalance(db, log.account_id);
  });
  return true;
}

/** Annulla tutte le unioni di un import, dall'ultima alla prima. Restituisce quante. */
export function undoAllMerges(db: Db, batchId: number): number {
  let n = 0;
  db.transaction(() => {
    for (const m of db.all<{ id: number }>('SELECT id FROM merge_log WHERE batch_id = ? ORDER BY id DESC', [batchId])) if (undoMerge(db, m.id)) n++;
  });
  return n;
}

export interface MergeView extends Pick<MergeLog, 'kind' | 'hand' | 'bank'> { id: number }
/** Unioni fatte da un import, per il riepilogo. */
export function listMerges(db: Db, batchId: number): MergeView[] {
  return db.all<{ id: number; data: string }>('SELECT id, data FROM merge_log WHERE batch_id = ? ORDER BY id', [batchId]).map((r) => {
    const l = JSON.parse(r.data) as MergeLog;
    return { id: r.id, kind: l.kind, hand: l.hand, bank: l.bank };
  });
}

// ---------- Dopo l'import ----------

const DOUBTS = 'merge_doubts';
interface Doubt extends MergeGroup { batch: number }

function readDoubts(db: Db): Doubt[] {
  try {
    const v = JSON.parse(db.getMeta(DOUBTS) ?? '[]');
    return Array.isArray(v) ? (v as Doubt[]) : [];
  } catch {
    return [];
  }
}

export interface AutoMergeResult {
  /** abbinamenti uniti da soli */
  merged: number;
  /** righe della banca assorbite da un movimento già presente (non sono movimenti in più) */
  bankRows: number;
  /** movimenti rimasti dopo le unioni, da passare agli abbinamenti con scadenze e prestiti */
  kept: number[];
  doubts: number;
}

/** Riconosce e unisce i doppioni di un import appena fatto. */
export function autoMerge(db: Db, batchId: number): AutoMergeResult {
  const out: AutoMergeResult = { merged: 0, bankRows: 0, kept: [], doubts: 0 };
  db.transaction(() => {
    const batch = db.get<{ account_id: number }>('SELECT account_id FROM import_batches WHERE id = ?', [batchId]);
    if (!batch) return;
    const bank = db.all<Item>(`${ITEM} WHERE t.import_batch_id = ? AND t.account_id = ? AND t.transfer_peer_id IS NULL AND t.plan_ref IS NULL AND t.split_of IS NULL AND t.vouchers IS NULL ORDER BY t.date, t.id`, [batchId, batch.account_id]);
    if (!bank.length) return;
    const hand = db.all<Item>(
      `${ITEM} WHERE t.account_id = ? AND ${HAND} AND t.date BETWEEN date(?, '-${DAYS} days') AND date(?, '+${DAYS} days') ORDER BY t.date, t.id`,
      [batch.account_id, bank[0].date, bank.at(-1)!.date],
    );
    const { sure, ask } = plan(bank, hand);
    for (const g of sure) {
      const id = applyMerge(db, batchId, g);
      if (id == null) continue;
      out.merged++;
      out.bankRows++;
      out.kept.push(id);
    }
    // lo stesso movimento in due file della banca, stesso giorno e stesso importo: resta quello già presente
    const seen = new Set(out.kept);
    for (const p of safeDuplicates(db, batchId)) {
      const k = txRow(db, p.keep);
      const b = txRow(db, p.id);
      if (!k || !b || k.import_hash == null || seen.has(p.keep)) continue;
      const brief = (r: Row) => ({ description: String(r.description), amount_cents: Number(r.amount_cents), date: String(r.date) });
      const log: MergeLog = { kind: 'uguale', account_id: batch.account_id, removed: [b], changed: [{ id: p.keep, before: { import_hash: k.import_hash }, after: { import_hash: k.import_hash } }], hand: [brief(k)], bank: [brief(b)] };
      db.run('DELETE FROM transactions WHERE id = ?', [p.id], false);
      db.run('INSERT INTO merge_log (batch_id, data) VALUES (?, ?)', [batchId, JSON.stringify(log)], false);
      db.run('UPDATE import_batches SET rows_new = max(0, rows_new - 1), rows_duplicate = rows_duplicate + 1 WHERE id = ?', [batchId], false);
      keepFixedBalance(db, batch.account_id);
      out.merged++;
      out.bankRows++;
    }
    for (const r of db.all<{ a: number }>("SELECT DISTINCT amount_cents AS a FROM transactions WHERE import_batch_id = ? AND review = 'doppione'", [batchId])) recheckDuplicates(db, batch.account_id, r.a);
    if (ask.length) db.setMeta(DOUBTS, JSON.stringify([...listMergeDoubts(db).map(({ kind, bank: b, hand: h, batch: n }) => ({ kind, bank: b, hand: h, batch: n })), ...ask.map((g) => ({ ...g, batch: batchId }))]));
    out.doubts = ask.length;
  });
  return out;
}

export interface MergeDoubt extends Doubt {
  handItems: { description: string; amount_cents: number; date: string }[];
  bankItems: { description: string; amount_cents: number; date: string }[];
}

/** Dubbi ancora aperti: spariscono se uno dei movimenti è stato cancellato, unito o collegato ad altro. */
export function listMergeDoubts(db: Db): MergeDoubt[] {
  const out: MergeDoubt[] = [];
  for (const d of readDoubts(db)) {
    const load = (ids: number[], where: string) => ids.map((id) => db.get<Item>(`${ITEM} WHERE t.id = ? AND ${where}`, [id])).filter((x): x is Item => !!x);
    const hand = load(d.hand, HAND);
    const bank = load(d.bank, `t.import_batch_id = ${Number(d.batch)} AND t.transfer_peer_id IS NULL AND t.plan_ref IS NULL`);
    if (hand.length !== d.hand.length || bank.length !== d.bank.length) continue;
    const brief = (r: Item) => ({ description: r.description, amount_cents: r.total, date: r.date });
    out.push({ ...d, handItems: hand.map(brief), bankItems: bank.map(brief) });
  }
  return out;
}

/** Risposta a un dubbio: sì = unisce (annullabile come gli altri), no = sono spese diverse e non lo richiede più. */
export function answerMergeDoubt(db: Db, d: MergeDoubt, same: boolean): boolean {
  return db.transaction(() => {
    const ok = !same || applyMerge(db, d.batch, d) != null;
    db.setMeta(DOUBTS, JSON.stringify(readDoubts(db).filter((x) => x.bank.join() !== d.bank.join() || x.hand.join() !== d.hand.join())));
    return ok;
  });
}
