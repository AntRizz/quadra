import { useState } from 'react';
import { Empty, Money, Sheet, useApp, useQuery, Help } from './common';
import * as subs from '../domain/subscriptions';
import { saveReminder } from '../domain/planRepo';
import { RECURRENCES } from '../domain/plans';
import { addMonths, formatDate, todayIso } from '../domain/dates';
import { formatCents } from '../domain/money';

export function SubscriptionsView() {
  const today = todayIso();
  const list = useQuery((db) => subs.detectSubscriptions(db, today), [today]);
  const ignored = useQuery((db) => subs.detectSubscriptions(db, today, { includeIgnored: true }).filter((s) => subs.ignoredSubscriptions(db).includes(s.key)), [today]);
  const [open, setOpen] = useState<subs.Subscription | null>(null);
  const [showOff, setShowOff] = useState(false);
  const active = list.filter((s) => s.active && s.kind === 'abbonamento');
  const fixed = list.filter((s) => s.active && s.kind === 'fissa');
  const off = list.filter((s) => !s.active);
  const tot = subs.subscriptionTotals(list, 'abbonamento');
  const totFixed = subs.subscriptionTotals(list, 'fissa');
  return (
    <>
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
          Qui compaiono da soli gli abbonamenti e le spese che si ripetono (streaming, palestra, telefono, assicurazioni…): li riconosco quando lo stesso addebito torna a intervalli regolari. Servono almeno 3 mesi di movimenti importati.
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
      <div className="help-inline"><Help>Riconosciuti dai movimenti: stesso esercente, importo simile, a intervalli regolari. Toccane uno per aggiungerlo alle scadenze o toglierlo dalla lista.</Help></div>
      {open && <SubSheet s={open} onClose={() => setOpen(null)} />}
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
            {s.active ? ` · prossimo ${formatDate(s.next_date)}` : ` · ultimo ${formatDate(s.last_date)}`}
            {s.tracked ? ' · in scadenze' : ''}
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
  const rec = subs.cadenceRecurrence(s.cadence);
  function track() {
    if (!rec) return;
    const today = todayIso();
    let due = s.next_date;
    const step = RECURRENCES.find((r) => r.value === rec)?.months || 1;
    for (let k = 0; due < today && k < 24; k++) due = addMonths(due, step);
    saveReminder(db, { title: s.name, amount_cents: -s.amount_cents, due_date: due, recurrence: rec, category_id: s.category_id, account_id: s.account_id, notice_days: 3, notes: 'Abbonamento riconosciuto dai movimenti' });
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
      <p className="small">
        {s.count} addebiti {subs.cadenceLabel(s.cadence)} dal {formatDate(s.first_date)} · ultimo il {formatDate(s.last_date)}.
        {s.active ? ` Il prossimo è atteso verso il ${formatDate(s.next_date)}.` : ` L'addebito atteso verso il ${formatDate(s.next_date)} non è arrivato: forse l'hai disdetto.`}
        {s.previous_cents != null ? ` Fino al ${formatDate(s.changed_on!)} costava ${formatCents(s.previous_cents)}.` : ''}
      </p>
      <div className="actions">
        <button className="btn" onClick={() => { subs.setSubscriptionIgnored(db, s.key, true); toast('Tolto dalla lista.'); onClose(); }}>Non è un abbonamento</button>
        {rec && !s.tracked && s.active && <button className="btn primary" onClick={track}>Aggiungi alle scadenze</button>}
      </div>
      {s.tracked && <div className="help-inline"><Help>È già tra le scadenze: i prossimi addebiti vengono abbinati da soli all&rsquo;import.</Help></div>}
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
