// Dopo aver salvato un affitto, noleggio o abbonamento: la stessa spesa era già tra le Scadenze?
import { useState } from 'react';
import { Sheet, Toggle, useApp } from './common';
import { deleteReminder } from '../domain/planRepo';
import type { Reminder } from '../domain/plans';
import { formatDate } from '../domain/dates';
import { formatCents } from './privacy';

export interface Duplicates {
  items: Reminder[];
  name: string;
  /** importi della spesa appena salvata: si propongono già spuntate solo le scadenze con lo stesso importo */
  amounts: number[];
}

const sameAmount = (r: Reminder, amounts: number[]) =>
  amounts.some((a) => a > 0 && Math.abs(a + (r.amount_cents ?? 0)) <= Math.max(100, a * 0.03));

export function DuplicatesSheet({ items, name, amounts, onClose }: Duplicates & { onClose: () => void }) {
  const { db, toast } = useApp();
  const [picked, setPicked] = useState(() => new Set(items.filter((r) => sameAmount(r, amounts)).map((r) => r.id)));
  const flip = (id: number) => {
    const next = new Set(picked);
    if (!next.delete(id)) next.add(id);
    setPicked(next);
  };
  function remove() {
    for (const id of picked) deleteReminder(db, id);
    toast(picked.size === 1 ? 'Scadenza eliminata.' : 'Scadenze eliminate.');
    onClose();
  }
  return (
    <Sheet title="Era già nelle Scadenze?" onClose={onClose}>
      <p>Avevi già inserito questa spesa in Scadenze? Elimina i doppioni di «{name}», così non la conto due volte.</p>
      {items.map((r) => (
        <Toggle key={r.id} label={r.title} sub={`${formatCents(Math.abs(r.amount_cents ?? 0))} · ${formatDate(r.due_date)}`} checked={picked.has(r.id)} onChange={() => flip(r.id)} />
      ))}
      <div className="actions">
        <button className="btn" onClick={onClose}>No, tienile</button>
        <button className="btn primary" disabled={!picked.size} onClick={remove}>Sì, elimina</button>
      </div>
    </Sheet>
  );
}
