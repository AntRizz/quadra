// Buoni pasto letti da un file (Satispay): la parte pagata in buoni si scala dal conto a buoni, a buoni
// interi, mentre gli euro restano sul conto del file. Reimportare lo stesso file non li scala due volte.
import type { Db } from '../db/database';
import type { ParsedVoucherRow } from '../import/mapping';
import { lightNormalize } from './rules';
import { anchorDate, listAccounts } from './repo';
import { addVoucherMove, voucherStock, type VoucherLine, type VoucherStock } from './vouchers';

/** Un buono segnato a mano può avere la data di qualche giorno prima o dopo quella del file. */
const MANUAL_DAYS = 5;

export interface VoucherImportFailure {
  date: string;
  description: string;
  cents: number;
  /** 'pochi' = in quel momento non c'erano abbastanza buoni; 'valore' = l'importo non è fatto di buoni interi. */
  reason: 'pochi' | 'valore';
}

export interface VoucherImportSummary {
  account_name: string;
  spent: { rows: number; count: number };
  /** Buoni arrivati o restituiti. */
  loaded: { rows: number; count: number };
  /** Già scalati da un import precedente. */
  already: number;
  /** Già segnati a mano: collegati alla riga del file, non scalati di nuovo. */
  matched: number;
  /** Righe fino alla data in cui i buoni sono stati contati: sono già dentro quel conteggio. */
  older: { rows: number; date: string } | null;
  failed: VoucherImportFailure[];
  before: number;
  after: number;
}

/** Conto di buoni pasto da proporre: l'unico che c'è, oppure quello con lo stesso nome o istituto del conto del file. */
export function suggestVoucherAccount(db: Db, accountId: number): number | null {
  const all = listAccounts(db);
  const meal = all.filter((a) => a.voucher === 'pasto' && a.id !== accountId);
  if (meal.length <= 1) return meal[0]?.id ?? null;
  const from = all.find((a) => a.id === accountId);
  const keys = [from?.name, from?.institution].map((k) => lightNormalize(k ?? '')).filter(Boolean);
  const same = meal.filter((a) => {
    const text = lightNormalize(`${a.name} ${a.institution ?? ''}`);
    return keys.some((k) => text.includes(k));
  });
  return same.length === 1 ? same[0].id : null;
}

/** Compone `cents` con buoni interi presi in ordine da `from`, senza superare le quantità; null se non si può. */
export function composeLines(cents: number, from: VoucherLine[]): VoucherLine[] | null {
  if (cents === 0) return [];
  const [first, ...rest] = from;
  if (!first) return null;
  for (let n = Math.min(first.n, Math.floor(cents / first.v)); n >= 0; n--) {
    const tail = composeLines(cents - n * first.v, rest);
    if (tail) return n ? [{ v: first.v, n }, ...tail] : tail;
  }
  return null;
}

/** Tagli del conto: prima quelli vecchi (si spendono per primi), poi il valore attuale. */
function linesOldFirst(st: VoucherStock): VoucherLine[] {
  const current = (l: VoucherLine) => (l.v === st.unit_cents ? 1 : 0);
  return [...st.lines].sort((a, b) => current(a) - current(b) || a.v - b.v);
}

function linesFor(st: VoucherStock, cents: number): VoucherLine[] | VoucherImportFailure['reason'] {
  const value = Math.abs(cents);
  const known = linesOldFirst(st);
  // quantità senza limite, dal valore attuale: serve per i buoni che arrivano e per capire se l'importo è fatto di buoni
  const values = [...new Set([...(st.unit_cents ? [st.unit_cents] : []), ...known.map((l) => l.v).reverse()])];
  const free = composeLines(value, values.map((v) => ({ v, n: Math.floor(value / v) })));
  if (cents > 0) return free ?? 'valore';
  return composeLines(value, known) ?? (free ? 'pochi' : 'valore');
}

/** Giorno (compreso) fino al quale i buoni in mano sono già stati contati. */
function countedUntil(db: Db, accountId: number): string {
  // senza una data scritta, vale il giorno in cui il conto è stato creato con "Quanti buoni hai oggi"
  return anchorDate(db, accountId)
    ?? db.get<{ d: string }>('SELECT substr(created_at, 1, 10) AS d FROM accounts WHERE id = ?', [accountId])!.d;
}

/** Scala (o carica) sul conto a buoni le righe del file. `batchId` lega i movimenti all'import, per annullarli insieme. */
export function importVoucherRows(db: Db, accountId: number, rows: ParsedVoucherRow[], batchId: number | null): VoucherImportSummary {
  return db.transaction(() => {
    const start = voucherStock(db, accountId);
    if (start?.mode !== 'pasto') throw new Error('Il conto scelto non è un conto di buoni pasto.');
    const name = db.get<{ name: string }>('SELECT name FROM accounts WHERE id = ?', [accountId])!.name;
    const until = countedUntil(db, accountId);
    const s: VoucherImportSummary = {
      account_name: name, spent: { rows: 0, count: 0 }, loaded: { rows: 0, count: 0 }, already: 0, matched: 0, older: null, failed: [], before: start.count, after: start.count,
    };
    // in ordine di data, e nello stesso giorno prima i buoni che arrivano
    const ordered = [...rows].sort((a, b) => a.date.localeCompare(b.date) || b.cents - a.cents);
    for (const r of ordered) {
      if (db.get('SELECT 1 AS x FROM transactions WHERE account_id = ? AND import_hash = ?', [accountId, r.import_hash])) {
        s.already++;
        continue;
      }
      if (r.date <= until) {
        s.older = { rows: (s.older?.rows ?? 0) + 1, date: until };
        continue;
      }
      const manual = db.get<{ id: number }>(
        `SELECT id FROM transactions
          WHERE account_id = ? AND amount_cents = ? AND import_hash IS NULL AND abs(julianday(date) - julianday(?)) <= ?
          ORDER BY abs(julianday(date) - julianday(?)), id LIMIT 1`,
        [accountId, r.cents, r.date, MANUAL_DAYS, r.date],
      );
      if (manual) {
        db.run('UPDATE transactions SET import_hash = ? WHERE id = ?', [r.import_hash, manual.id], false);
        s.matched++;
        continue;
      }
      const lines = linesFor(voucherStock(db, accountId)!, r.cents);
      if (typeof lines === 'string') {
        s.failed.push({ date: r.date, description: r.description, cents: r.cents, reason: lines });
        continue;
      }
      addVoucherMove(db, {
        account_id: accountId,
        date: r.date,
        lines,
        direction: r.cents < 0 ? 'spesa' : 'carico',
        description: r.description,
        refund: r.refund,
        imported: { hash: r.import_hash, batch_id: batchId },
      });
      const side = r.cents < 0 ? s.spent : s.loaded;
      side.rows++;
      side.count += lines.reduce((t, l) => t + l.n, 0);
    }
    s.after = voucherStock(db, accountId)!.count;
    return s;
  });
}

/** Cosa succederà ai buoni confermando: prova e annulla, come l'anteprima dell'import. */
export function previewVoucherRows(db: Db, accountId: number, rows: ParsedVoucherRow[]): VoucherImportSummary {
  return db.dryRun(() => importVoucherRows(db, accountId, rows, null));
}
