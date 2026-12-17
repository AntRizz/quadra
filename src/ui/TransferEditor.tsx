import { useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { Field, Sheet, inputToCents, useApp, useQuery } from './common';
import * as repo from '../domain/repo';
import { todayIso, isIsoDate } from '../domain/dates';
import { AccountKindIcon } from './icons';
import { accountColor } from '../domain/overview';
import { formatCents } from './privacy';
import { TagPicker } from './TxExtras';
import { TRANSFER_TAGS } from '../domain/extras';

/**
 * Giroconto rapido (1.14): si toccano due conti nella striscia in alto, poi il +.
 * Va dal primo conto toccato al secondo; il bottone ⇄ inverte la direzione.
 */
export function TransferEditor({ from: from0, to: to0, defaultDate, onClose, onOther }: { from: number; to: number; defaultDate?: string | null; onClose: () => void; onOther: () => void }) {
  const { db, toast } = useApp();
  const [dir, setDir] = useState<[number, number]>([from0, to0]);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(defaultDate ?? todayIso());
  const [description, setDescription] = useState('');
  const [tagIds, setTagIds] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const accounts = useQuery((d) => repo.listAccounts(d));
  const from = accounts.find((a) => a.id === dir[0]);
  const to = accounts.find((a) => a.id === dir[1]);
  if (!from || !to) return null;

  function save() {
    const cents = inputToCents(amount.replace(/^-/, ''));
    if (cents == null || cents <= 0) return setError('Importo non valido (es. 50,00).');
    if (!isIsoDate(date)) return setError('Scegli la data del giroconto.');
    try {
      repo.addTransfer(db, { from: dir[0], to: dir[1], amount_cents: cents, date, description, tag_ids: tagIds });
    } catch (e) {
      return setError(e instanceof Error ? e.message : String(e));
    }
    toast(`Giroconto di ${formatCents(cents, from!.currency)} da ${from!.name} a ${to!.name}: saldi aggiornati.`);
    onClose();
  }

  const side = (a: typeof from, label: string) => (
    <div className="giro-side" style={{ ['--acc' as string]: accountColor(a!) }}>
      <span className="small muted">{label}</span>
      <span className="acc-tile own" aria-hidden="true"><AccountKindIcon kind={a!.kind} size={18} /></span>
      <strong className="giro-name">{a!.name}</strong>
      <span className="small muted">{formatCents(a!.balance_cents, a!.currency)}</span>
    </div>
  );

  return (
    <Sheet title="Giroconto" onClose={onClose}>
      <div className="giro-dir">
        {side(from, 'Da')}
        <button type="button" className="giro-swap" onClick={() => setDir([dir[1], dir[0]])} aria-label={`Inverti: da ${to.name} a ${from.name}`} title="Inverti la direzione">
          <ArrowLeftRight size={20} strokeWidth={1.8} aria-hidden="true" />
        </button>
        {side(to, 'A')}
      </div>
      <p className="small muted">Non conta né come spesa né come entrata: sposta solo i soldi da un tuo conto all&rsquo;altro.</p>
      <div className="grid2">
        <Field label={`Importo (${from.currency === 'EUR' ? '€' : from.currency})`}>
          <input inputMode="decimal" value={amount} onChange={(e) => { setAmount(e.target.value); setError(null); }} placeholder="0,00" autoFocus aria-label="Importo del giroconto" />
        </Field>
        <Field label="Data">
          <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </Field>
      </div>
      <Field label="Descrizione (facoltativa)">
        <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Giroconto" />
      </Field>
      <TagPicker value={tagIds} onChange={setTagIds} suggest={TRANSFER_TAGS} hint="Dove vanno questi soldi: piano d'accumulo, deposito… Vale per l'uscita e per l'entrata." />
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button className="btn primary" onClick={save}>Salva giroconto</button>
        <button className="btn" onClick={onOther}>No, è una spesa o un&rsquo;entrata</button>
      </div>
    </Sheet>
  );
}
