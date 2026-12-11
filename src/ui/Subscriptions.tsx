import { useState } from 'react';
import { AccountSelect, Empty, Field, Money, Segmented, Sheet, centsToInput, inputToCents, useApp, useQuery, Help } from './common';
import * as subs from '../domain/subscriptions';
import { saveReminder } from '../domain/planRepo';
import { RECURRENCES, type Recurrence, type Reminder } from '../domain/plans';
import { addMonths, formatDate, todayIso } from '../domain/dates';
import { formatCents } from './privacy';

export function SubscriptionsView() {
  const today = todayIso();
  const list = useQuery((db) => subs.detectSubscriptions(db, today), [today]);
  const ignored = useQuery((db) => subs.detectSubscriptions(db, today, { includeIgnored: true }).filter((s) => subs.ignoredSubscriptions(db).includes(s.key)), [today]);
  const [open, setOpen] = useState<subs.Subscription | null>(null);
  const [showOff, setShowOff] = useState(false);
  const [adding, setAdding] = useState(false);
  const active = list.filter((s) => s.active && s.kind === 'abbonamento');
  const fixed = list.filter((s) => s.active && s.kind === 'fissa');
  const off = list.filter((s) => !s.active);
  const tot = subs.subscriptionTotals(list, 'abbonamento');
  const totFixed = subs.subscriptionTotals(list, 'fissa');
  return (
    <>
      <div className="actions left">
        <button className="btn primary" onClick={() => setAdding(true)}>+ Aggiungi un abbonamento</button>
      </div>
      {(active.length > 0 || fixed.length > 0) && (
        <div className="card summary">
          <div className="summary-grid">
            <div className="sum-item"><span className="kpi-label">Attivi</span><span className="sum-value">{tot.count}</span></div>
            <div className="sum-item"><span className="kpi-label">Al mese</span><span className="sum-value">{formatCents(tot.monthly_cents)}</span></div>
            <div className="sum-item"><span className="kpi-label">All&rsquo;anno</span><span className="sum-value">{formatCents(tot.yearly_cents)}</span></div>
          </div>
          {fixed.length > 0 && <p className="summary-foot">Più spese fisse (affitto, rate, versamenti) per {formatCents(totFixed.monthly_cents)} al mese</p>}
        </div>
      )}
      {!list.length ? (
        <Empty>
          Qui compaiono da soli gli abbonamenti e le spese che si ripetono (streaming, palestra, telefono, assicurazioni…): li riconosco quando lo stesso addebito torna a intervalli regolari, dopo circa 3 mesi di movimenti importati. Puoi anche aggiungerli subito a mano con la data di rinnovo: entrano nel piano e, quando l&rsquo;import li ritrova, li collego a quello che hai scritto.
        </Empty>
      ) : (
        <>
        {active.length > 0 && <h3>Abbonamenti e bollette</h3>}
        <ul className="list card">
          {active.map((s) => <SubRow key={s.key} s={s} onOpen={() => setOpen(s)} />)}
          {!active.length && <li className="row"><span className="muted small">Nessun abbonamento attivo riconosciuto.</span></li>}
          {off.length > 0 && (
            <li className="row">
              <button className="link" onClick={() => setShowOff(!showOff)}>{showOff ? 'Nascondi i forse disdetti' : `Forse disdetti (${off.length})`}</button>
            </li>
          )}
          {showOff && off.map((s) => <SubRow key={s.key} s={s} onOpen={() => setOpen(s)} />)}
        </ul>
        {fixed.length > 0 && (
          <>
            <h3>Spese fisse</h3>
            <ul className="list card">{fixed.map((s) => <SubRow key={s.key} s={s} onOpen={() => setOpen(s)} />)}</ul>
          </>
        )}
        </>
      )}
      {ignored.length > 0 && <IgnoredList items={ignored} />}
      <div className="help-inline"><Help>Riconosciuti dai movimenti (stesso esercente, importo simile, a intervalli regolari) oppure aggiunti a mano. Quelli a mano entrano subito nel piano; quando l&rsquo;import trova gli stessi addebiti li collego, senza doppioni. Toccane uno per modificarlo, interromperlo o toglierlo.</Help></div>
      {open && <SubSheet s={open} onClose={() => setOpen(null)} />}
      {adding && <ManualSubSheet onClose={() => setAdding(false)} />}
    </>
  );
}

function SubRow({ s, onOpen }: { s: subs.Subscription; onOpen: () => void }) {
  const up = s.previous_cents != null && s.amount_cents > s.previous_cents;
  return (
    <li>
      <button className="row" onClick={onOpen}>
        <div>
          <div className="row-title">{s.name}</div>
          <div className="row-sub">
            {formatCents(s.amount_cents)} {subs.cadenceLabel(s.cadence)}
            {s.ended_on ? ` · interrotto, ultimo pagamento ${formatDate(s.ended_on)}` : s.active ? ` · rinnovo ${formatDate(s.next_date)}` : ` · ultimo ${formatDate(s.last_date)}`}
            {s.manual_id != null ? (s.count ? ' · riconosciuto nei movimenti' : ' · aggiunto a mano') : s.tracked ? ' · in scadenze' : ''}
          </div>
          {s.previous_cents != null && (
            <span className={`chip ${up ? 'todo' : ''}`}>{up ? '▲ aumentato' : '▼ diminuito'} da {formatCents(s.previous_cents)}{s.changed_on ? ` (${formatDate(s.changed_on)})` : ''}</span>
          )}
        </div>
        <span className="sub-month"><Money cents={-s.monthly_cents} /><small>/mese</small></span>
      </button>
    </li>
  );
}

function SubSheet({ s, onClose }: { s: subs.Subscription; onClose: () => void }) {
  const { db, toast } = useApp();
  const [mode, setMode] = useState<'view' | 'edit' | 'stop'>('view');
  const manual = useQuery((d) => (s.manual_id != null ? d.get<Reminder>('SELECT * FROM reminders WHERE id = ?', [s.manual_id]) ?? null : null), [s.manual_id]);
  if (mode === 'edit' && manual) return <ManualSubSheet edit={manual} onClose={onClose} />;
  if (mode === 'stop' && manual) return <StopSheet r={manual} onClose={onClose} />;
  const rec = subs.cadenceRecurrence(s.cadence);
  function track() {
    if (!rec) return;
    const today = todayIso();
    let due = s.next_date;
    const step = RECURRENCES.find((r) => r.value === rec)?.months || 1;
    for (let k = 0; due < today && k < 24; k++) due = addMonths(due, step);
    const id = saveReminder(db, { title: s.name, amount_cents: -s.amount_cents, due_date: due, recurrence: rec, category_id: s.category_id, account_id: s.account_id, notice_days: 3, notes: 'Abbonamento riconosciuto dai movimenti' });
    db.run("UPDATE reminders SET kind = 'abbonamento', sub_key = ? WHERE id = ?", [s.key, id]);
    toast(`Aggiunto alle scadenze: ti avviso prima del ${formatDate(due)}.`);
    onClose();
  }
  return (
    <Sheet title={s.name} onClose={onClose}>
      <div className="kpis">
        <div className="kpi"><span className="kpi-label">Ogni addebito</span><span className="kpi-value">{formatCents(s.amount_cents)}</span></div>
        <div className="kpi"><span className="kpi-label">Al mese</span><span className="kpi-value">{formatCents(s.monthly_cents)}</span></div>
        <div className="kpi"><span className="kpi-label">All&rsquo;anno</span><span className="kpi-value">{formatCents(s.yearly_cents)}</span></div>
      </div>
      {s.count === 0 ? (
        <p className="small">
          Aggiunto a mano. {s.ended_on ? `Interrotto: ultimo pagamento il ${formatDate(s.ended_on)}.` : `Prossimo rinnovo il ${formatDate(s.next_date)}: è già nel piano e nella liquidità impegnata.`} Quando l&rsquo;import trova gli stessi addebiti lo riconosco e lo collego qui, senza crearne un altro.
        </p>
      ) : (
      <p className="small">
        {s.count} addebiti {subs.cadenceLabel(s.cadence)} dal {formatDate(s.first_date)} · ultimo il {formatDate(s.last_date)}.
        {s.active ? ` Il prossimo è atteso verso il ${formatDate(s.next_date)}.` : ` L'addebito atteso verso il ${formatDate(s.next_date)} non è arrivato: forse l'hai disdetto.`}
        {s.previous_cents != null ? ` Fino al ${formatDate(s.changed_on!)} costava ${formatCents(s.previous_cents)}.` : ''}
        {s.ended_on ? ` Interrotto: ultimo pagamento il ${formatDate(s.ended_on)}.` : ''}
      </p>
      )}
      {manual ? (
        <div className="actions">
          <button className="btn danger" onClick={() => { if (window.confirm(`Eliminare «${s.name}»? Sparisce dal piano; i movimenti restano.`)) { db.run('DELETE FROM reminders WHERE id = ?', [manual.id]); toast('Abbonamento eliminato.'); onClose(); } }}>Elimina</button>
          {manual.end_date
            ? <button className="btn primary" onClick={() => { subs.resumeSubscription(db, manual.id); toast('Abbonamento ripreso: di nuovo nel piano.'); onClose(); }}>Riprendi</button>
            : <button className="btn" onClick={() => setMode('stop')}>Interrompi</button>}
          <button className="btn primary" onClick={() => setMode('edit')}>Modifica</button>
        </div>
      ) : (
        <div className="actions">
          <button className="btn" onClick={() => { subs.setSubscriptionIgnored(db, s.key, true); toast('Tolto dalla lista.'); onClose(); }}>Non è un abbonamento</button>
          {rec && !s.tracked && s.active && <button className="btn primary" onClick={track}>Aggiungi alle scadenze</button>}
        </div>
      )}
      {s.tracked && !manual && <div className="help-inline"><Help>È già tra le scadenze: i prossimi addebiti vengono abbinati da soli all&rsquo;import.</Help></div>}
      {!rec && <div className="help-inline"><Help>Le spese settimanali non diventano scadenze: le trovi qui e nelle statistiche.</Help></div>}
    </Sheet>
  );
}

function IgnoredList({ items }: { items: subs.Subscription[] }) {
  const { db } = useApp();
  const [show, setShow] = useState(false);
  return (
    <div className="ignored">
      <button className="link small" onClick={() => setShow(!show)}>{show ? 'Nascondi' : `Tolti dalla lista (${items.length})`}</button>
      {show && (
        <ul className="list">
          {items.map((s) => (
            <li key={s.key} className="row">
              <div><div className="row-title">{s.name}</div><div className="row-sub">{formatCents(s.amount_cents)} {subs.cadenceLabel(s.cadence)}</div></div>
              <button className="btn small" onClick={() => subs.setSubscriptionIgnored(db, s.key, false)}>Rimetti</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const SUB_RECURRENCES = RECURRENCES.filter((r) => r.value !== 'nessuna');

/** Abbonamento a mano: nome, importo, ogni quanto, conto e data del prossimo rinnovo. */
function ManualSubSheet({ edit, onClose }: { edit?: Reminder; onClose: () => void }) {
  const { db, toast } = useApp();
  const [title, setTitle] = useState(edit?.title ?? '');
  const [amount, setAmount] = useState(edit?.amount_cents ? centsToInput(Math.abs(edit.amount_cents)) : '');
  const [rec, setRec] = useState<Recurrence>(edit?.recurrence && edit.recurrence !== 'nessuna' ? edit.recurrence : 'mensile');
  const [account, setAccount] = useState<number | null>(edit?.account_id ?? null);
  const [date, setDate] = useState(edit?.due_date ?? todayIso());
  const [error, setError] = useState<string | null>(null);
  function save() {
    if (!title.trim()) return setError('Scrivi il nome (es. Netflix, ricarica telefono).');
    const c = inputToCents(amount.replace(/^-/, ''));
    if (c == null || c <= 0) return setError('Importo non valido (es. 9,99).');
    if (!date) return setError('Scegli la data del prossimo rinnovo.');
    subs.saveManualSubscription(db, { title, amount_cents: c, recurrence: rec, account_id: account, due_date: date }, edit?.id);
    toast(edit ? 'Abbonamento aggiornato.' : `Aggiunto: rinnovo il ${formatDate(date)}, già nel piano.`);
    onClose();
  }
  return (
    <Sheet title={edit ? 'Modifica abbonamento' : 'Nuovo abbonamento'} onClose={onClose}>
      <Field label="Nome">
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="es. Netflix, ricarica telefono, palestra" />
      </Field>
      <div className="grid2">
        <Field label="Importo (€)">
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" />
        </Field>
        <Field label="Prossimo rinnovo">
          <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </Field>
      </div>
      <Field label="Ogni quanto" group>
        <Segmented label="Ogni quanto" value={rec} onChange={setRec} options={SUB_RECURRENCES.map((r) => ({ value: r.value, label: r.label.replace('Ogni ', '') }))} />
      </Field>
      <Field label="Da quale conto" hint="Serve a riconoscere gli addebiti all'import e a contarlo nella liquidità di quel conto.">
        <AccountSelect value={account} onChange={setAccount} placeholder="Nessuno" />
      </Field>
      {error && <p className="error">{error}</p>}
      <div className="actions"><button className="btn" onClick={onClose}>Annulla</button><button className="btn primary" onClick={save}>Salva</button></div>
    </Sheet>
  );
}

/** Interrompi: data dell'ultimo pagamento ed eventuale conguaglio (da pagare o da ricevere). */
export function StopSheet({ r, onClose, onStop, what = 'abbonamento' }: { r: Reminder; onClose: () => void; onStop?: (last: string, adj: { cents: number; date: string } | null) => void; what?: string }) {
  const { db, toast } = useApp();
  const [last, setLast] = useState(todayIso());
  const [adjDir, setAdjDir] = useState<'none' | 'pay' | 'get'>('none');
  const [adj, setAdj] = useState('');
  const [adjDate, setAdjDate] = useState(todayIso());
  const [error, setError] = useState<string | null>(null);
  function save() {
    let a: { cents: number; date: string } | null = null;
    if (adjDir !== 'none') {
      const c = inputToCents(adj.replace(/^-/, ''));
      if (c == null || c <= 0) return setError('Importo del conguaglio non valido.');
      a = { cents: adjDir === 'pay' ? -c : c, date: adjDate };
    }
    if (onStop) onStop(last, a);
    else subs.stopSubscription(db, r.id, last, a);
    toast(`Interrotto: dopo il ${formatDate(last)} non è più nel piano.${a ? ' Conguaglio aggiunto alle scadenze.' : ''}`);
    onClose();
  }
  return (
    <Sheet title={`Interrompi ${r.title}`} onClose={onClose}>
      <p className="small muted">Indica l&rsquo;ultimo pagamento: i rinnovi dopo questa data spariscono dal piano. Lo storico resta.</p>
      <Field label="Data dell’ultimo pagamento">
        <input type="date" value={last} onChange={(e) => e.target.value && setLast(e.target.value)} />
      </Field>
      <Field label="Conguaglio" group>
        <Segmented label="Conguaglio" value={adjDir} onChange={setAdjDir} options={[{ value: 'none', label: 'Nessuno' }, { value: 'pay', label: 'Da pagare' }, { value: 'get', label: 'Da ricevere' }]} />
      </Field>
      {adjDir !== 'none' && (
        <div className="grid2">
          <Field label="Importo (€)"><input inputMode="decimal" value={adj} onChange={(e) => setAdj(e.target.value)} placeholder="0,00" /></Field>
          <Field label="Entro il"><input type="date" value={adjDate} onChange={(e) => e.target.value && setAdjDate(e.target.value)} /></Field>
        </div>
      )}
      {error && <p className="error">{error}</p>}
      <div className="actions"><button className="btn" onClick={onClose}>Annulla</button><button className="btn primary" onClick={save}>Interrompi {what}</button></div>
    </Sheet>
  );
}
