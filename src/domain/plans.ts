// Piani: mutui e prestiti (ammortamento), scadenze ricorrenti, previsione di cassa, avvisi, calendario.
// Tutto calcolato sul dispositivo a partire dai dati salvati.

import { addDays, addMonths, daysBetween, todayIso } from './dates';

// ---------- Mutui e prestiti ----------

export type LoanKind = 'mutuo' | 'prestito' | 'finanziamento' | 'cessione' | 'agrario' | 'chirografario' | 'leasing' | 'altro';
export type AmortMethod = 'francese' | 'italiano';

export const LOAN_KINDS: { value: LoanKind; label: string }[] = [
  { value: 'mutuo', label: 'Mutuo' },
  { value: 'prestito', label: 'Prestito personale' },
  { value: 'finanziamento', label: 'Finanziamento (auto, acquisti)' },
  { value: 'cessione', label: 'Cessione del quinto' },
  { value: 'agrario', label: 'Credito agrario o agevolato (ISMEA, PSR)' },
  { value: 'chirografario', label: 'Finanziamento aziendale (chirografario)' },
  { value: 'leasing', label: 'Leasing' },
  { value: 'altro', label: 'Altro debito' },
];

/** Ogni quanti mesi si paga una rata. */
export const LOAN_FREQS: { value: number; label: string }[] = [
  { value: 1, label: 'Mensile' },
  { value: 3, label: 'Trimestrale' },
  { value: 6, label: 'Semestrale' },
  { value: 12, label: 'Annuale' },
];

export interface Loan {
  id: number;
  name: string;
  kind: LoanKind;
  lender: string | null;
  principal_cents: number;
  annual_rate: number; // TAN in percentuale, es. 3.25
  first_date: string; // data della prima rata
  months: number;
  method: AmortMethod;
  account_id: number | null;
  notes: string | null;
  archived: number;
  /** mesi tra una rata e l'altra (1 se assente) */
  freq?: number | null;
  /** casa o impresa; assente = come il conto di addebito */
  scope?: 'casa' | 'impresa' | null;
}

export interface Installment {
  n: number;
  date: string;
  payment_cents: number;
  principal_cents: number;
  interest_cents: number;
  residual_cents: number; // debito residuo dopo la rata
}

/**
 * Piano di ammortamento mensile.
 * Francese: rata costante R = C·i / (1 − (1+i)^−n), con i = TAN/12. Italiano: quota capitale costante C/n.
 * Gli arrotondamenti al centesimo vengono assorbiti dall'ultima rata, che chiude il debito a zero.
 */
export function amortization(loan: Pick<Loan, 'principal_cents' | 'annual_rate' | 'first_date' | 'months' | 'method' | 'freq'>): Installment[] {
  const f = loan.freq && loan.freq > 0 ? loan.freq : 1;
  const n = Math.max(1, Math.round(loan.months / f));
  const i = (loan.annual_rate / 100 / 12) * f;
  const day = Number(loan.first_date.slice(8, 10));
  const out: Installment[] = [];
  let residual = loan.principal_cents;
  const frenchPayment = i === 0 ? loan.principal_cents / n : (loan.principal_cents * i) / (1 - Math.pow(1 + i, -n));
  for (let k = 1; k <= n; k++) {
    const interest = Math.round(residual * i);
    let principal = loan.method === 'italiano' ? Math.round(loan.principal_cents / n) : Math.round(frenchPayment) - interest;
    if (k === n || principal > residual) principal = residual;
    residual -= principal;
    out.push({
      n: k,
      date: addMonths(loan.first_date, (k - 1) * f, day),
      payment_cents: principal + interest,
      principal_cents: principal,
      interest_cents: interest,
      residual_cents: residual,
    });
  }
  return out;
}

export interface LoanStatus {
  schedule: Installment[];
  paid: number; // quante rate sono pagate
  /** rate ancora da pagare, in ordine di data */
  unpaid: Installment[];
  residual_cents: number; // debito residuo oggi
  next: Installment | null;
  last_date: string;
  total_interest_cents: number;
  remaining_interest_cents: number;
  progress: number; // 0..1 del capitale rimborsato
}

/** paidSet: numeri delle rate davvero pagate (vedi settledInstallments). Senza, valgono pagate quelle con data fino a oggi. */
export function loanStatus(loan: Loan, today = todayIso(), paidSet?: Set<number>): LoanStatus {
  const schedule = amortization(loan);
  const unpaid = schedule.filter((r) => (paidSet ? !paidSet.has(r.n) : r.date > today));
  const paid = schedule.length - unpaid.length;
  const residual = unpaid.reduce((s, r) => s + r.principal_cents, 0);
  const total = schedule.reduce((s, r) => s + r.interest_cents, 0);
  const remaining = unpaid.reduce((s, r) => s + r.interest_cents, 0);
  return {
    schedule,
    paid,
    unpaid,
    residual_cents: residual,
    next: unpaid[0] ?? null,
    last_date: schedule[schedule.length - 1].date,
    total_interest_cents: total,
    remaining_interest_cents: remaining,
    progress: loan.principal_cents ? 1 - residual / loan.principal_cents : 1,
  };
}

// ---------- Estinzione anticipata ----------

export interface PrepayInput {
  lump_cents?: number; // rimborso parziale una tantum, oggi
  extra_cents?: number; // in più a ogni rata
  mode?: 'durata' | 'rata'; // con il rimborso parziale: accorcia il piano o abbassa la rata
}

export interface PrepayResult {
  residual_cents: number; // debito residuo oggi
  rates_before: number; // rate che restano col piano attuale
  rates_after: number;
  end_before: string | null;
  end_after: string | null;
  interest_before_cents: number; // interessi ancora da pagare col piano attuale
  interest_after_cents: number;
  saved_cents: number;
  payment_before_cents: number; // prossima rata
  payment_after_cents: number;
}

/**
 * Simula un rimborso parziale e/o versamenti extra sulle rate che restano.
 * Per legge (art. 120-ter TUB) sui mutui per la casa delle persone fisiche l'estinzione anticipata è senza penale;
 * negli altri casi la banca può chiedere una commissione, che qui non è considerata.
 */
export function earlyRepayment(loan: Loan, input: PrepayInput, today = todayIso(), st = loanStatus(loan, today)): PrepayResult {
  const rest = st.unpaid;
  const f = loan.freq && loan.freq > 0 ? loan.freq : 1;
  const i = (loan.annual_rate / 100 / 12) * f;
  const lump = Math.max(0, Math.min(input.lump_cents ?? 0, st.residual_cents));
  const extra = Math.max(0, input.extra_cents ?? 0);
  const before = rest.reduce((s, r) => s + r.interest_cents, 0);
  const first = rest[0];
  if (!first) {
    return { residual_cents: 0, rates_before: 0, rates_after: 0, end_before: null, end_after: null, interest_before_cents: 0, interest_after_cents: 0, saved_cents: 0, payment_before_cents: 0, payment_after_cents: 0 };
  }
  let res = st.residual_cents - lump;
  const n = rest.length;
  // rata di riferimento: con "abbassa la rata" si ricalcola sul nuovo residuo e sulle stesse rate
  const french = (cap: number, k: number) => (i === 0 ? cap / k : (cap * i) / (1 - Math.pow(1 + i, -k)));
  const basePayment = input.mode === 'rata' && lump > 0 ? french(res, n) : loan.method === 'italiano' ? 0 : first.payment_cents;
  const italianPrincipal = loan.method === 'italiano' ? (input.mode === 'rata' && lump > 0 ? res / n : loan.principal_cents / Math.max(1, Math.round(loan.months / f))) : 0;
  let interest = 0;
  let k = 0;
  let firstPay = 0;
  while (res > 0 && k < 1200) {
    const int = Math.round(res * i);
    let principal = loan.method === 'italiano' ? Math.round(italianPrincipal) : Math.round(basePayment) - int;
    principal += extra;
    if (principal <= 0) break; // la rata non copre gli interessi: non dovrebbe succedere con un piano valido
    if (principal > res || (k === n - 1 && extra === 0)) principal = res;
    if (k === 0) firstPay = principal + int;
    res -= principal;
    interest += int;
    k++;
  }
  const day = Number(loan.first_date.slice(8, 10));
  return {
    residual_cents: st.residual_cents,
    rates_before: n,
    rates_after: k,
    end_before: rest[n - 1].date,
    end_after: k ? addMonths(first.date, (k - 1) * f, day) : null,
    interest_before_cents: before,
    interest_after_cents: interest,
    saved_cents: before - interest,
    payment_before_cents: first.payment_cents,
    payment_after_cents: firstPay,
  };
}

// ---------- Scadenze ----------

export type Recurrence = 'nessuna' | 'mensile' | 'bimestrale' | 'trimestrale' | 'semestrale' | 'annuale';
export const RECURRENCES: { value: Recurrence; label: string; months: number }[] = [
  { value: 'nessuna', label: 'Una volta', months: 0 },
  { value: 'mensile', label: 'Ogni mese', months: 1 },
  { value: 'bimestrale', label: 'Ogni 2 mesi', months: 2 },
  { value: 'trimestrale', label: 'Ogni 3 mesi', months: 3 },
  { value: 'semestrale', label: 'Ogni 6 mesi', months: 6 },
  { value: 'annuale', label: 'Ogni anno', months: 12 },
];
const recMonths = (r: Recurrence) => RECURRENCES.find((x) => x.value === r)?.months ?? 0;

export interface Reminder {
  id: number;
  title: string;
  amount_cents: number | null; // negativo = da pagare, positivo = da incassare, null = solo promemoria
  due_date: string; // prossima scadenza
  recurrence: Recurrence;
  category_id: number | null;
  account_id: number | null;
  notice_days: number;
  notes: string | null;
  done: number; // 1 = scadenza singola già sbrigata
  scope?: 'casa' | 'impresa' | null; // vuoto = dal conto o dalla categoria
  /** 'abbonamento' = inserito o seguito nella sezione Abbonamenti */
  kind?: string | null;
  /** esercente degli addebiti riconosciuti dall'import a cui è collegato */
  sub_key?: string | null;
  /** abbonamento interrotto: data dell'ultimo pagamento (dopo non scade più) */
  end_date?: string | null;
  /** affitti e noleggi: dettagli del contratto (JSON) */
  details?: string | null;
}

/** Date in cui scade il promemoria nell'intervallo [from, to]. */
export function occurrences(r: Pick<Reminder, 'due_date' | 'recurrence' | 'done' | 'end_date'>, from: string, to0: string): string[] {
  if (r.done) return [];
  const to = r.end_date && r.end_date < to0 ? r.end_date : to0;
  const step = recMonths(r.recurrence);
  if (!step) return r.due_date >= from && r.due_date <= to ? [r.due_date] : [];
  const day = Number(r.due_date.slice(8, 10));
  const out: string[] = [];
  for (let k = 0, d = r.due_date; d <= to && k < 600; k++, d = addMonths(r.due_date, k * step, day)) {
    if (d >= from) out.push(d);
  }
  return out;
}

/** Dopo il pagamento: la scadenza ricorrente passa alla prossima, quella singola si chiude. */
export function nextDue(r: Pick<Reminder, 'due_date' | 'recurrence' | 'end_date'>): string | null {
  const step = recMonths(r.recurrence);
  const next = step ? addMonths(r.due_date, step, Number(r.due_date.slice(8, 10))) : null;
  // abbonamento interrotto: dopo l'ultimo pagamento non ci sono altre scadenze
  return next && r.end_date && next > r.end_date ? null : next;
}

/** Scadenze proposte all'utente (contesto italiano): basta confermare data e importo. */
export const SUGGESTED_REMINDERS: { title: string; recurrence: Recurrence; hint: string }[] = [
  { title: 'Bollo auto', recurrence: 'annuale', hint: 'Scadenza nel mese successivo a quello di immatricolazione (dipende dalla regione).' },
  { title: 'Assicurazione RC auto', recurrence: 'annuale', hint: 'Copertura valida 15 giorni dopo la scadenza (art. 170-bis Codice delle assicurazioni).' },
  { title: 'Revisione auto', recurrence: 'nessuna', hint: 'Dopo 4 anni dall’immatricolazione, poi ogni 2 anni.' },
  { title: 'IMU acconto', recurrence: 'annuale', hint: '16 giugno (seconda casa e immobili diversi dall’abitazione principale).' },
  { title: 'IMU saldo', recurrence: 'annuale', hint: '16 dicembre.' },
  { title: 'TARI', recurrence: 'annuale', hint: 'Date e rate decise dal Comune.' },
  { title: 'Canone RAI', recurrence: 'nessuna', hint: 'Di solito in bolletta della luce, in 10 rate.' },
  { title: 'Dichiarazione 730', recurrence: 'annuale', hint: 'Precompilata di norma dal 30 aprile, invio entro il 30 settembre.' },
  { title: 'Assicurazione casa', recurrence: 'annuale', hint: '' },
  { title: 'Abbonamento palestra', recurrence: 'annuale', hint: '' },
];

// ---------- Calendario (.ics) ----------

const icsDate = (iso: string) => iso.replace(/-/g, '');
const icsText = (s: string) => s.replace(/\\/g, '\\\\').replace(/[,;]/g, (m) => `\\${m}`).replace(/\n/g, '\\n');
const RRULE: Record<Recurrence, string | null> = {
  nessuna: null,
  mensile: 'FREQ=MONTHLY',
  bimestrale: 'FREQ=MONTHLY;INTERVAL=2',
  trimestrale: 'FREQ=MONTHLY;INTERVAL=3',
  semestrale: 'FREQ=MONTHLY;INTERVAL=6',
  annuale: 'FREQ=YEARLY',
};

export interface IcsEvent {
  uid: string;
  date: string;
  title: string;
  description?: string;
  rrule?: string | null;
  alarmDays?: number;
}

/** File calendario standard (RFC 5545): eventi di un giorno intero con avviso. Si apre con Google Calendar. */
export function buildIcs(events: IcsEvent[], stamp = new Date()): string {
  const dtstamp = stamp.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Quadra//Finanza personale//IT', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  for (const e of events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.uid}@quadra`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;VALUE=DATE:${icsDate(e.date)}`,
      `DTEND;VALUE=DATE:${icsDate(addDays(e.date, 1))}`,
      `SUMMARY:${icsText(e.title)}`,
    );
    if (e.description) lines.push(`DESCRIPTION:${icsText(e.description)}`);
    if (e.rrule) lines.push(`RRULE:${e.rrule}`);
    if (e.alarmDays != null) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(e.title)}`, `TRIGGER:-P${Math.max(0, e.alarmDays)}DT0H`, 'END:VALARM');
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

export function reminderRrule(r: Recurrence): string | null {
  return RRULE[r];
}

export function daysUntil(date: string, today = todayIso()): number {
  return daysBetween(today, date);
}
