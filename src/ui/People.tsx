import { useState } from 'react';
import { Empty, Field, Money, Segmented, Sheet, centsToInput, inputToCents, useApp, useQuery, Help, AddButton } from './common';
import * as people from '../domain/peopleRepo';
import { daysUntil } from '../domain/plans';
import { formatDate, todayIso } from '../domain/dates';
import { formatCents } from './privacy';
import type { TxRow } from '../domain/repo';
import { SettleSheet, sendReminder } from './Shared';

const DIR_OPTIONS = [
  { value: 'dato' as const, label: 'Ho prestato' },
  { value: 'ricevuto' as const, label: 'Mi hanno prestato' },
];

export function PeopleSection() {
  const loans = useQuery((d) => people.listPersonLoans(d));
  const totals = useQuery((d) => people.peopleTotals(d));
  const [editing, setEditing] = useState<people.PersonLoan | 'new' | null>(null);
  const [detail, setDetail] = useState<number | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const open = loans.filter((l) => !l.closed);
  const closed = loans.filter((l) => l.closed);
  const shown = showClosed ? loans : open;
  return (
    <>
      <div className="page-head">
        <h2>Prestiti tra persone</h2>
        <AddButton label="Aggiungi un prestito tra persone" text="Aggiungi" onClick={() => setEditing('new')} />
      </div>
      {!loans.length ? (
        <Empty>Soldi prestati ad amici o parenti, o che ti hanno prestato: tieni il conto di quanto manca. Le restituzioni con il nome della persona vengono riconosciute all&rsquo;import.</Empty>
      ) : (
        <ul className="list card">
          {(totals.credits_cents > 0 || totals.debts_cents > 0) && (
            <li className="row people-totals">
              <div><div className="row-sub">Ti devono</div><Money cents={totals.credits_cents} /></div>
              <div><div className="row-sub">Devi</div><Money cents={-totals.debts_cents} /></div>
            </li>
          )}
          {shown.map((l) => <PersonRow key={l.id} loan={l} onOpen={() => setDetail(l.id)} />)}
          {closed.length > 0 && (
            <li className="row">
              <button className="link" onClick={() => setShowClosed(!showClosed)}>
                {showClosed ? 'Nascondi i saldati' : `Mostra i saldati (${closed.length})`}
              </button>
            </li>
          )}
        </ul>
      )}
      {detail != null && <PersonDetail id={detail} onClose={() => setDetail(null)} onEdit={(l) => { setDetail(null); setEditing(l); }} />}
      {editing && <PersonEditor loan={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function PersonRow({ loan: l, onOpen }: { loan: people.PersonLoan; onOpen: () => void }) {
  const d = l.due_date && !l.closed ? daysUntil(l.due_date, todayIso()) : null;
  const p = l.amount_cents ? l.repaid_cents / l.amount_cents : 0;
  return (
    <li>
      <button className="row" onClick={onOpen}>
        <div>
          <div className="row-title">{l.direction === 'dato' ? '↗' : '↙'} {l.person}{l.note ? ` · ${l.note}` : ''}</div>
          <div className="meter"><div className="meter-fill good" style={{ width: `${Math.round(Math.min(1, p) * 100)}%` }} /></div>
          <div className="row-sub">
            {l.closed ? 'saldato' : `${l.direction === 'dato' ? 'ti deve' : 'devi'} ${formatCents(l.residual_cents)} di ${formatCents(l.amount_cents)}`}
            {d != null ? (d < 0 ? ` · scaduto da ${-d} gg` : ` · entro ${formatDate(l.due_date!)}`) : ''}
          </div>
        </div>
        <Money cents={l.direction === 'dato' ? l.residual_cents : -l.residual_cents} />
      </button>
    </li>
  );
}

function PersonDetail({ id, onClose, onEdit }: { id: number; onClose: () => void; onEdit: (l: people.PersonLoan) => void }) {
  const { db, toast } = useApp();
  const loan = useQuery((d) => people.getPersonLoan(d, id));
  const moves = useQuery((d) => people.listMoves(d, id));
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [error, setError] = useState<string | null>(null);
  const [settle, setSettle] = useState(false);
  if (!loan) return null;
  const l = loan;
  if (settle) return <SettleSheet loanId={l.id} onClose={() => setSettle(false)} />;
  function repay() {
    const c = inputToCents(amount.replace(/^-/, '')) ?? (amount.trim() ? null : l.residual_cents);
    if (c == null || c <= 0) return setError('Importo non valido.');
    people.addRepayment(db, l.id, Math.min(c, l.residual_cents || c), date);
    setAmount('');
    setError(null);
    toast(c >= l.residual_cents ? `Prestito con ${l.person} saldato.` : `Registrati ${formatCents(c)}.`);
  }
  return (
    <Sheet title={l.person} onClose={onClose}>
      <div className="kpis">
        <div className="kpi"><span className="kpi-label">{l.direction === 'dato' ? 'Prestato' : 'Ricevuto'}</span><span className="kpi-value">{formatCents(l.amount_cents)}</span></div>
        <div className="kpi"><span className="kpi-label">Restituito</span><span className="kpi-value">{formatCents(l.repaid_cents)}</span></div>
        <div className="kpi"><span className="kpi-label">{l.direction === 'dato' ? 'Ti deve ancora' : 'Devi ancora'}</span><span className="kpi-value">{formatCents(l.residual_cents)}</span></div>
      </div>
      <p className="small muted">
        Dal {formatDate(l.date)}{l.due_date ? ` · da restituire entro il ${formatDate(l.due_date)}` : ''}{l.note ? ` · ${l.note}` : ''}
      </p>
      {moves.length > 0 && (
        <>
          <h3>Restituzioni</h3>
          <ul className="list">
            {moves.map((m) => (
              <li key={m.id} className="row">
                <div>
                  <div className="row-title">{formatCents(m.amount_cents)}</div>
                  <div className="row-sub">{formatDate(m.date)}{m.tx_id ? ' · dal movimento bancario' : ''}</div>
                </div>
                <button className="btn small" aria-label={`Elimina restituzione del ${formatDate(m.date)}`} onClick={() => people.deleteRepayment(db, l.id, m.id)}>✕</button>
              </li>
            ))}
          </ul>
        </>
      )}
      {!l.closed && l.direction === 'dato' && (
        <div className="actions">
          <button className="btn" onClick={() => sendReminder(db, l)}>Ricordaglielo su WhatsApp</button>
          <button className="btn primary" onClick={() => setSettle(true)}>Ha pagato: scegli il conto</button>
        </div>
      )}
      {!l.closed && (
        <>
          <h3>{l.direction === 'dato' ? 'Mi ha restituito (senza conto)' : 'Ho restituito'}</h3>
          <div className="grid2">
            <Field label="Importo (€)"><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={centsToInput(l.residual_cents)} /></Field>
            <Field label="Data"><input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
          </div>
          {error && <p className="error">{error}</p>}
          <button className="btn primary wide" onClick={repay}>Registra {amount.trim() ? '' : 'tutto il residuo'}</button>
          <div className="help-inline"><Help>Se la restituzione arriva sul conto, non serve: all&rsquo;import la riconosco dal nome. Oppure apri il movimento e collegalo.</Help></div>
        </>
      )}
      <div className="actions">
        <button className="btn danger" onClick={() => { if (window.confirm('Eliminare questo prestito? I movimenti collegati torneranno normali.')) { people.deletePersonLoan(db, l.id); onClose(); } }}>Elimina</button>
        <button className="btn" onClick={() => onEdit(l)}>Modifica</button>
      </div>
    </Sheet>
  );
}

export function PersonEditor({ loan, fromTx, onClose }: { loan: people.PersonLoan | null; fromTx?: TxRow; onClose: () => void }) {
  const { db, toast } = useApp();
  const names = useQuery((d) => people.personNames(d));
  const [direction, setDirection] = useState<people.PersonDirection>(loan?.direction ?? (fromTx ? (fromTx.amount_cents < 0 ? 'dato' : 'ricevuto') : 'dato'));
  const [person, setPerson] = useState(loan?.person ?? '');
  const [amount, setAmount] = useState(loan ? centsToInput(loan.amount_cents) : fromTx ? centsToInput(Math.abs(fromTx.amount_cents)) : '');
  const [date, setDate] = useState(loan?.date ?? fromTx?.date ?? todayIso());
  const [due, setDue] = useState(loan?.due_date ?? '');
  const [note, setNote] = useState(loan?.note ?? '');
  const [error, setError] = useState<string | null>(null);
  function save() {
    const c = inputToCents(amount.replace(/^-/, ''));
    if (!person.trim()) return setError('Scrivi il nome della persona.');
    if (c == null || c <= 0) return setError('Importo non valido.');
    people.savePersonLoan(db, { person, direction, amount_cents: c, date, due_date: due || null, note }, loan?.id, fromTx?.id);
    toast(fromTx ? 'Movimento collegato al prestito: non conta più come spesa o entrata.' : 'Prestito salvato.');
    onClose();
  }
  return (
    <Sheet title={loan ? 'Modifica prestito' : 'Prestito tra persone'} onClose={onClose}>
      {!fromTx && (
        <Field label="Che cosa" group>
          <Segmented label="Che cosa" value={direction} onChange={setDirection} options={DIR_OPTIONS} />
        </Field>
      )}
      {fromTx && <p className="small">{direction === 'dato' ? 'Hai prestato' : 'Hai ricevuto in prestito'} {formatCents(Math.abs(fromTx.amount_cents))} il {formatDate(fromTx.date)}.</p>}
      <Field label={direction === 'dato' ? 'A chi' : 'Da chi'} hint="Nome e cognome come compaiono nei bonifici: servono a riconoscere le restituzioni.">
        <input value={person} onChange={(e) => setPerson(e.target.value)} list="people-names" placeholder="es. Mario Rossi" autoComplete="off" />
        <datalist id="people-names">{names.map((n) => <option key={n} value={n} />)}</datalist>
      </Field>
      {!fromTx && (
        <div className="grid2">
          <Field label="Importo (€)"><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" /></Field>
          <Field label="Data"><input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
        </div>
      )}
      <Field label="Da restituire entro (facoltativo)"><input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
      <Field label="Nota (facoltativa)"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="es. biglietti concerto" /></Field>
      {error && <p className="error">{error}</p>}
      <div className="actions"><button className="btn primary" onClick={save}>Salva</button></div>
    </Sheet>
  );
}

/** Dal movimento: collega a un prestito esistente come restituzione. */
export function LinkRepayment({ tx, onClose }: { tx: TxRow; onClose: () => void }) {
  const { db, toast } = useApp();
  const dir: people.PersonDirection = tx.amount_cents > 0 ? 'dato' : 'ricevuto';
  const candidates = useQuery((d) => people.listPersonLoans(d, false).filter((l) => l.direction === dir));
  return (
    <Sheet title="Restituzione di un prestito" onClose={onClose}>
      <p className="small">{tx.amount_cents > 0 ? 'Chi ti ha restituito' : 'A chi hai restituito'} {formatCents(Math.abs(tx.amount_cents))}?</p>
      {!candidates.length ? (
        <Empty>Nessun prestito aperto in questa direzione.</Empty>
      ) : (
        <div className="picker-rows">
          {candidates.map((l) => (
            <button
              key={l.id}
              className="pick-opt"
              onClick={() => {
                people.addRepayment(db, l.id, Math.min(Math.abs(tx.amount_cents), l.residual_cents), tx.date, null, tx.id);
                toast(`Collegato a ${l.person}.`);
                onClose();
              }}
            >
              <span className="pick-main">{l.person}{l.note ? ` · ${l.note}` : ''}</span>
              <span className="pick-sub">residuo {formatCents(l.residual_cents)}</span>
            </button>
          ))}
        </div>
      )}
    </Sheet>
  );
}
