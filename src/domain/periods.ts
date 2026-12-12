// Periodi uguali in tutta l'app (decisione di Anto, 12/12): ultimo mese, 2, 3, 5 mesi, un anno.
// Il periodo finisce oggi e parte dallo stesso giorno di N mesi fa (escluso).
import { addDays, addMonths, todayIso } from './dates';

export type Period = '1M' | '2M' | '3M' | '5M' | '1A';
export const PERIODS: { value: Period; label: string; months: number }[] = [
  { value: '1M', label: '1M', months: 1 },
  { value: '2M', label: '2M', months: 2 },
  { value: '3M', label: '3M', months: 3 },
  { value: '5M', label: '5M', months: 5 },
  { value: '1A', label: '1A', months: 12 },
];
export const PERIOD_LABEL: Record<Period, string> = { '1M': 'ultimo mese', '2M': 'ultimi 2 mesi', '3M': 'ultimi 3 mesi', '5M': 'ultimi 5 mesi', '1A': 'ultimo anno' };

export function isPeriod(v: unknown): v is Period {
  return PERIODS.some((p) => p.value === v);
}

/** Primo giorno compreso nel periodo. */
export function periodFrom(p: Period, today = todayIso()): string {
  const m = PERIODS.find((x) => x.value === p)!.months;
  return addDays(addMonths(today, -m), 1);
}
