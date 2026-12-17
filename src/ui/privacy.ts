// "Nascondi i saldi": un tocco sull'occhio in alto e gli importi diventano "••••• €" in tutte le schermate,
// per usare Quadra davanti ad altri. Vale solo per lo schermo: esportazioni, PDF e backup restano con le cifre vere.
// La scelta resta su questo dispositivo (anche dopo aver chiuso l'app).
import { useSyncExternalStore } from 'react';
import { formatCents as plainCents } from '../domain/money';

const KEY = 'quadra-hide-amounts';
export const MASK = '••••• €';

let hidden = (() => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
})();
const listeners = new Set<() => void>();

function mark() {
  if (typeof document !== 'undefined') document.documentElement.toggleAttribute('data-hide-amounts', hidden);
}
mark();

export const amountsHidden = (): boolean => hidden;

export function setAmountsHidden(v: boolean) {
  hidden = v;
  try {
    localStorage.setItem(KEY, v ? '1' : '0');
  } catch {
    /* resta per questa apertura */
  }
  mark();
  listeners.forEach((f) => f());
}

export function useAmountsHidden(): boolean {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => hidden,
  );
}

/** Come formatCents del dominio, ma rispetta "Nascondi i saldi". Da usare solo per ciò che va a schermo. */
export function formatCents(cents: number, currency = 'EUR'): string {
  // segno meno tipografico (−) come nelle app di banca: il trattino corto sembra staccato dalle cifre
  return hidden ? (currency === 'EUR' ? MASK : `••••• ${currency}`) : plainCents(cents, currency).replace(/^-/, '\u2212');
}

/** Nasconde gli importi dentro un testo già scritto (avvisi come "rata di 450,00 € tra 3 giorni"). */
export function maskText(text: string): string {
  if (!hidden) return text;
  return text.replace(/[-−+]?\s?\d[\d.   ]*(,\d+)?\s?(k\s?€|M€|€)/g, MASK);
}

/** Per importi già arrotondati scritti a mano (grafici, riquadri): "•••" al posto delle cifre. */
export function maskNum(s: string): string {
  return hidden ? '•••' : s;
}
