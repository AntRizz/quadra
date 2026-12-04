import { euro } from './money';
// Soldi prestati a persone (amici, parenti) o ricevuti in prestito, con le restituzioni.
// I movimenti bancari collegati (l'uscita del prestito, i bonifici di restituzione) non contano come
// spese o entrate: sono spostamenti di denaro che torna indietro. Si segnano con plan_ref
// "p:<id>:o" (movimento d'origine) o "p:<id>:m<idRestituzione>" e is_transfer = 1.
import type { Db } from '../db/database';
import { daysUntil } from './plans';
import { todayIso } from './dates';
import { normalizeDescription } from './rules';

export type PersonDirection = 'dato' | 'ricevuto';

export interface PersonLoan {
  id: number;
  person: string;
  direction: PersonDirection;
  amount_cents: number;
  date: string;
  due_date: string | null;
  note: string | null;
  closed: number;
  repaid_cents: number;
  residual_cents: number;
}

export interface PersonLoanMove {
  id: number;
  loan_id: number;
  date: string;
  amount_cents: number;
  note: string | null;
  tx_id: number | null;
}

export type PersonLoanInput = Pick<PersonLoan, 'person' | 'direction' | 'amount_cents' | 'date' | 'due_date' | 'note'>;

export function listPersonLoans(db: Db, includeClosed = true): PersonLoan[] {
  const rows = db.all<PersonLoan>(
    `SELECT l.*, COALESCE((SELECT SUM(m.amount_cents) FROM person_loan_moves m WHERE m.loan_id = l.id), 0) AS repaid_cents, 0 AS residual_cents
       FROM person_loans l ${includeClosed ? '' : 'WHERE l.closed = 0'}
      ORDER BY l.closed, COALESCE(l.due_date, '9999'), l.date DESC`,
  );
  return rows.map((r) => ({ ...r, residual_cents: Math.max(0, r.amount_cents - r.repaid_cents) }));
}

export function getPersonLoan(db: Db, id: number): PersonLoan | null {
  return listPersonLoans(db).find((l) => l.id === id) ?? null;
}

export function personNames(db: Db): string[] {
  return db.all<{ person: string }>('SELECT DISTINCT person FROM person_loans ORDER BY person').map((r) => r.person);
}

function linkTx(db: Db, txId: number, ref: string) {
  db.run('UPDATE transactions SET plan_ref = ?, is_transfer = 1, category_id = NULL, category_source = NULL, transfer_peer_id = NULL WHERE id = ?', [ref, txId], false);
}
function unlinkLike(db: Db, pattern: string) {
  db.run('UPDATE transactions SET plan_ref = NULL, is_transfer = 0 WHERE plan_ref LIKE ?', [pattern], false);
}

/** Crea o modifica. Con txId collega il movimento d'origine (l'uscita o l'entrata del prestito). */
export function savePersonLoan(db: Db, l: PersonLoanInput, id?: number, txId?: number): number {
  const params = [l.person.trim(), l.direction, Math.abs(l.amount_cents), l.date, l.due_date || null, l.note?.trim() || null];
  let loanId = id;
  db.transaction(() => {
    if (id) db.run('UPDATE person_loans SET person = ?, direction = ?, amount_cents = ?, date = ?, due_date = ?, note = ? WHERE id = ?', [...params, id], false);
    else {
      loanId = db.run('INSERT INTO person_loans (person, direction, amount_cents, date, due_date, note) VALUES (?, ?, ?, ?, ?, ?)', params, false);
    }
    if (txId) linkTx(db, txId, `p:${loanId}:o`);
    refreshClosed(db, loanId!);
  });
  return loanId!;
}

export function deletePersonLoan(db: Db, id: number) {
  db.transaction(() => {
    // le quote di una spesa condivisa tornano nella spesa (trigger tx_split_part_back), le entrate scritte da Quadra al saldo spariscono
    db.run('DELETE FROM transactions WHERE plan_ref LIKE ? AND (split_of IS NOT NULL OR (notes = ? AND import_batch_id IS NULL))', [`p:${id}:%`, SETTLE_NOTE], false);
    unlinkLike(db, `p:${id}:%`);
    db.run('DELETE FROM person_loans WHERE id = ?', [id], false);
  });
}

function refreshClosed(db: Db, id: number) {
  const l = db.get<{ amount_cents: number; repaid: number }>(
    'SELECT amount_cents, COALESCE((SELECT SUM(amount_cents) FROM person_loan_moves WHERE loan_id = ?), 0) AS repaid FROM person_loans WHERE id = ?',
    [id, id],
  );
  if (l) db.run('UPDATE person_loans SET closed = ? WHERE id = ?', [l.repaid >= l.amount_cents ? 1 : 0, id], false);
}

export function listMoves(db: Db, loanId: number): PersonLoanMove[] {
  return db.all<PersonLoanMove>(
    `SELECT m.*, (SELECT t.id FROM transactions t WHERE t.plan_ref = 'p:' || m.loan_id || ':m' || m.id) AS tx_id
       FROM person_loan_moves m WHERE m.loan_id = ? ORDER BY m.date, m.id`,
    [loanId],
  );
}

/** Registra una restituzione (anche parziale). Con txId la collega al movimento bancario. */
export function addRepayment(db: Db, loanId: number, amount_cents: number, date = todayIso(), note: string | null = null, txId?: number): number {
  return db.transaction(() => insertRepayment(db, loanId, amount_cents, date, note, txId));
}

function insertRepayment(db: Db, loanId: number, amount_cents: number, date: string, note: string | null, txId?: number): number {
  const moveId = db.run('INSERT INTO person_loan_moves (loan_id, date, amount_cents, note) VALUES (?, ?, ?, ?)', [loanId, date, Math.abs(amount_cents), note], false);
  if (txId) linkTx(db, txId, `p:${loanId}:m${moveId}`);
  refreshClosed(db, loanId);
  return moveId;
}

export function deleteRepayment(db: Db, loanId: number, moveId: number) {
  db.transaction(() => {
    db.run('DELETE FROM transactions WHERE plan_ref = ? AND notes = ? AND import_batch_id IS NULL', [`p:${loanId}:m${moveId}`, SETTLE_NOTE], false);
    unlinkLike(db, `p:${loanId}:m${moveId}`);
    db.run('DELETE FROM person_loan_moves WHERE id = ?', [moveId], false);
    refreshClosed(db, loanId);
  });
}

/** Toglie il collegamento tra un movimento e un prestito (la restituzione collegata viene eliminata). */
export function unlinkTransaction(db: Db, txId: number) {
  const ref = db.get<{ plan_ref: string | null }>('SELECT plan_ref FROM transactions WHERE id = ?', [txId])?.plan_ref;
  const m = ref && /^p:(\d+):(o|m(\d+))$/.exec(ref);
  if (!m) return;
  if (m[3]) deleteRepayment(db, Number(m[1]), Number(m[3]));
  else if (db.get('SELECT 1 FROM transactions WHERE id = ? AND split_of IS NOT NULL', [txId])) deletePersonLoan(db, Number(m[1])); // quota di una spesa condivisa
  else db.run('UPDATE transactions SET plan_ref = NULL, is_transfer = 0 WHERE id = ?', [txId]);
}

/** Prestito collegato a un movimento, se c'è. */
export function loanOfTransaction(db: Db, planRef: string | null | undefined): { loan: PersonLoan; role: 'origine' | 'restituzione' } | null {
  const m = planRef && /^p:(\d+):(o|m\d+)$/.exec(planRef);
  if (!m) return null;
  const loan = getPersonLoan(db, Number(m[1]));
  return loan ? { loan, role: m[2] === 'o' ? 'origine' : 'restituzione' } : null;
}

export interface PeopleTotals {
  credits_cents: number; // ti devono
  debts_cents: number; // devi
}

export function peopleTotals(db: Db): PeopleTotals {
  const open = listPersonLoans(db, false);
  return {
    credits_cents: open.filter((l) => l.direction === 'dato').reduce((s, l) => s + l.residual_cents, 0),
    debts_cents: open.filter((l) => l.direction === 'ricevuto').reduce((s, l) => s + l.residual_cents, 0),
  };
}

/** Il nome compare nella descrizione? Tutte le parole del nome (di almeno 3 lettere), in qualunque ordine. */
export function nameInDescription(person: string, description: string): boolean {
  const words = normalizeDescription(person).split(' ').filter((w) => w.length >= 3);
  if (!words.length) return false;
  const desc = ` ${normalizeDescription(description)} `;
  return words.every((w) => desc.includes(` ${w} `));
}

/**
 * Tra i movimenti nuovi riconosce le restituzioni: il nome della persona nella descrizione, il verso
 * giusto (ti restituiscono = entrata; restituisci tu = uscita) e un importo non oltre il residuo (+1 €).
 */
export function matchPeople(db: Db, txIds: number[]): number {
  if (!txIds.length) return 0;
  const open = listPersonLoans(db, false);
  if (!open.length) return 0;
  const txs = db.all<{ id: number; date: string; amount_cents: number; description: string }>(
    `SELECT id, date, amount_cents, description FROM transactions
      WHERE id IN (${txIds.map(() => '?').join(',')}) AND plan_ref IS NULL AND transfer_peer_id IS NULL ORDER BY date`,
    txIds,
  );
  let n = 0;
  db.transaction(() => {
    for (const t of txs) {
      const loan = open.find(
        (l) => l.residual_cents > 0 && t.date >= l.date && (l.direction === 'dato' ? t.amount_cents > 0 : t.amount_cents < 0) && Math.abs(t.amount_cents) <= l.residual_cents + 100 && nameInDescription(l.person, t.description),
      );
      if (!loan) continue;
      const amount = Math.min(Math.abs(t.amount_cents), loan.residual_cents);
      insertRepayment(db, loan.id, amount, t.date, null, t.id);
      loan.residual_cents -= amount;
      n++;
    }
  });
  return n;
}

export function peopleAlerts(db: Db, today = todayIso()): { level: 'rosso' | 'arancio'; text: string }[] {
  const out: { level: 'rosso' | 'arancio'; text: string }[] = [];
  const eur = (c: number) => euro(c / 100);
  for (const l of listPersonLoans(db, false)) {
    if (!l.due_date || l.residual_cents <= 0) continue;
    const d = daysUntil(l.due_date, today);
    const what = l.direction === 'dato' ? `${l.person} deve restituirti ${eur(l.residual_cents)}` : `Devi restituire ${eur(l.residual_cents)} a ${l.person}`;
    if (d < 0) out.push({ level: 'rosso', text: `${what}: scaduto da ${-d} ${-d === 1 ? 'giorno' : 'giorni'}` });
    else if (d <= 3) out.push({ level: 'arancio', text: `${what}: ${d === 0 ? 'oggi' : d === 1 ? 'domani' : `entro ${d} giorni`}` });
  }
  return out;
}

// ---------- Spesa condivisa ----------
// Ho pagato io per più persone (es. pizza 30 €): la parte degli altri diventa un credito verso ciascuno.
// Il movimento si divide come uno scontrino: all'originale resta la mia parte (con la sua categoria),
// ogni quota altrui è una parte (split_of) fuori dalle spese, collegata al credito con plan_ref "p:<id>:o".
// Se il credito è tutto l'importo, è il movimento intero a diventare l'origine del credito.
// Quando l'amico paga, saldo il credito su un conto: Quadra scrive l'entrata (che non conta come entrata
// vera, perché sono soldi che tornano) e chiude il credito. Si riconosce dalla nota SETTLE_NOTE.

export const SETTLE_NOTE = 'Scritto da Quadra al saldo del credito';

export interface ShareInput {
  person: string;
  amount_cents: number;
}

export class ShareError extends Error {}

export interface SharedCredit {
  loan: PersonLoan;
  /** movimento che porta la quota (la parte, o il movimento intero) */
  tx_id: number;
}

/** Crediti nati da questo movimento (sue parti condivise, o il movimento stesso). */
export function sharedCredits(db: Db, txId: number): SharedCredit[] {
  const rows = db.all<{ id: number; plan_ref: string }>(
    `SELECT id, plan_ref FROM transactions
      WHERE (id = ? OR split_of = ?) AND plan_ref LIKE 'p:%:o' ORDER BY id`,
    [txId, txId],
  );
  const out: SharedCredit[] = [];
  for (const r of rows) {
    const m = /^p:(\d+):o$/.exec(r.plan_ref);
    const loan = m ? getPersonLoan(db, Number(m[1])) : null;
    if (loan && loan.direction === 'dato') out.push({ loan, tx_id: r.id });
  }
  return out;
}

/** Movimento d'origine di un credito, se c'è (il movimento pagato, non la parte). */
export function originOfLoan(db: Db, loanId: number): { id: number; date: string; description: string; account_id: number; total_cents: number } | null {
  const r = db.get<{ id: number; split_of: number | null }>("SELECT id, split_of FROM transactions WHERE plan_ref = ? ORDER BY id LIMIT 1", [`p:${loanId}:o`]);
  if (!r) return null;
  const id = r.split_of ?? r.id;
  const t = db.get<{ id: number; date: string; description: string; account_id: number }>('SELECT id, date, description, account_id FROM transactions WHERE id = ?', [id]);
  if (!t) return null;
  const tot = db.get<{ s: number }>('SELECT (SELECT amount_cents FROM transactions WHERE id = ?) + COALESCE((SELECT SUM(amount_cents) FROM transactions WHERE split_of = ?), 0) AS s', [id, id]);
  return { ...t, total_cents: Number(tot?.s ?? 0) };
}

/**
 * Segna come condivisa una spesa già salvata: un credito per ogni persona.
 * Le quote si aggiungono a quelle già presenti; insieme devono lasciare almeno un centesimo a me,
 * tranne quando c'è una sola persona e la spesa era tutta per lei.
 */
export function shareExpense(db: Db, txId: number, shares: ShareInput[], note?: string | null): number[] {
  const tx = db.get<{ id: number; account_id: number; date: string; amount_cents: number; description: string; is_transfer: number; split_of: number | null; plan_ref: string | null; job_id: number | null }>(
    'SELECT id, account_id, date, amount_cents, description, is_transfer, split_of, plan_ref, job_id FROM transactions WHERE id = ?',
    [txId],
  );
  if (!tx) throw new ShareError('Movimento non trovato.');
  if (tx.amount_cents >= 0) throw new ShareError('Si condivide una spesa (un’uscita).');
  if (tx.split_of != null) throw new ShareError('Apri il movimento intero per condividerlo.');
  if (tx.is_transfer || tx.plan_ref) throw new ShareError('Questo movimento è già un giroconto o un prestito.');
  const clean = shares.map((s) => ({ person: s.person.trim(), amount_cents: Math.abs(Math.round(s.amount_cents)) })).filter((s) => s.person || s.amount_cents);
  if (!clean.length) throw new ShareError('Scrivi almeno un nome e quanto ti deve.');
  if (clean.some((s) => !s.person)) throw new ShareError('Manca il nome di una persona.');
  if (clean.some((s) => s.amount_cents <= 0)) throw new ShareError(`Manca quanto ti deve ${clean.find((s) => s.amount_cents <= 0)!.person}.`);
  const mine = -tx.amount_cents; // quanto resta oggi all'originale
  const sum = clean.reduce((s, x) => s + x.amount_cents, 0);
  const whole = clean.length === 1 && sum === mine;
  if (sum > mine || (sum === mine && !whole)) throw new ShareError(`Le quote (${euro(sum / 100)}) superano la spesa: deve restare almeno un centesimo per te, oppure una sola persona per tutto.`);
  if (whole && db.get('SELECT 1 FROM transactions WHERE split_of = ?', [txId])) throw new ShareError('Il movimento è già diviso: la quota deve lasciare qualcosa a te.');
  const what = (note ?? tx.description).trim() || null;
  const ids: number[] = [];
  db.transaction(() => {
    for (const s of clean) {
      const loanId = db.run('INSERT INTO person_loans (person, direction, amount_cents, date, due_date, note) VALUES (?, ?, ?, ?, NULL, ?)', [s.person, 'dato', s.amount_cents, tx.date, what], false);
      ids.push(loanId);
      if (whole) {
        linkTx(db, txId, `p:${loanId}:o`);
      } else {
        db.run(
          `INSERT INTO transactions (account_id, date, amount_cents, description, category_id, notes, split_of, is_transfer, plan_ref, job_id)
           VALUES (?, ?, ?, ?, NULL, ?, ?, 1, ?, ?)`,
          [tx.account_id, tx.date, -s.amount_cents, tx.description, `Quota di ${s.person}`, txId, `p:${loanId}:o`, tx.job_id],
          false,
        );
        db.run('UPDATE transactions SET amount_cents = amount_cents + ? WHERE id = ?', [s.amount_cents, txId], false);
      }
    }
  });
  return ids;
}

/** Quote uguali: totale diviso tra me e le altre persone (i centesimi in più restano a me). */
export function equalShares(total_cents: number, others: number): number {
  if (others <= 0) return 0;
  return Math.floor(Math.abs(total_cents) / (others + 1));
}

/** Movimenti già sul conto che possono essere il pagamento dell'amico: entrate non collegate, dopo la spesa, importo fino al residuo. */
export function settleCandidates(db: Db, loanId: number): { id: number; date: string; description: string; amount_cents: number; account: string }[] {
  const l = getPersonLoan(db, loanId);
  if (!l || l.residual_cents <= 0) return [];
  return db.all(
    `SELECT t.id, t.date, t.description, t.amount_cents, a.name AS account FROM transactions t JOIN accounts a ON a.id = t.account_id
      WHERE t.amount_cents > 0 AND t.amount_cents <= ? AND t.date >= ? AND t.plan_ref IS NULL AND t.transfer_peer_id IS NULL AND t.is_transfer = 0
      ORDER BY (t.amount_cents = ?) DESC, t.date DESC LIMIT 4`,
    [l.residual_cents, l.date, l.residual_cents],
  );
}

/**
 * L'amico ha pagato: scrivo l'entrata sul conto scelto (fuori da entrate e spese) e la registro come
 * restituzione. Senza importo salda tutto il residuo. Restituisce l'id del movimento creato.
 */
export function settleOnAccount(db: Db, loanId: number, accountId: number, date = todayIso(), amount_cents?: number): number {
  const l = getPersonLoan(db, loanId);
  if (!l) throw new ShareError('Credito non trovato.');
  if (l.residual_cents <= 0) throw new ShareError('Questo credito è già saldato.');
  const c = Math.min(Math.abs(amount_cents ?? l.residual_cents), l.residual_cents);
  if (c <= 0) throw new ShareError('Importo non valido.');
  const sign = l.direction === 'dato' ? 1 : -1;
  return db.transaction(() => {
    const txId = db.run(
      'INSERT INTO transactions (account_id, date, amount_cents, description, notes) VALUES (?, ?, ?, ?, ?)',
      [accountId, date, sign * c, `${l.direction === 'dato' ? 'Restituzione da' : 'Restituzione a'} ${l.person}${l.note ? ` · ${l.note}` : ''}`, SETTLE_NOTE],
      false,
    );
    insertRepayment(db, loanId, c, date, null, txId);
    return txId;
  });
}

/** Quando: "oggi", "ieri" o "il 3 dicembre" (con l'anno se diverso da quello di oggi). */
export function whenWords(date: string, today = todayIso()): string {
  const d = new Date(`${date}T12:00:00Z`).getTime();
  const t = new Date(`${today}T12:00:00Z`).getTime();
  const days = Math.round((t - d) / 86_400_000);
  if (days === 0) return 'oggi';
  if (days === 1) return 'ieri';
  const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
  const day = Number(date.slice(8, 10));
  return `${day === 1 || day === 8 || day === 11 ? "l'" : 'il '}${day} ${MESI[Number(date.slice(5, 7)) - 1]}${date.slice(0, 4) !== today.slice(0, 4) ? ` ${date.slice(0, 4)}` : ''}`;
}

/** Nome del profilo (configurazione guidata), altrimenti quello per i giroconti; vuoto se non c'è. */
export function myName(db: Db): string {
  try {
    const p = JSON.parse(db.getMeta('profile') ?? 'null') as { name?: string } | null;
    if (p?.name?.trim()) return p.name.trim();
  } catch { /* profilo illeggibile: si usa l'altro nome */ }
  return (db.getMeta('owner_name') ?? '').trim();
}

/**
 * Messaggio per WhatsApp (testo voluto da Anto, 04/12):
 * "Ciao Marco, ieri ci siamo divertiti! Ricordati poi di mandarmi 15,00 € per Pizza. Grazie,
 *  Dall'app Quadra di Anto"
 */
export function creditMessage(l: Pick<PersonLoan, 'person' | 'note' | 'date' | 'residual_cents'>, from = '', today = todayIso()): string {
  const quando = whenWords(l.date, today);
  const what = l.note?.trim() ? ` per ${l.note.trim()}` : '';
  return `Ciao ${l.person.trim()}, ${quando} ci siamo divertiti! Ricordati poi di mandarmi ${euro(l.residual_cents / 100)}${what}. Grazie,\nDall'app Quadra${from.trim() ? ` di ${from.trim()}` : ''}`;
}
