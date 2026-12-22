// Conti a buoni (1.14): buoni pasto contati in buoni interi e welfare speso a voucher di taglio variabile.
// L'importo in € di ogni movimento resta sempre taglio × quantità: saldi, liquidità, patrimonio e report
// continuano a leggere solo gli euro. I buoni sono un dettaglio in più sul conto e sui movimenti.
import type { Db } from '../db/database';
import { isIsoDate, todayIso } from './dates';
import { ensureTag, setTxTags } from './extras';
import { balanceAt, newerFixedBalance, setBalanceOn } from './repo';
import type { VoucherMode } from './types';

/** Una riga taglio × quantità: v = valore del buono in centesimi, n = quanti (con il segno del movimento). */
export interface VoucherLine {
  v: number;
  n: number;
}

export const VOUCHER_LABEL: Record<VoucherMode, string> = { pasto: 'Buoni pasto', welfare: 'Welfare' };
/** Etichetta messa in automatico sui movimenti del conto. */
export const VOUCHER_TAG: Record<VoucherMode, string> = { pasto: 'Buoni pasto', welfare: 'Welfare' };
/** Categoria automatica: entrate e spese. */
const CATEGORY: Record<VoucherMode, { in: [string, string]; out: [string, string] }> = {
  pasto: { in: ['Entrate da lavoro', 'Buoni pasto'], out: ['Spese con buoni', 'Buoni pasto'] },
  welfare: { in: ['Entrate da lavoro', 'Welfare aziendale'], out: ['Spese con buoni', 'Welfare'] },
};

export function parseLines(raw: string | null | undefined): VoucherLine[] {
  if (!raw) return [];
  try {
    const l = JSON.parse(raw) as unknown;
    if (!Array.isArray(l)) return [];
    return l
      .map((x) => ({ v: Math.round(Number((x as VoucherLine).v)), n: Math.round(Number((x as VoucherLine).n)) }))
      .filter((x) => Number.isFinite(x.v) && Number.isFinite(x.n) && x.v > 0 && x.n !== 0);
  } catch {
    return [];
  }
}

export const linesTotal = (lines: VoucherLine[]) => lines.reduce((s, l) => s + l.v * l.n, 0);

/** Somma le righe per taglio (dal più piccolo); tiene solo i tagli con quantità diversa da zero. */
export function mergeLines(lines: VoucherLine[]): VoucherLine[] {
  const m = new Map<number, number>();
  for (const l of lines) m.set(l.v, (m.get(l.v) ?? 0) + l.n);
  return [...m.entries()].filter(([, n]) => n !== 0).map(([v, n]) => ({ v, n })).sort((a, b) => a.v - b.v);
}

/** "3 da 8 €" / "1 da 25 € + 3 da 50 €". */
export function describeLines(lines: VoucherLine[]): string {
  return lines.map((l) => `${Math.abs(l.n)} da ${euro(l.v)}`).join(' + ');
}

function euro(cents: number): string {
  const e = cents / 100;
  return `${Number.isInteger(e) ? e : e.toFixed(2).replace('.', ',')} €`;
}

export const buoni = (n: number) => (Math.abs(n) === 1 ? `${n} buono` : `${n} buoni`);

// ---------- Situazione del conto ----------

export interface VoucherAccount {
  id: number;
  name: string;
  voucher: VoucherMode;
  unit_cents: number | null;
  balance_cents: number;
}

export interface VoucherStock {
  mode: VoucherMode;
  unit_cents: number | null;
  /** Buoni in mano per taglio (solo quantità positive). */
  lines: VoucherLine[];
  /** Totale dei buoni in mano. */
  count: number;
  balance_cents: number;
  /** Parte del saldo che non corrisponde a buoni (movimenti in € cambiati a mano, welfare in €). */
  loose_cents: number;
  /** Tagli già usati per spendere (welfare), dal più usato. */
  used_values: number[];
}

function accountRow(db: Db, accountId: number) {
  return db.get<{ id: number; name: string; voucher: VoucherMode | null; unit_cents: number | null; voucher_base: string | null; b: number }>(
    `SELECT a.id, a.name, a.voucher, a.unit_cents, a.voucher_base,
            a.opening_balance_cents + COALESCE((SELECT SUM(amount_cents) FROM transactions WHERE account_id = a.id), 0) AS b
       FROM accounts a WHERE a.id = ?`,
    [accountId],
  );
}

export function voucherStock(db: Db, accountId: number): VoucherStock | null {
  const a = accountRow(db, accountId);
  if (!a?.voucher) return null;
  const moves = db
    .all<{ vouchers: string | null }>('SELECT vouchers FROM transactions WHERE account_id = ? AND vouchers IS NOT NULL', [accountId])
    .map((r) => parseLines(r.vouchers));
  const all = mergeLines([...parseLines(a.voucher_base), ...moves.flat()]);
  const lines = all.filter((l) => l.n > 0);
  const balance = Number(a.b);
  // welfare: il credito è in €, i voucher sono solo il modo in cui si spende
  const counted = a.voucher === 'pasto' ? linesTotal(all) : 0;
  const freq = new Map<number, number>();
  for (const l of moves.flat()) if (l.n < 0) freq.set(l.v, (freq.get(l.v) ?? 0) + 1);
  return {
    mode: a.voucher,
    unit_cents: a.unit_cents == null ? null : Number(a.unit_cents),
    lines: a.voucher === 'pasto' ? lines : [],
    count: a.voucher === 'pasto' ? lines.reduce((s, l) => s + l.n, 0) : 0,
    balance_cents: balance,
    loose_cents: balance - counted,
    used_values: [...freq.entries()].sort((x, y) => y[1] - x[1] || x[0] - y[0]).map(([v]) => v),
  };
}

/** Numero di buoni pasto per conto (per l'elenco dei conti). */
export function voucherCounts(db: Db): Map<number, number> {
  const out = new Map<number, number>();
  for (const r of db.all<{ id: number }>("SELECT id FROM accounts WHERE voucher = 'pasto'")) {
    out.set(r.id, voucherStock(db, r.id)?.count ?? 0);
  }
  return out;
}

// ---------- Impostare il conto ----------

export class VoucherError extends Error {}

export interface VoucherSetup {
  mode: VoucherMode;
  /** Valore del buono pasto (obbligatorio per 'pasto'). */
  unit_cents?: number | null;
  /** Buoni pasto in mano oggi (per 'pasto'). */
  count?: number;
}

/**
 * Proposta per un conto che passa a buoni: quanti buoni sono il saldo di oggi e se resta un avanzo.
 * Es. 165 € con buoni da 8 € → 20 buoni e 5 € che non tornano.
 */
export function suggestCount(balanceCents: number, unitCents: number): { count: number; rest_cents: number } {
  if (unitCents <= 0) return { count: 0, rest_cents: balanceCents };
  const count = Math.max(0, Math.floor(balanceCents / unitCents));
  return { count, rest_cents: balanceCents - count * unitCents };
}

/**
 * Passa un conto a buoni (o ne cambia i dati). Per i buoni pasto il saldo diventa buoni × valore:
 * se non tornava si allinea come "Allinea al saldo della banca" (correzione del saldo iniziale, nessun
 * movimento nei report). I movimenti già presenti restano com'erano.
 * Restituisce la correzione applicata al saldo, in centesimi.
 */
export function setupVoucherAccount(db: Db, accountId: number, s: VoucherSetup, today = todayIso()): number {
  const a = accountRow(db, accountId);
  if (!a) throw new VoucherError('Conto non trovato.');
  if (s.mode === 'welfare') {
    db.run("UPDATE accounts SET kind = 'buoni', voucher = 'welfare', unit_cents = NULL WHERE id = ?", [accountId]);
    return 0;
  }
  const unit = Math.round(Number(s.unit_cents));
  const count = Math.round(Number(s.count ?? 0));
  if (!(unit > 0)) throw new VoucherError('Scrivi quanto vale un buono (es. 8,00).');
  if (!(count >= 0)) throw new VoucherError('Il numero di buoni non può essere negativo.');
  const newer = newerFixedBalance(db, accountId, today);
  if (newer) throw new VoucherError(`Il conto ha un saldo fissato a una data futura (${newer}): correggilo prima.`);
  return db.transaction(() => {
    db.run("UPDATE accounts SET kind = 'buoni', voucher = 'pasto', unit_cents = ?, voucher_base = NULL WHERE id = ?", [unit, accountId], false);
    // buoni già caricati o spesi a buoni restano; la base copre il resto del saldo di oggi
    const moved = mergeLines(
      db.all<{ vouchers: string }>('SELECT vouchers FROM transactions WHERE account_id = ? AND vouchers IS NOT NULL', [accountId]).flatMap((r) => parseLines(r.vouchers)),
    );
    const movedCount = moved.reduce((t, l) => t + l.n, 0);
    const baseCount = count - movedCount;
    const base = baseCount ? [{ v: unit, n: baseCount }] : [];
    db.run('UPDATE accounts SET voucher_base = ? WHERE id = ?', [base.length ? JSON.stringify(base) : null, accountId], false);
    const target = linesTotal(base) + linesTotal(moved);
    // movimenti con date future restano fuori dal saldo di oggi
    const future = Number(a.b) - balanceAt(db, accountId, today);
    // si fissa anche se il saldo tornava già: un import successivo sa che i buoni erano contati a oggi
    return setBalanceOn(db, accountId, today, target - future);
  });
}

/** Nuovo valore del buono pasto, per i buoni che arriveranno. Quelli già in mano tengono il loro. */
export function setUnitValue(db: Db, accountId: number, unitCents: number) {
  if (!(unitCents > 0)) throw new VoucherError('Scrivi quanto vale un buono (es. 8,00).');
  db.run("UPDATE accounts SET unit_cents = ? WHERE id = ? AND voucher = 'pasto'", [Math.round(unitCents), accountId]);
}

/** Torna a un conto in € (i dati dei buoni sui movimenti restano, ma non si mostrano più). */
export function clearVoucherAccount(db: Db, accountId: number) {
  db.run('UPDATE accounts SET voucher = NULL, unit_cents = NULL, voucher_base = NULL WHERE id = ?', [accountId]);
}

/** Buoni in mano al momento della creazione del conto (configurazione guidata o nuovo conto). */
export function setOpeningVouchers(db: Db, accountId: number, mode: VoucherMode, unitCents: number | null, count: number) {
  const base = mode === 'pasto' && unitCents && count > 0 ? JSON.stringify([{ v: unitCents, n: count }]) : null;
  db.run("UPDATE accounts SET kind = 'buoni', voucher = ?, unit_cents = ?, voucher_base = ? WHERE id = ?", [mode, mode === 'pasto' ? unitCents : null, base, accountId]);
}

// ---------- Movimenti a buoni ----------

function categoryId(db: Db, group: string, child: string, kind: 'uscita' | 'entrata'): number {
  let gid = db.get<{ id: number }>('SELECT id FROM categories WHERE parent_id IS NULL AND name = ? AND kind = ?', [group, kind])?.id;
  if (!gid) gid = db.run('INSERT INTO categories (name, parent_id, kind) VALUES (?, NULL, ?)', [group, kind], false);
  const id = db.get<{ id: number }>('SELECT id FROM categories WHERE parent_id = ? AND name = ?', [gid, child])?.id;
  return id ?? db.run('INSERT INTO categories (name, parent_id, kind) VALUES (?, ?, ?)', [child, gid, kind], false);
}

export interface VoucherMoveInput {
  account_id: number;
  date: string;
  /** Buoni pasto: quanti (al valore attuale se `lines` manca). */
  count?: number;
  /** Righe taglio × quantità, sempre positive: il verso lo dà `direction`. */
  lines?: VoucherLine[];
  /** Welfare in entrata: importo in €. */
  amount_cents?: number;
  direction: 'carico' | 'spesa';
  description?: string;
  notes?: string | null;
  /** Buoni restituiti da un pagamento rimborsato: carico che riduce le spese, non un'entrata. */
  refund?: boolean;
  /** Movimento letto da un file: impronta per non ripeterlo e import a cui appartiene (per annullarlo). */
  imported?: { hash: string; batch_id: number | null };
}

/**
 * Carico o spesa su un conto a buoni, con categoria ed etichetta automatiche.
 * Buoni pasto: sempre buoni interi, mai più di quelli in mano per quel taglio.
 * Welfare: l'entrata è in €, la spesa a voucher (taglio × quantità) entro il credito.
 */
export function addVoucherMove(db: Db, m: VoucherMoveInput): number {
  if (!isIsoDate(m.date)) throw new VoucherError('Data non valida.');
  const st = voucherStock(db, m.account_id);
  if (!st) throw new VoucherError('Il conto non è un conto a buoni.');
  const out = m.direction === 'spesa';
  let lines: VoucherLine[] = [];
  let amount: number;
  if (st.mode === 'welfare' && !out) {
    amount = Math.round(Number(m.amount_cents ?? 0));
    if (!(amount > 0)) throw new VoucherError('Scrivi quanto ti è arrivato in welfare.');
  } else {
    const raw = m.lines ?? (m.count ? [{ v: st.unit_cents ?? 0, n: m.count }] : []);
    for (const l of raw) {
      if (!Number.isInteger(l.n) || l.n <= 0) throw new VoucherError('I buoni si contano interi: scrivi 1, 2, 3…');
      if (!Number.isInteger(l.v) || l.v <= 0) throw new VoucherError('Scrivi il valore del buono.');
    }
    lines = mergeLines(raw);
    if (!lines.length) throw new VoucherError('Scrivi quanti buoni.');
    amount = linesTotal(lines);
    if (out && st.mode === 'pasto') {
      for (const l of lines) {
        const have = st.lines.find((x) => x.v === l.v)?.n ?? 0;
        if (l.n > have) throw new VoucherError(`Hai solo ${buoni(have)} da ${euro(l.v)}.`);
      }
    }
    if (out && st.mode === 'welfare' && amount > st.balance_cents) {
      throw new VoucherError(`Il credito welfare è di ${euro(st.balance_cents)}: non basta per ${euro(amount)}.`);
    }
  }
  const sign = out ? -1 : 1;
  const spending = out || !!m.refund;
  const cat = CATEGORY[st.mode][spending ? 'out' : 'in'];
  const desc =
    m.description?.trim() ||
    (st.mode === 'pasto'
      ? `${out ? 'Spesa con' : 'Carico'} ${buoni(lines.reduce((s, l) => s + l.n, 0))} pasto`
      : out
        ? `Voucher welfare${m.notes?.trim() ? `: ${m.notes.trim()}` : ''}`
        : 'Credito welfare');
  return db.transaction(() => {
    const id = db.run(
      `INSERT INTO transactions (account_id, date, amount_cents, description, category_id, category_source, notes, vouchers, import_hash, import_batch_id)
       VALUES (?, ?, ?, ?, ?, 'manuale', ?, ?, ?, ?)`,
      [
        m.account_id,
        m.date,
        sign * amount,
        desc,
        categoryId(db, cat[0], cat[1], spending ? 'uscita' : 'entrata'),
        m.notes?.trim() || null,
        lines.length ? JSON.stringify(lines.map((l) => ({ v: l.v, n: sign * l.n }))) : null,
        m.imported?.hash ?? null,
        m.imported?.batch_id ?? null,
      ],
      false,
    );
    setTxTags(db, id, [ensureTag(db, VOUCHER_TAG[st.mode])]);
    return id;
  });
}

/**
 * Quali buoni pasto usare per spenderne `count`: prima i più vecchi di valore diverso da quello attuale
 * (di solito scadono prima), poi quelli al valore attuale.
 */
export function pickToSpend(st: VoucherStock, count: number): VoucherLine[] {
  const order = [...st.lines].sort((a, b) => (a.v === st.unit_cents ? 1 : 0) - (b.v === st.unit_cents ? 1 : 0) || a.v - b.v);
  const out: VoucherLine[] = [];
  let left = count;
  for (const l of order) {
    if (left <= 0) break;
    const n = Math.min(l.n, left);
    out.push({ v: l.v, n });
    left -= n;
  }
  return left > 0 ? [] : mergeLines(out);
}
