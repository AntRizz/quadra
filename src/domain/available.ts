// Liquidità libera: la liquidità di oggi divisa tra la parte già impegnata dalle uscite pianificate
// fino all'orizzonte scelto (scadenze, rate, F24, abbonamenti, canoni) e la parte che resta davvero libera.
import type { Db } from '../db/database';
import { addDays, addMonths, todayIso } from './dates';
import { agenda, loansWithStatus, netWorth } from './planRepo';
import { detectSubscriptions } from './subscriptions';

export type Horizon = '1D' | '5D' | '1M' | '3M' | '6M' | '1Y';
export const HORIZONS: Horizon[] = ['1D', '5D', '1M', '3M', '6M', '1Y'];

/** Ultimo giorno compreso: l'orizzonte parte da oggi, quindi si sposta ogni giorno. */
export function horizonEnd(today: string, h: Horizon): string {
  switch (h) {
    case '1D': return addDays(today, 1);
    case '5D': return addDays(today, 5);
    case '1M': return addMonths(today, 1);
    case '3M': return addMonths(today, 3);
    case '6M': return addMonths(today, 6);
    case '1Y': return addMonths(today, 12);
  }
}

export interface CommittedItem {
  date: string;
  title: string;
  cents: number; // positivo = esce
  source: 'scadenza' | 'rata' | 'fisco' | 'abbonamento' | 'canone';
  /** scaduta e non ancora pagata: si conta subito */
  late: boolean;
}

export interface Available {
  end: string;
  liquidity_cents: number;
  committed_cents: number;
  free_cents: number; // liquidità − impegni, può essere sotto zero
  over_cents: number; // quanto gli impegni superano la liquidità (0 se ci stanno)
  items: CommittedItem[];
  /** addebiti ricorrenti riconosciuti dai movimenti ma non ancora confermati negli Abbonamenti */
  unconfirmed: number;
}

export function available(db: Db, h: Horizon, today = todayIso(), selected?: number[] | null): Available {
  const end = horizonEnd(today, h);
  const sel = selected && selected.length ? selected : null;
  const loanAcc = new Map(loansWithStatus(db, today).map((l) => [l.id, l.account_id] as const));
  const inSel = (acc: number | null | undefined) => !sel || (acc != null && sel.includes(acc));
  const items: CommittedItem[] = [];
  for (const i of agenda(db, today, end)) {
    if (i.amount_cents == null || i.amount_cents >= 0) continue;
    const acc = i.reminder?.account_id ?? (i.loan_id != null ? loanAcc.get(i.loan_id) : null) ?? null;
    if (!inSel(acc)) continue;
    const k = i.reminder?.kind;
    const source: CommittedItem['source'] = k === 'abbonamento' ? 'abbonamento' : k === 'affitto' || k === 'noleggio' ? 'canone' : i.source === 'fattura' ? 'scadenza' : i.source;
    items.push({ date: i.date, title: i.title, cents: -i.amount_cents, source, late: i.date < today });
  }
  // addebiti che si ripetono riconosciuti ma non confermati: non entrano nel rosso (sarebbero stime,
  // e una rata di mutuo non ancora abbinata si conterebbe due volte); si dice solo quanti sono
  const unconfirmed = detectSubscriptions(db, today).filter((s) => s.active && !s.tracked && s.manual_id == null && inSel(s.account_id)).length;
  items.sort((a, b) => a.date.localeCompare(b.date) || b.cents - a.cents);
  const liquidity = netWorth(db, today, null, sel).liquidity_cents;
  const committed = items.reduce((s, i) => s + i.cents, 0);
  const free = liquidity - committed;
  return { end, liquidity_cents: liquidity, committed_cents: committed, free_cents: free, over_cents: Math.max(0, -free), items, unconfirmed };
}
