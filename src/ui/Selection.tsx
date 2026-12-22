import { hapticSelect } from '../platform/haptics';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useQuery } from './common';
import { listAccounts } from '../domain/repo';
import { marketValue } from '../domain/investRepo';
import { isValued } from '../domain/types';
import { formatCents } from './privacy';
import { AccountKindIcon } from './icons';
import { accountColor } from '../domain/overview';
import { currentProfile } from '../storage/idb';

// Conti scelti in alto, come in Fast Budget: si toccano i conti che interessano e tutto
// (totali, grafici, previsioni, statistiche) si ricalcola solo su quelli. Nessuno scelto = tutti.
// La scelta resta su questo dispositivo.
const BASE = 'quadra-selected-accounts';
// una scelta per profilo
const key = () => { const p = currentProfile(); return p === 'main' ? BASE : `${BASE}:${p}`; };

function load(): number[] {
  try {
    const v = JSON.parse(localStorage.getItem(key()) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is number => typeof x === 'number') : [];
  } catch {
    return [];
  }
}

const Ctx = createContext<[number[], (ids: number[]) => void]>([[], () => {}]);

export function SelectionProvider({ children }: { children: ReactNode }) {
  const [ids, setIds] = useState<number[]>(load);
  const set = (v: number[]) => {
    setIds(v);
    try { localStorage.setItem(key(), JSON.stringify(v)); } catch { /* comodità: vale solo per questa apertura */ }
  };
  return <Ctx.Provider value={[ids, set]}>{children}</Ctx.Provider>;
}

/** Conti scelti, oppure null se si guardano tutti. I conti cancellati si ignorano. */
export function useSelectedAccounts(): number[] | null {
  const [ids, set] = useContext(Ctx);
  const existing = useQuery((db) => new Set(listAccounts(db).map((a) => a.id)));
  const valid = ids.filter((id) => existing.has(id));
  useEffect(() => {
    if (valid.length !== ids.length) set(valid);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valid.length, ids.length]);
  return valid.length ? valid : null;
}

/** Per cambiare i conti scelti da codice (es. un filtro salvato con un conto). */
export function useSetSelectedAccounts(): (ids: number[]) => void {
  return useContext(Ctx)[1];
}

/**
 * Giroconto rapido: esattamente due conti scelti, nell'ordine in cui sono stati toccati, della stessa
 * valuta. Restituisce [da, a] oppure null.
 */
export function transferPair(db: Parameters<typeof listAccounts>[0], ids: number[] | null): [number, number] | null {
  if (!ids || ids.length !== 2) return null;
  const all = listAccounts(db);
  const a = all.find((x) => x.id === ids[0]);
  const b = all.find((x) => x.id === ids[1]);
  return a && b && a.currency === b.currency && a.voucher !== 'pasto' && b.voucher !== 'pasto' ? [a.id, b.id] : null;
}

/** Striscia di conti da toccare: "Tutti" più un bottone per conto, con colore e saldo. */
export function AccountStrip() {
  const [ids, set] = useContext(Ctx);
  const accounts = useQuery((db) => listAccounts(db).map((a) => ({ ...a, value: isValued(a.kind) ? marketValue(db, a) : a.balance_cents })));
  if (accounts.length < 2) return null;
  const sel = new Set(ids.filter((id) => accounts.some((a) => a.id === id)));
  const toggle = (id: number) => {
    const next = new Set(sel);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    // con soli due conti, sceglierli entrambi resta una scelta (serve per il giroconto rapido)
    set(next.size === accounts.length && accounts.length > 2 ? [] : [...next]);
  };
  const order = ids.filter((id) => sel.has(id));
  const pairNames = order.length === 2 ? order.map((id) => accounts.find((a) => a.id === id)!) : null;
  const pairOk = !!pairNames && pairNames[0].currency === pairNames[1].currency && pairNames.every((a) => a.voucher !== 'pasto');
  const total = accounts.filter((a) => !sel.size || sel.has(a.id)).reduce((s, a) => s + (a.currency === 'EUR' ? a.value : 0), 0);
  return (
    <div className="acc-strip-wrap">
      <div className="acc-strip" data-tour="striscia" role="group" aria-label="Conti da guardare">
        <button type="button" className={`acc-chip all ${sel.size ? '' : 'on'}`} aria-pressed={!sel.size} onClick={() => { hapticSelect(); set([]); }}>
          <span className="acc-chip-name">Tutti</span>
          <span className="acc-chip-val">{accounts.length} conti</span>
        </button>
        {accounts.map((a) => {
          const on = sel.has(a.id);
          return (
            <button key={a.id} type="button" className={`acc-chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => { hapticSelect(); toggle(a.id); }} style={{ ['--acc' as string]: accountColor(a) }}>
              <span className="acc-chip-name"><span className="chip-tile"><AccountKindIcon kind={a.kind} size={13} /></span>{a.name}</span>
              <span className="acc-chip-val">{formatCents(a.value, a.currency)}</span>
            </button>
          );
        })}
      </div>
      {sel.size > 0 && (
        <div className="acc-strip-sum">
          <span>{sel.size === 1 ? '1 conto scelto' : `${sel.size} conti scelti`} · {formatCents(total)}</span>
          <button type="button" className="link" onClick={() => set([])}>Tutti</button>
        </div>
      )}
      {pairOk && pairNames && (
        <p className="acc-strip-giro">Tocca + per un giroconto da <strong>{pairNames[0].name}</strong> a <strong>{pairNames[1].name}</strong></p>
      )}
    </div>
  );
}
