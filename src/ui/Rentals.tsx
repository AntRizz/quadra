// Affitti e noleggi: contratti con canone (casa, auto a lungo termine, altro). I canoni entrano nel
// piano e nella liquidità impegnata; disdetta, riscatto e cauzione diventano scadenze collegate.
import { useState } from 'react';
import { AccountSelect, Empty, Field, Help, Money, Segmented, Sheet, Toggle, centsToInput, inputToCents, useApp, useQuery } from './common';
import * as rent from '../domain/rentals';
import { RECURRENCES, type Recurrence, type Reminder } from '../domain/plans';
import { addMonths, formatDate, todayIso } from '../domain/dates';
import { formatCents } from './privacy';
import { StopSheet } from './Subscriptions';

const REC = RECURRENCES.filter((r) => r.value !== 'nessuna');

export function RentalsView() {
  const list = useQuery((db) => rent.listRentals(db));
  const [open, setOpen] = useState<rent.Rental | 'new' | null>(null);
  const [closing, setClosing] = useState<rent.Rental | null>(null);
  const active = list.filter((r) => !r.done);
  const closed = list.filter((r) => r.done);
  const monthly = active.reduce((s, r) => s + rent.monthlyCost(r), 0);
  const deposits = active.reduce((s, r) => s + r.d.deposit_cents, 0);
  return (
    <>
      <div className="actions left">
        <button className="btn primary" onClick={() => setOpen('new')}>+ Aggiungi affitto o noleggio</button>
      </div>
      {active.length > 0 && (
        <div className="card summary">
          <div className="summary-grid">
            <div className="sum-item"><span className="kpi-label">Contratti</span><span className="sum-value">{active.length}</span></div>
            <div className="sum-item"><span className="kpi-label">Al mese</span><span className="sum-value">{formatCents(monthly)}</span></div>
            <div className="sum-item"><span className="kpi-label">Cauzioni</span><span className="sum-value">{formatCents(deposits)}</span></div>
          </div>
        </div>
      )}
      {!list.length ? (
        <Empty>Affitto di casa, noleggio auto a lungo termine, attrezzature o macchinari: scrivi canone, durata e condizioni. I canoni entrano nel piano e nella liquidità impegnata, e ti avviso in tempo per disdetta, riscatto e restituzione della cauzione. Mutui e finanziamenti stanno in Patrimonio › Finanziamenti e contano già nel piano.</Empty>
      ) : (
        <ul className="list card">
          {active.map((r) => <RentalRow key={r.id} r={r} onOpen={() => setOpen(r)} />)}
          {closed.length > 0 && <li className="row"><span className="muted small">Chiusi</span></li>}
          {closed.map((r) => <RentalRow key={r.id} r={r} onOpen={() => setOpen(r)} />)}
        </ul>
      )}
      <div className="help-inline"><Help>Se il canone è già tra i movimenti importati, lo riconosco e lo collego al contratto: non lo conto due volte. Con il rinnovo tacito il canone resta nel piano anche dopo la fine del contratto, finché non lo chiudi.</Help></div>
      {open && <RentalSheet r={open === 'new' ? null : open} onClose={() => setOpen(null)} onCloseContract={(r) => { setOpen(null); setClosing(r); }} />}
      {closing && <CloseRental r={closing} onClose={() => setClosing(null)} />}
    </>
  );
}

function RentalRow({ r, onOpen }: { r: rent.Rental; onOpen: () => void }) {
  const nd = rent.noticeDate(r);
  const left = rent.remainingCost(r);
  const type = rent.RENTAL_TYPES.find((t) => t.value === r.d.type)?.label ?? 'Noleggio';
  const soon = nd && !r.done && nd >= todayIso() && nd <= addMonths(todayIso(), 2);
  return (
    <li>
      <button className="row" onClick={onOpen}>
        <div>
          <div className="row-title">{r.title}</div>
          <div className="row-sub">
            {type} · {formatCents(rent.rentPerPayment(r))} {REC.find((x) => x.value === r.recurrence)?.label.toLowerCase()}
            {r.done ? ` · chiuso${r.end_date ? ` il ${formatDate(r.end_date)}` : ''}` : ` · prossimo ${formatDate(r.due_date)}`}
            {!r.done && r.d.tacit_renewal ? ' · rinnovo tacito' : ''}
            {!r.done && !r.d.tacit_renewal && r.end_date ? ` · fine ${formatDate(r.end_date)}` : ''}
          </div>
          {soon && <span className="chip todo">Disdetta entro il {formatDate(nd!)}</span>}
          {left && <span className="chip">Restano {left.payments} canoni, {formatCents(left.cents)}</span>}
        </div>
        <span className="sub-month"><Money cents={-rent.monthlyCost(r)} /><small>/mese</small></span>
      </button>
    </li>
  );
}

function euroField(v: string): number {
  return v.trim() ? inputToCents(v.replace(/^-/, '')) ?? -1 : 0;
}

function RentalSheet({ r, onClose, onCloseContract }: { r: rent.Rental | null; onClose: () => void; onCloseContract: (r: rent.Rental) => void }) {
  const { db, toast } = useApp();
  const d0 = r?.d ?? rent.emptyDetails('casa');
  const [type, setType] = useState<rent.RentalType>(d0.type);
  const [title, setTitle] = useState(r?.title ?? '');
  const [amount, setAmount] = useState(r ? centsToInput(r.amount_cents) : '');
  const [extra, setExtra] = useState(d0.extra_cents ? centsToInput(d0.extra_cents) : '');
  const [rec, setRec] = useState<Recurrence>(r?.recurrence && r.recurrence !== 'nessuna' ? r.recurrence : 'mensile');
  const [due, setDue] = useState(r?.due_date ?? todayIso());
  const [account, setAccount] = useState<number | null>(r?.account_id ?? null);
  const [start, setStart] = useState(d0.start_date ?? '');
  const [endDate, setEndDate] = useState(r ? (r.d.contract_end ?? r.end_date ?? '') : '');
  const [tacit, setTacit] = useState(d0.tacit_renewal);
  const [renewal, setRenewal] = useState(String(d0.renewal_months || ''));
  const [notice, setNotice] = useState(String(d0.notice_months || ''));
  const [deposit, setDeposit] = useState(d0.deposit_cents ? centsToInput(d0.deposit_cents) : '');
  const [upfront, setUpfront] = useState(d0.upfront_cents ? centsToInput(d0.upfront_cents) : '');
  const [istat, setIstat] = useState(d0.istat);
  const [km, setKm] = useState(d0.km_year ? String(d0.km_year) : '');
  const [extraKm, setExtraKm] = useState(d0.extra_km_cents ? centsToInput(d0.extra_km_cents) : '');
  const [buyout, setBuyout] = useState(d0.buyout_cents ? centsToInput(d0.buyout_cents) : '');
  const [buyPlan, setBuyPlan] = useState(d0.buyout_planned);
  const [error, setError] = useState<string | null>(null);

  function changeType(t: rent.RentalType) {
    setType(t);
    if (!r) {
      const e = rent.emptyDetails(t);
      setTacit(e.tacit_renewal);
      setNotice(String(e.notice_months || ''));
      setRenewal(String(e.renewal_months || ''));
    }
  }

  function save() {
    if (!title.trim()) return setError(type === 'casa' ? 'Scrivi un nome (es. Casa in affitto, Box).' : 'Scrivi un nome (es. Auto a noleggio).');
    const c = inputToCents(amount.replace(/^-/, ''));
    if (c == null || c <= 0) return setError('Canone non valido (es. 650,00).');
    const nums = { extra: euroField(extra), deposit: euroField(deposit), upfront: euroField(upfront), extraKm: euroField(extraKm), buyout: euroField(buyout) };
    if (Object.values(nums).some((x) => x < 0)) return setError('Controlla gli importi: uno non è valido.');
    if (endDate && endDate < due && !tacit) return setError('La fine del contratto è prima del prossimo canone.');
    const details = {
      type, start_date: start || null, deposit_cents: nums.deposit, upfront_cents: nums.upfront,
      notice_months: Math.max(0, Number(notice) || 0), tacit_renewal: tacit, renewal_months: Math.max(0, Number(renewal) || 0),
      extra_cents: nums.extra, istat, km_year: Math.max(0, Number(km.replace(/\D/g, '')) || 0), extra_km_cents: nums.extraKm,
      buyout_cents: nums.buyout, buyout_planned: buyPlan && nums.buyout > 0,
    };
    rent.saveRental(db, { title, amount_cents: c, recurrence: rec, account_id: account, due_date: due, end_date: endDate || null, details }, r?.id);
    toast(r ? 'Contratto aggiornato.' : 'Contratto aggiunto: i canoni sono nel piano.');
    onClose();
  }

  const isCar = type === 'auto';
  const isHome = type === 'casa';
  return (
    <Sheet title={r ? 'Modifica contratto' : 'Nuovo affitto o noleggio'} onClose={onClose}>
      <Field label="Tipo" group>
        <Segmented label="Tipo" value={type} onChange={changeType} options={rent.RENTAL_TYPES.map((t) => ({ value: t.value, label: t.label }))} />
      </Field>
      <Field label="Nome">
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={isHome ? 'es. Casa in affitto, box' : isCar ? 'es. Auto a noleggio' : 'es. Muletto, posto barca'} />
      </Field>
      <div className="grid2">
        <Field label="Canone (€)"><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" /></Field>
        <Field label="Prossimo canone"><input type="date" value={due} onChange={(e) => e.target.value && setDue(e.target.value)} /></Field>
      </div>
      <Field label="Ogni quanto" group>
        <Segmented label="Ogni quanto" value={rec} onChange={setRec} options={REC.map((x) => ({ value: x.value, label: x.label.replace('Ogni ', '') }))} />
      </Field>
      {isHome && (
        <Field label="Spese in più per rata (€)" hint="Condominio, acconto utenze o altre spese che paghi insieme al canone. Si sommano al canone nel piano.">
          <input inputMode="decimal" value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="0,00" />
        </Field>
      )}
      <Field label="Da quale conto" hint="Serve a riconoscere il canone all'import e a contarlo nella liquidità di quel conto.">
        <AccountSelect value={account} onChange={setAccount} placeholder="Nessuno" />
      </Field>
      <div className="grid2">
        <Field label="Inizio contratto"><input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
        <Field label="Fine contratto"><input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} /></Field>
      </div>
      <Toggle label="Rinnovo tacito" sub={isHome ? 'Es. 4+4 o 3+2: se non disdici, continua' : 'Se non disdici, il contratto continua'} checked={tacit} onChange={setTacit} />
      <div className="grid2">
        <Field label="Preavviso disdetta (mesi)" hint="Ti avviso prima della data entro cui mandare la disdetta.">
          <input inputMode="numeric" value={notice} onChange={(e) => setNotice(e.target.value.replace(/\D/g, ''))} />
        </Field>
        {tacit && <Field label="Durata rinnovo (mesi)"><input inputMode="numeric" value={renewal} onChange={(e) => setRenewal(e.target.value.replace(/\D/g, ''))} /></Field>}
      </div>
      <div className="grid2">
        <Field label="Deposito cauzionale (€)" hint="Da riavere a fine contratto: lo metto tra le entrate attese alla scadenza.">
          <input inputMode="decimal" value={deposit} onChange={(e) => setDeposit(e.target.value)} placeholder="0,00" />
        </Field>
        {!isHome && <Field label="Anticipo iniziale (€)"><input inputMode="decimal" value={upfront} onChange={(e) => setUpfront(e.target.value)} placeholder="0,00" /></Field>}
      </div>
      {isHome && <Toggle label="Aggiornamento ISTAT annuale" sub="Il canone può crescere ogni anno: ricordati di aggiornare l'importo" checked={istat} onChange={setIstat} />}
      {isCar && (
        <div className="grid2">
          <Field label="Km inclusi all'anno"><input inputMode="numeric" value={km} onChange={(e) => setKm(e.target.value.replace(/\D/g, ''))} placeholder="es. 15000" /></Field>
          <Field label="Costo km in più (€/km)"><input inputMode="decimal" value={extraKm} onChange={(e) => setExtraKm(e.target.value)} placeholder="0,10" /></Field>
        </div>
      )}
      {!isHome && (
        <>
          <Field label="Riscatto finale (€)" hint="Maxi rata per tenere il bene a fine contratto, se prevista.">
            <input inputMode="decimal" value={buyout} onChange={(e) => setBuyout(e.target.value)} placeholder="0,00" />
          </Field>
          <Toggle label="Prevedo di riscattare" sub="Il riscatto entra nel piano alla fine del contratto" checked={buyPlan} onChange={setBuyPlan} />
        </>
      )}
      {r && <RentalFacts r={r} />}
      {error && <p className="error">{error}</p>}
      <div className="actions">
        {r && <button className="btn danger" onClick={() => { if (window.confirm(`Eliminare «${r.title}»? Spariscono canoni e promemoria collegati dal piano; i movimenti restano.`)) { rent.deleteRental(db, r.id); toast('Contratto eliminato.'); onClose(); } }}>Elimina</button>}
        {r && !r.done && <button className="btn" onClick={() => onCloseContract(r)}>Chiudi contratto</button>}
        <button className="btn primary" onClick={save}>Salva</button>
      </div>
    </Sheet>
  );
}

function RentalFacts({ r }: { r: rent.Rental }) {
  const nd = rent.noticeDate(r);
  const left = rent.remainingCost(r);
  const lines: string[] = [];
  if (left) lines.push(`Restano ${left.payments} canoni fino alla fine: ${formatCents(left.cents)}${r.d.buyout_planned ? ' compreso il riscatto' : ''}.`);
  if (nd) lines.push(nd >= todayIso() ? `Disdetta da mandare entro il ${formatDate(nd)}.` : `Termine per la disdetta passato il ${formatDate(nd)}.`);
  if (r.d.deposit_cents) lines.push(`Cauzione da riavere: ${formatCents(r.d.deposit_cents)}.`);
  if (r.d.km_year) lines.push(`${r.d.km_year.toLocaleString('it-IT')} km l'anno inclusi${r.d.extra_km_cents ? `, oltre ${formatCents(r.d.extra_km_cents)} al km (1.000 km in più = ${formatCents(r.d.extra_km_cents * 1000)})` : ''}.`);
  if (!lines.length) return null;
  return <ul className="small rental-facts">{lines.map((l) => <li key={l}>{l}</li>)}</ul>;
}

function CloseRental({ r, onClose }: { r: rent.Rental; onClose: () => void }) {
  const { db } = useApp();
  const asReminder = db.get<Reminder>('SELECT * FROM reminders WHERE id = ?', [r.id]);
  if (!asReminder) return null;
  return <StopSheet r={asReminder} what="contratto" onClose={onClose} onStop={(last, adj) => rent.closeRental(db, r.id, last, adj)} />;
}
