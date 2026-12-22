// Voci pianificate (scadenze, rate dei finanziamenti, F24 IMU): ognuna si apre con un tocco, da Piano,
// dal calendario e dalla scheda della liquidità, e si sceglie da quale conto usciranno i soldi,
// per tutta la serie o solo per quella voce.
import { useState } from 'react';
import { AccountSelect, CategorySelect, Field, Money, Picker, Segmented, Sheet, centsToInput, inputToCents, useApp, useQuery } from './common';
import * as plan from '../domain/planRepo';
import * as repo from '../domain/repo';
import { RECURRENCES, SUGGESTED_REMINDERS, type Recurrence, type Reminder } from '../domain/plans';
import { addMonths, formatDate, todayIso } from '../domain/dates';
import { formatCents } from './privacy';
import { LoanEditor } from './Wealth';

/** Conto della voce, come bottoni che scorrono; "Nessun conto" lo toglie. */
function AccountField({ value, onChange, income, hint }: { value: number | null; onChange: (v: number | null) => void; income?: boolean; hint?: string }) {
  const n = useQuery((d) => repo.listAccounts(d).length);
  return (
    <Field label={income ? 'Su quale conto arrivano i soldi' : 'Da quale conto escono i soldi'} hint={hint} group>
      {n ? <AccountSelect value={value} onChange={onChange} buttons /> : <p className="muted small">Non hai ancora conti: aggiungine uno in Conti.</p>}
      {value != null && <button type="button" className="link small" onClick={() => onChange(null)}>Nessun conto</button>}
    </Field>
  );
}

/** Nome del conto da mostrare sotto la voce ("conto da scegliere" se manca). */
export function useAccountNames(): Map<number, string> {
  return useQuery((d) => new Map(repo.listAccounts(d).map((a) => [a.id, a.name] as const)));
}

export function accountLabel(it: plan.AgendaItem, names: Map<number, string>): string {
  if (it.amount_cents == null) return '';
  const name = it.account_id != null ? names.get(it.account_id) : null;
  return name ? `${it.amount_cents < 0 ? 'Da' : 'Su'} ${name}` : 'Conto da scegliere';
}

function seriesLabels(it: plan.AgendaItem): [string, string] | null {
  if (it.source === 'rata') return ['Tutte le rate', 'Solo questa rata'];
  if (it.source === 'fisco') return ['Tutti gli F24 IMU', 'Solo questo'];
  if (it.reminder && it.reminder.recurrence !== 'nessuna') return ['Tutte le volte', 'Solo questa volta'];
  return null;
}

/** Scheda di una voce pianificata: conto (per la serie o solo per questa) e da qui alle altre modifiche. */
export function PlannedItemSheet({ item, onClose }: { item: plan.AgendaItem; onClose: () => void }) {
  const { db, toast } = useApp();
  const series = seriesLabels(item);
  const [account, setAccount] = useState<number | null>(item.account_id ?? null);
  const [only, setOnly] = useState<'all' | 'one'>(item.account_own ? 'one' : 'all');
  const [more, setMore] = useState<'reminder' | 'loan' | 'done' | null>(null);
  const others = useQuery((d) => plan.plannedOverridesInSeries(d, item), [item.key]);
  const loan = useQuery((d) => (item.loan_id != null ? plan.loansWithStatus(d).find((l) => l.id === item.loan_id) ?? null : null), [item.loan_id]);
  const all = !series || only === 'all';
  const changed = account !== (item.account_id ?? null) || (series != null && (only === 'one') !== Boolean(item.account_own));
  const today = todayIso();

  function save() {
    plan.setPlannedAccount(db, item, account, all);
    toast(all && series ? `Conto cambiato per ${series[0].toLowerCase()}.` : 'Conto cambiato.');
    onClose();
  }

  if (more === 'reminder' && item.reminder) return <ReminderEditor reminder={item.reminder} preset={null} onClose={onClose} />;
  if (more === 'loan' && loan) return <LoanEditor loan={loan} onClose={onClose} />;
  if (more === 'done' && item.reminder) return <CompleteSheet r={item.reminder} onClose={onClose} />;

  return (
    <Sheet title={item.title} onClose={onClose}>
      <p>
        {item.date < today ? `Scaduta il ${formatDate(item.date)}` : formatDate(item.date)}
        {item.amount_cents != null ? <> · <Money cents={item.amount_cents} signed /></> : null}
        {item.source === 'rata' ? ' · rata del finanziamento' : item.source === 'fisco' ? ' · F24' : ''}
      </p>
      {item.amount_cents != null ? (
        <>
          <AccountField
            value={account}
            onChange={setAccount}
            income={item.amount_cents > 0}
          />
          {series && (
            <Field label="Vale per" group>
              <Segmented label="Vale per" value={only} onChange={setOnly} options={[{ value: 'all', label: series[0] }, { value: 'one', label: series[1] }]} />
            </Field>
          )}
          {series && all && others > 0 && <p className="muted small">{others === 1 ? 'Una voce che aveva un conto suo torna' : `${others} voci che avevano un conto loro tornano`} su questo.</p>}
          <div className="actions">
            <button className="btn primary" onClick={save} disabled={!changed}>Salva il conto</button>
          </div>
        </>
      ) : (
        <p className="muted small">Solo promemoria, senza importo.</p>
      )}
      <div className="stack planned-more">
        {item.reminder && item.date === item.reminder.due_date && (
          <button className="btn wide" onClick={() => setMore('done')}>Segna come {item.amount_cents != null && item.amount_cents > 0 ? 'incassata' : 'pagata'}</button>
        )}
        {item.reminder && <button className="btn wide" onClick={() => setMore('reminder')}>✎ Modifica importo, data e ripetizione</button>}
        {loan && <button className="btn wide" onClick={() => setMore('loan')}>✎ Modifica il finanziamento</button>}
        {item.source === 'fisco' && <p className="muted small">L’importo dell’IMU lo calcolo dagli immobili: si cambia in Conti › Immobili.</p>}
      </div>
    </Sheet>
  );
}

/** Conto e giorno del pagamento: una voce scaduta di solito è stata pagata alla scadenza, una futura oggi. */
function usePayment(due: string, cents: number | null, planned: number | null) {
  const today = todayIso();
  const [account, setAccount] = useState<number | null>(planned);
  const [date, setDate] = useState(due < today ? due : today);
  const acc = useQuery((d) => (account ? repo.listAccounts(d).find((a) => a.id === account) ?? null : null), [account]);
  const after = acc && cents && cents < 0 ? acc.balance_cents + cents : 0;
  const fields = cents ? (
    <>
      <AccountField value={account} onChange={setAccount} income={cents > 0} />
      {account != null && (
        <Field label={cents > 0 ? 'Quando sono arrivati' : 'Quando hai pagato'}>
          <input type="date" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value > today ? today : e.target.value)} />
        </Field>
      )}
      {acc && after < 0 && (
        <p className="warn">Su {acc.name} ci sono {formatCents(acc.balance_cents)}: dopo il pagamento andresti a {formatCents(after)}. Controlla di avere il fido o paga da un altro conto.</p>
      )}
    </>
  ) : null;
  return { account, date, fields };
}

export function CompleteSheet({ r, onClose }: { r: Reminder; onClose: () => void }) {
  const { db, toast } = useApp();
  const planned = useQuery((d) => plan.reminderAccount(d, r), [r.id, r.due_date, r.account_id]);
  const pay = usePayment(r.due_date, r.amount_cents, planned);
  const income = (r.amount_cents ?? 0) > 0;
  const canRecord = !!r.amount_cents && pay.account != null;
  const done = (record: boolean) => {
    plan.completeReminder(db, r.id, { record, date: pay.date, account_id: pay.account });
    toast(record ? 'Fatto, e movimento registrato.' : 'Segnata come fatta.');
    onClose();
  };
  return (
    <Sheet title={r.title} onClose={onClose}>
      <p>
        Scadenza del {formatDate(r.due_date)}
        {r.amount_cents ? <> · <Money cents={r.amount_cents} signed /></> : null}.
        {r.recurrence !== 'nessuna' ? ' Passerà alla scadenza successiva.' : ''}
      </p>
      {pay.fields}
      <div className="stack">
        {canRecord && <button className="btn primary wide" onClick={() => done(true)}>{income ? 'Incassata' : 'Pagata'}: registra anche il movimento</button>}
        <button className={`btn wide ${canRecord ? '' : 'primary'}`} onClick={() => done(false)}>
          {canRecord ? `${income ? 'Incassata' : 'Pagata'}, il movimento arriva con l’import` : r.amount_cents ? 'Fatto, senza movimento' : 'Fatto'}
        </button>
      </div>
    </Sheet>
  );
}

/** Rata di un finanziamento pagata prima (o senza) l'estratto conto. */
export function CompleteInstallmentSheet({ item, onClose }: { item: plan.AgendaItem; onClose: () => void }) {
  const { db, toast } = useApp();
  const pay = usePayment(item.date, item.amount_cents, item.account_id ?? null);
  const early = item.date > todayIso();
  const done = (record: boolean) => {
    plan.completeInstallment(db, item, { record, date: pay.date, account_id: pay.account });
    toast(record ? 'Rata pagata e movimento registrato.' : 'Rata segnata come pagata. Si annulla dal finanziamento, in Conti.');
    onClose();
  };
  const canRecord = pay.account != null;
  return (
    <Sheet title={item.title} onClose={onClose}>
      <p>Rata del {formatDate(item.date)}{item.amount_cents ? <> · <Money cents={item.amount_cents} signed /></> : null}.</p>
      {early && <p className="muted small">Non è ancora scaduta: segnala solo se l’hai già pagata in anticipo.</p>}
      {pay.fields}
      <div className="stack">
        {canRecord && <button className="btn primary wide" onClick={() => done(true)}>Pagata: registra anche il movimento</button>}
        <button className={`btn wide ${canRecord ? '' : 'primary'}`} onClick={() => done(false)}>
          {canRecord ? 'Pagata, il movimento arriva con l’import' : 'Fatto, senza movimento'}
        </button>
      </div>
    </Sheet>
  );
}

export function ReminderEditor({ reminder, preset, onClose }: { reminder: Reminder | null; preset: { title: string; recurrence: Recurrence } | null; onClose: () => void }) {
  const { db } = useApp();
  const [title, setTitle] = useState(reminder?.title ?? preset?.title ?? '');
  const [dir, setDir] = useState<'uscita' | 'entrata' | 'memo'>(reminder ? (reminder.amount_cents == null ? 'memo' : reminder.amount_cents < 0 ? 'uscita' : 'entrata') : 'uscita');
  const [amount, setAmount] = useState(reminder?.amount_cents ? centsToInput(Math.abs(reminder.amount_cents)) : '');
  const [date, setDate] = useState(reminder?.due_date ?? addMonths(todayIso(), 1));
  const [rec, setRec] = useState<Recurrence>(reminder?.recurrence ?? preset?.recurrence ?? 'nessuna');
  const [category, setCategory] = useState<number | null>(reminder?.category_id ?? null);
  const [account, setAccount] = useState<number | null>(reminder?.account_id ?? null);
  const [notice, setNotice] = useState(String(reminder?.notice_days ?? 3));
  const [notes, setNotes] = useState(reminder?.notes ?? '');
  const scope = reminder?.scope ?? null; // ambito dei dati già salvati: resta com'è
  const [error, setError] = useState<string | null>(null);
  const hint = SUGGESTED_REMINDERS.find((s) => s.title === title)?.hint;

  function save() {
    if (!title.trim()) return setError('Scrivi cosa scade.');
    let cents: number | null = null;
    if (dir !== 'memo') {
      const c = inputToCents(amount.replace(/^-/, ''));
      if (c == null || c === 0) return setError('Importo non valido (es. 180,00), oppure scegli "Solo promemoria".');
      cents = dir === 'uscita' ? -Math.abs(c) : Math.abs(c);
    }
    plan.saveReminder(db, { title, amount_cents: cents, due_date: date, recurrence: rec, category_id: dir === 'memo' ? null : category, account_id: account, notice_days: Math.max(0, Number(notice) || 0), notes, scope }, reminder?.id);
    onClose();
  }

  return (
    <Sheet title={reminder ? 'Modifica scadenza' : 'Nuova scadenza'} onClose={onClose}>
      <Field label="Cosa" hint={hint}>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="es. Bollo auto, IMU, assicurazione" />
      </Field>
      <Field label="Tipo" group>
        <Segmented label="Tipo" value={dir} onChange={setDir} options={[{ value: 'uscita', label: 'Da pagare' }, { value: 'entrata', label: 'Da incassare' }, { value: 'memo', label: 'Solo promemoria' }]} />
      </Field>
      <div className="grid2">
        {dir !== 'memo' && (
          <Field label="Importo (€)">
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" />
          </Field>
        )}
        <Field label="Prossima scadenza">
          <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </Field>
      </div>
      {dir !== 'memo' && <AccountField value={account} onChange={setAccount} income={dir === 'entrata'} />}
      <Field label="Si ripete">
        <Picker value={rec} onChange={setRec} title="Si ripete" options={RECURRENCES.map((r) => ({ value: r.value, label: r.label }))} />
      </Field>
      <Field label="Avvisami prima di (giorni)">
        <input inputMode="numeric" value={notice} onChange={(e) => setNotice(e.target.value.replace(/\D/g, ''))} />
      </Field>
      {dir !== 'memo' && (
        <>
          <Field label="Categoria">
            <CategorySelect value={category} onChange={setCategory} kind={dir === 'uscita' ? 'uscita' : 'entrata'} />
          </Field>
        </>
      )}
      <Field label="Note">
        <input value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      {error && <p className="error">{error}</p>}
      <div className="actions">
        {reminder && <button className="btn danger" onClick={() => { if (window.confirm('Eliminare questa scadenza?')) { plan.deleteReminder(db, reminder.id); onClose(); } }}>Elimina</button>}
        <button className="btn primary" onClick={save}>Salva</button>
      </div>
    </Sheet>
  );
}

