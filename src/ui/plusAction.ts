// Il tasto + della barra in basso fa quello che serve nel pannello aperto. Ogni pannello dice la sua azione con
// usePlus; dove nessuno dice niente (Cruscotto, Movimenti, Altro) vale quella di partenza: un nuovo movimento.
import { useEffect, useRef, useSyncExternalStore } from 'react';

export interface PlusAction {
  /** sotto il tasto, una parola */
  short: string;
  /** per intero, per chi usa la voce */
  label: string;
  run: () => void;
}

let current: PlusAction | null = null;
const listeners = new Set<() => void>();
const set = (a: PlusAction | null) => {
  current = a;
  for (const l of listeners) l();
};

/** Azione del + finché questo pannello è aperto. */
export function usePlus(short: string, label: string, run: () => void) {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    const a: PlusAction = { short, label, run: () => latest.current() };
    set(a);
    return () => { if (current === a) set(null); };
  }, [short, label]);
}

export function usePlusAction(): PlusAction | null {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => current);
}
