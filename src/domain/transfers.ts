import { daysBetween } from './dates';
import { lightNormalize } from './rules';

export interface TransferCandidate {
  id: number;
  account_id: number;
  date: string;
  amount_cents: number;
  description: string;
  is_transfer: number;
}

const HINTS = [
  'giroconto', 'giro conto', 'ricarica', 'top up', 'top-up', 'topup', 'trasferimento', 'bonifico', 'prelievo', 'versamento',
  'revolut', 'paypal', 'satispay', 'scalable', 'postepay', 'bancoposta', 'bbva', 'apple pay', 'google pay',
];

function hasHint(description: string): boolean {
  const d = lightNormalize(description);
  return HINTS.some((h) => d.includes(h));
}

/**
 * Trova coppie di movimenti che sono lo stesso spostamento di denaro tra due tuoi conti
 * (es. -100 dal conto e +100 su Revolut). Criteri:
 * - importi opposti identici, conti diversi, nessuno dei due già abbinato;
 * - date distanti al massimo 3 giorni;
 * - se distano più di 1 giorno, almeno una descrizione deve far pensare a un trasferimento.
 * A parità, vince la coppia con le date più vicine.
 */
export function findTransferPairs(newTxs: TransferCandidate[], pool: TransferCandidate[]): [number, number][] {
  const used = new Set<number>();
  const pairs: [number, number][] = [];
  const all = [...pool, ...newTxs.filter((n) => !pool.some((p) => p.id === n.id))];
  for (const a of newTxs) {
    if (a.is_transfer || used.has(a.id) || a.amount_cents === 0) continue;
    let best: TransferCandidate | undefined;
    let bestGap = Infinity;
    for (const b of all) {
      if (b.id === a.id || b.is_transfer || used.has(b.id)) continue;
      if (b.account_id === a.account_id || b.amount_cents !== -a.amount_cents) continue;
      const gap = Math.abs(daysBetween(a.date, b.date));
      if (gap > 3) continue;
      if (gap > 1 && !hasHint(a.description) && !hasHint(b.description)) continue;
      if (gap < bestGap) {
        best = b;
        bestGap = gap;
      }
    }
    if (best) {
      used.add(a.id);
      used.add(best.id);
      pairs.push(a.amount_cents < 0 ? [a.id, best.id] : [best.id, a.id]);
    }
  }
  return pairs;
}
