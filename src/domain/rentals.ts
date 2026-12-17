// Affitti e noleggi: contratti con canone periodico (affitto di casa, noleggio auto a lungo termine,
// altri noleggi). Il canone è una scadenza ricorrente (kind 'affitto' o 'noleggio') che finisce alla
// fine del contratto; promemoria di disdetta, riscatto e restituzione della cauzione sono scadenze
// singole collegate, rifatte a ogni modifica. Così tutto entra nel piano e nella liquidità libera.
import type { Db } from '../db/database';
import { addMonths, daysBetween, todayIso } from './dates';
import { RECURRENCES, type Recurrence, type Reminder } from './plans';

export type RentalType = 'casa' | 'auto' | 'altro';
export const RENTAL_TYPES: { value: RentalType; label: string; hint: string }[] = [
  { value: 'casa', label: 'Affitto casa', hint: 'Casa, box, terreno o locale che prendi in affitto' },
  { value: 'auto', label: 'Noleggio auto', hint: 'Noleggio a lungo termine o leasing di auto, furgone, trattore' },
  { value: 'altro', label: 'Altro noleggio', hint: 'Attrezzature, macchinari, posto barca, magazzino…' },
];

export interface RentalDetails {
  type: RentalType;
  start_date: string | null; // inizio contratto
  deposit_cents: number; // deposito cauzionale versato (da riavere a fine contratto)
  upfront_cents: number; // anticipo iniziale (noleggio)
  notice_months: number; // preavviso di disdetta
  tacit_renewal: boolean; // si rinnova da solo se non disdici
  renewal_months: number; // durata del rinnovo (es. 4+4: 48)
  extra_cents: number; // spese accessorie per rata (condominio, utenze a forfait), già comprese nel canone? no: in più
  istat: boolean; // aggiornamento ISTAT annuale del canone
  km_year: number; // km inclusi all'anno (auto)
  extra_km_cents: number; // costo per km in più, in centesimi
  buyout_cents: number; // riscatto finale (auto/altro)
  buyout_planned: boolean; // prevedi di riscattare: entra nel piano
  contract_end: string | null; // fine contratto (anche con rinnovo tacito, per la disdetta)
  linked: number[]; // scadenze collegate (disdetta, riscatto, cauzione)
}

export interface Rental {
  id: number;
  title: string;
  kind: 'affitto' | 'noleggio';
  amount_cents: number; // canone senza le spese in più (positivo)
  recurrence: Recurrence;
  account_id: number | null;
  category_id: number | null;
  due_date: string; // prossimo canone
  end_date: string | null; // fine contratto
  done: boolean;
  d: RentalDetails;
}

export interface RentalInput {
  title: string;
  amount_cents: number;
  recurrence: Recurrence;
  account_id: number | null;
  category_id?: number | null;
  due_date: string;
  end_date: string | null;
  details: Omit<RentalDetails, 'linked' | 'contract_end'>;
}

export const emptyDetails = (type: RentalType): Omit<RentalDetails, 'linked' | 'contract_end'> => ({
  type, start_date: null, deposit_cents: 0, upfront_cents: 0, notice_months: type === 'casa' ? 6 : 0, tacit_renewal: type === 'casa',
  renewal_months: type === 'casa' ? 48 : 0, extra_cents: 0, istat: false, km_year: 0, extra_km_cents: 0, buyout_cents: 0, buyout_planned: false,
});

function parse(r: Reminder): Rental {
  let d: RentalDetails;
  try {
    d = { ...emptyDetails('altro'), linked: [], contract_end: null, ...(JSON.parse(r.details ?? '{}') as Partial<RentalDetails>) };
  } catch {
    d = { ...emptyDetails('altro'), linked: [], contract_end: null };
  }
  return {
    // nel piano c'è canone + spese; qui il canone da solo
    id: r.id, title: r.title, kind: r.kind === 'affitto' ? 'affitto' : 'noleggio', amount_cents: -(r.amount_cents ?? 0) - (d.extra_cents || 0), recurrence: r.recurrence,
    account_id: r.account_id, category_id: r.category_id, due_date: r.due_date, end_date: r.end_date ?? null, done: !!r.done, d,
  };
}

export function listRentals(db: Db): Rental[] {
  return db.all<Reminder>("SELECT * FROM reminders WHERE kind IN ('affitto', 'noleggio') ORDER BY done, due_date").map(parse);
}

export function getRental(db: Db, id: number): Rental | null {
  const r = db.get<Reminder>('SELECT * FROM reminders WHERE id = ?', [id]);
  return r && (r.kind === 'affitto' || r.kind === 'noleggio') ? parse(r) : null;
}

/** Data entro cui disdire (fine contratto meno il preavviso). */
export function noticeDate(r: Pick<Rental, 'end_date'> & { d: Pick<RentalDetails, 'notice_months' | 'contract_end'> }): string | null {
  const end = r.d.contract_end ?? r.end_date;
  return end && r.d.notice_months > 0 ? addMonths(end, -r.d.notice_months) : null;
}

/** Canone per rata comprese le spese accessorie. */
export const rentPerPayment = (r: Pick<Rental, 'amount_cents'> & { d: Pick<RentalDetails, 'extra_cents'> }) => r.amount_cents + (r.d.extra_cents || 0);

export function monthlyCost(r: Rental): number {
  const m = RECURRENCES.find((x) => x.value === r.recurrence)?.months || 1;
  return Math.round(rentPerPayment(r) / m);
}

/** Quanto resta da pagare fino a fine contratto (canoni + riscatto se previsto). */
export function remainingCost(r: Rental, today = todayIso()): { payments: number; cents: number } | null {
  if (!r.end_date || r.done) return null;
  const step = RECURRENCES.find((x) => x.value === r.recurrence)?.months || 0;
  if (!step) return null;
  const day = Number(r.due_date.slice(8, 10));
  let n = 0;
  for (let k = 0, d = r.due_date; d <= r.end_date && k < 600; k++, d = addMonths(r.due_date, k * step, day)) if (d >= today) n++;
  return { payments: n, cents: n * rentPerPayment(r) + (r.d.buyout_planned ? r.d.buyout_cents : 0) };
}

export function saveRental(db: Db, input: RentalInput, id?: number): number {
  const kind = input.details.type === 'casa' ? 'affitto' : 'noleggio';
  // con il rinnovo tacito il canone non si ferma alla fine del contratto
  const end = input.details.tacit_renewal ? null : input.end_date;
  const per = input.amount_cents + (input.details.extra_cents || 0);
  let rid = id ?? 0;
  db.transaction(() => {
    if (id) {
      const old = getRental(db, id);
      for (const l of old?.d.linked ?? []) db.run('DELETE FROM reminders WHERE id = ?', [l], false);
      db.run('UPDATE reminders SET title=?, amount_cents=?, due_date=?, recurrence=?, account_id=?, category_id=COALESCE(?, category_id), kind=?, end_date=?, done=0 WHERE id=?',
        [input.title.trim(), -per, input.due_date, input.recurrence, input.account_id, input.category_id ?? null, kind, end, id], false);
    } else {
      rid = db.run('INSERT INTO reminders (title, amount_cents, due_date, recurrence, category_id, account_id, notice_days, kind, end_date) VALUES (?,?,?,?,?,?,3,?,?)',
        [input.title.trim(), -per, input.due_date, input.recurrence, input.category_id ?? null, input.account_id, kind, end], false);
    }
    const linked: number[] = [];
    const add = (title: string, cents: number | null, date: string, notice = 7) =>
      linked.push(db.run("INSERT INTO reminders (title, amount_cents, due_date, recurrence, account_id, notice_days, notes) VALUES (?,?,?,'nessuna',?,?,?)",
        [title, cents, date, input.account_id, notice, `Contratto: ${input.title.trim()}`], false));
    const today = todayIso();
    if (input.end_date) {
      const nd = input.details.notice_months > 0 ? addMonths(input.end_date, -input.details.notice_months) : null;
      if (nd && nd >= today) add(`Disdetta ${input.title.trim()}: ultimo giorno per mandarla`, null, nd, 30);
      if (input.details.buyout_planned && input.details.buyout_cents > 0 && input.end_date >= today) add(`Riscatto ${input.title.trim()}`, -input.details.buyout_cents, input.end_date, 30);
      if (!input.details.tacit_renewal && input.details.deposit_cents > 0 && input.end_date >= today) add(`Restituzione cauzione ${input.title.trim()}`, input.details.deposit_cents, input.end_date);
    }
    const details: RentalDetails = { ...input.details, contract_end: input.end_date, linked };
    db.run('UPDATE reminders SET details = ? WHERE id = ?', [JSON.stringify(details), rid], false);
  });
  return rid;
}

export function deleteRental(db: Db, id: number) {
  const r = getRental(db, id);
  db.transaction(() => {
    for (const l of r?.d.linked ?? []) db.run('DELETE FROM reminders WHERE id = ?', [l], false);
    db.run('DELETE FROM reminders WHERE id = ?', [id], false);
  });
}

/** Chiude il contratto in anticipo: ultimo canone pagato, eventuale conguaglio (negativo = da pagare). */
export function closeRental(db: Db, id: number, lastPayment: string, adjustment?: { cents: number; date: string } | null) {
  const r = getRental(db, id);
  if (!r) return;
  db.transaction(() => {
    // disdetta e riscatto non servono più; la cauzione torna alla chiusura
    for (const l of r.d.linked) db.run('DELETE FROM reminders WHERE id = ?', [l], false);
    const linked: number[] = [];
    if (r.d.deposit_cents > 0) {
      linked.push(db.run("INSERT INTO reminders (title, amount_cents, due_date, recurrence, account_id, notice_days, notes) VALUES (?,?,?,'nessuna',?,7,?)",
        [`Restituzione cauzione ${r.title}`, r.d.deposit_cents, lastPayment, r.account_id, `Contratto: ${r.title}`], false));
    }
    db.run('UPDATE reminders SET end_date = ?, details = ?, done = CASE WHEN due_date > ? THEN 1 ELSE done END WHERE id = ?', [lastPayment, JSON.stringify({ ...r.d, linked }), lastPayment, id], false);
    if (adjustment?.cents) {
      db.run("INSERT INTO reminders (title, amount_cents, due_date, recurrence, account_id, notice_days, notes) VALUES (?,?,?,'nessuna',?,3,?)",
        [`Conguaglio ${r.title}`, adjustment.cents, adjustment.date, r.account_id, `Chiusura contratto: ${r.title}`], false);
    }
  });
}

/** Giorni alla data di disdetta (negativo = passata). */
export function daysToNotice(r: Rental, today = todayIso()): number | null {
  const nd = noticeDate(r);
  return nd ? daysBetween(today, nd) : null;
}
