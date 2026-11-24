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
  const eur = (c: number) => (c / 100).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' });
  for (const l of listPersonLoans(db, false)) {
    if (!l.due_date || l.residual_cents <= 0) continue;
    const d = daysUntil(l.due_date, today);
    const what = l.direction === 'dato' ? `${l.person} deve restituirti ${eur(l.residual_cents)}` : `Devi restituire ${eur(l.residual_cents)} a ${l.person}`;
    if (d < 0) out.push({ level: 'rosso', text: `${what}: scaduto da ${-d} ${-d === 1 ? 'giorno' : 'giorni'}` });
    else if (d <= 3) out.push({ level: 'arancio', text: `${what}: ${d === 0 ? 'oggi' : d === 1 ? 'domani' : `entro ${d} giorni`}` });
  }
  return out;
}
