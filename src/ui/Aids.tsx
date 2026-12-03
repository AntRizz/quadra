// PAC e contributi attesi, nella Finanza dell'impresa.
import { useEffect, useState } from 'react';
import { Empty, Field, Segmented, Sheet, centsToInput, inputToCents, useApp, useQuery, Help } from './common';
import * as aids from '../domain/aids';
import { formatDate, todayIso } from '../domain/dates';
import { formatCents } from '../domain/money';

export function AidsSection() {
  const { db, toast } = useApp();
  const list = useQuery((d) => aids.listAids(d));
  const [editing, setEditing] = useState<aids.Aid | 'new' | null>(null);
  useEffect(() => {
    const n = aids.matchAids(db);
    if (n) toast(n === 1 ? 'Un aiuto atteso è arrivato sul conto.' : `${n} aiuti attesi sono arrivati sul conto.`);
  }, [db, toast]);
  const today = todayIso();
  const pending = list.filter((a) => a.tx_id == null);
  const done = list.filter((a) => a.tx_id != null && a.date >= `${Number(today.slice(0, 4)) - 1}-01-01`);
  return (
    <>
      <div className="page-head">
        <h3>PAC e contributi attesi <Help text="Entrano nel cash flow nel mese previsto finché non arrivano. Quando sui conti dell'impresa arriva un'entrata simile (±5%) vicino alla data, l'app la riconosce da sola." /></h3>
        <button className="btn small" onClick={() => setEditing('new')}>+ Aiuto</button>
      </div>
      {!list.length ? <Empty>Anticipo e saldo PAC, PSR, bandi: segna importo e mese previsto.</Empty> : (
        <ul className="list card">
          {[...pending, ...done].map((a) => (
            <li key={a.id}>
              <button className="row" onClick={() => setEditing(a)}>
                <div>
                  <div className="row-title">{a.name}</div>
                  <div className={`row-sub ${a.tx_id == null && a.date < today ? 'neg' : ''}`}>
                    {a.tx_id != null ? 'arrivato' : a.date < today ? `atteso dal ${formatDate(a.date)}` : `atteso il ${formatDate(a.date)}`}
                  </div>
                </div>
                <span className={`money ${a.tx_id != null ? 'muted' : 'pos'}`}>{formatCents(a.amount_cents)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {editing && <AidEditor aid={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function AidEditor({ aid, onClose }: { aid: aids.Aid | null; onClose: () => void }) {
  const { db } = useApp();
  const [kind, setKind] = useState<aids.AidKind>(aid?.kind ?? 'pac');
  const [name, setName] = useState(aid?.name ?? '');
  const [amount, setAmount] = useState(aid ? centsToInput(aid.amount_cents) : '');
  const [date, setDate] = useState(aid?.date ?? '');
  const [error, setError] = useState<string | null>(null);
  function save() {
    const c = inputToCents(amount);
    if (!c || !date) return setError('Servono importo e data prevista.');
    aids.saveAid(db, { id: aid?.id, kind, name, amount_cents: c, date });
    onClose();
  }
  return (
    <Sheet title={aid ? 'Aiuto atteso' : 'Nuovo aiuto atteso'} onClose={onClose}>
      <Field label="Tipo" group><Segmented label="Tipo" value={kind} onChange={setKind} options={aids.AID_KINDS.map((k) => ({ value: k.value, label: k.value === 'bando' ? 'Bando' : k.value === 'psr' ? 'PSR' : k.label }))} /></Field>
      <Field label="Descrizione"><input value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === 'pac' ? 'es. Anticipo PAC 2026' : 'es. Misura 4.1'} /></Field>
      <div className="grid2">
        <Field label="Importo (€)"><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Previsto il"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="actions">
        {aid && <button className="btn danger" onClick={() => { aids.deleteAid(db, aid.id); onClose(); }}>Elimina</button>}
        {aid && <button className="btn" onClick={() => { aids.markAidReceived(db, aid.id, aid.tx_id == null ? -1 : null); onClose(); }}>{aid.tx_id == null ? 'È arrivato' : 'Non ancora arrivato'}</button>}
        <button className="btn primary" onClick={save}>Salva</button>
      </div>
    </Sheet>
  );
}
