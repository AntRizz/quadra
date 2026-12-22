import { useState } from 'react';
import { AccountSelect, AddButton, Empty, Field, Money, Picker, Segmented, Sheet, centsToInput, inputToCents, useApp, useQuery, Help } from './common';
import * as plan from '../domain/planRepo';
import { listAccounts } from '../domain/repo';
import { LOAN_FREQS, LOAN_KINDS, amortization, earlyRepayment, type AmortMethod, type LoanKind } from '../domain/plans';
import { addMonths, formatDate, formatMonth, todayIso } from '../domain/dates';
import { formatCents } from './privacy';
import { GoalPlanFields } from './Goals';
import { goalPlans, goalProjection, setGoalPlan } from '../domain/month';
import { CatIcon } from './icons';

// ---------- Mutui e prestiti ----------

export function LoansSection() {
  const loans = useQuery((d) => plan.loansWithStatus(d));
  const [editing, setEditing] = useState<plan.LoanWithStatus | 'new' | null>(null);
  const [detail, setDetail] = useState<plan.LoanWithStatus | null>(null);
  const names = useQuery((d) => new Map(listAccounts(d).map((a) => [a.id, a.name] as const)));
  const total = loans.reduce((s, l) => s + l.status.residual_cents, 0);
  return (
    <>
      <div className="page-head">
        <h2>Mutui e prestiti</h2>
        <AddButton label="Aggiungi un mutuo o prestito" text="Aggiungi" onClick={() => setEditing('new')} />
      </div>
      {!loans.length ? (
        <Empty>Inserisci mutuo, prestiti o finanziamenti: calcolo il piano di ammortamento, il debito residuo e le prossime rate.</Empty>
      ) : (
        <ul className="list card">
          {loans.map((l) => (
            <li key={l.id}>
              <button className="row" onClick={() => setDetail(l)}>
                <div>
                  <div className="row-title">{l.name}</div>
                  <div className="meter"><div className="meter-fill good" style={{ width: `${Math.round(l.status.progress * 100)}%` }} /></div>
                  <div className="row-sub">
                    {l.status.paid}/{l.status.schedule.length} rate · {l.status.next ? `prossima ${formatDate(l.status.next.date)} ${formatCents(l.status.next.payment_cents)}` : 'estinto'}
                  </div>
                  {l.status.next && <div className={`row-sub plan-acc ${l.account_id == null ? 'todo' : ''}`}>{l.account_id != null && names.get(l.account_id) ? `Rate da ${names.get(l.account_id)}` : 'Conto delle rate da scegliere'}</div>}
                </div>
                <Money cents={-l.status.residual_cents} />
              </button>
            </li>
          ))}
          {loans.length > 1 && (
            <li className="row total-row"><div className="row-title">Debito residuo totale</div><Money cents={-total} /></li>
          )}
        </ul>
      )}
      {detail && <LoanDetail loan={loans.find((l) => l.id === detail.id) ?? detail} onClose={() => setDetail(null)} onEdit={() => { setEditing(detail); setDetail(null); }} />}
      {editing && <LoanEditor loan={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

/** Conto da cui escono le rate, subito in cima alla scheda: si cambia con un tocco e vale per tutte le rate. */
function LoanAccount({ loan }: { loan: plan.LoanWithStatus }) {
  const { db, toast } = useApp();
  const current = useQuery((d) => d.get<{ account_id: number | null }>('SELECT account_id FROM loans WHERE id = ?', [loan.id])?.account_id ?? null, [loan.id]);
  const own = useQuery((d) => d.get<{ n: number }>("SELECT COUNT(*) AS n FROM plan_accounts WHERE item_key LIKE ?", [`l${loan.id}-%`])?.n ?? 0, [loan.id]);
  const set = (id: number | null) => {
    db.transaction(() => {
      db.run('UPDATE loans SET account_id = ? WHERE id = ?', [id, loan.id], false);
      db.run('DELETE FROM plan_accounts WHERE item_key LIKE ?', [`l${loan.id}-%`], false);
    });
    toast(id ? 'Conto delle rate cambiato.' : 'Tolto il conto delle rate.');
  };
  return (
    <Field label="Da quale conto escono le rate" hint={own ? `${own === 1 ? 'Una rata ha' : `${own} rate hanno`} un conto scelto a parte (da Piano › Scadenze): scegliendo qui tornano su questo.` : 'Vale per tutte le rate. Per cambiarlo a una sola rata, toccala in Piano › Scadenze.'} group>
      <AccountSelect value={current} onChange={set} buttons />
      {current != null && <button type="button" className="link small" onClick={() => set(null)}>Nessun conto</button>}
    </Field>
  );
}

const FREQ_LABEL: Record<number, string> = { 1: 'mensili', 3: 'trimestrali', 6: 'semestrali', 12: 'annuali' };

/** Rientro anticipato: rimborso parziale una tantum e/o qualcosa in più a ogni rata. */
function Prepay({ loan }: { loan: plan.LoanWithStatus }) {
  const [lump, setLump] = useState('');
  const [extra, setExtra] = useState('');
  const [mode, setMode] = useState<'durata' | 'rata'>('durata');
  const l = inputToCents(lump) ?? 0;
  const e = inputToCents(extra) ?? 0;
  const r = earlyRepayment(loan, { lump_cents: l, extra_cents: e, mode }, todayIso(), loan.status);
  const touched = l > 0 || e > 0;
  return (
    <div className="card soft" style={{ marginTop: 12 }}>
      <h3 style={{ marginTop: 0 }}>Rientro anticipato</h3>
      <div className="grid2">
        <Field label="Rimborso parziale oggi (€)"><input inputMode="decimal" value={lump} onChange={(ev) => setLump(ev.target.value)} placeholder="0,00" /></Field>
        <Field label="In più a ogni rata (€)"><input inputMode="decimal" value={extra} onChange={(ev) => setExtra(ev.target.value)} placeholder="0,00" /></Field>
      </div>
      {l > 0 && (
        <Field label="Dopo il rimborso" group>
          <Segmented label="Effetto del rimborso" value={mode} onChange={setMode} options={[{ value: 'durata', label: 'Stessa rata, finisce prima' }, { value: 'rata', label: 'Stessa durata, rata più bassa' }]} />
        </Field>
      )}
      {touched ? (
        <>
          <div className="bigline"><span>Rate che restano</span><span>{r.rates_before} → <b>{r.rates_after}</b></span></div>
          <div className="bigline"><span>Ultima rata</span><span>{r.end_before ? formatDate(r.end_before) : '—'} → <b>{r.end_after ? formatDate(r.end_after) : '—'}</b></span></div>
          <div className="bigline"><span>Prossima rata</span><span>{formatCents(r.payment_before_cents)} → <b>{formatCents(r.payment_after_cents)}</b></span></div>
          <div className="bigline"><span>Interessi ancora da pagare</span><span>{formatCents(r.interest_before_cents)} → <b>{formatCents(r.interest_after_cents)}</b></span></div>
          <div className="bigline"><span>Risparmi di interessi</span><b className="pos">{formatCents(r.saved_cents)}</b></div>
        </>
      ) : (
        <div className="help-inline"><Help>Scrivi una cifra per vedere quante rate e quanti interessi risparmi.</Help></div>
      )}
      <div className="help-inline"><Help>Sui mutui per la casa delle persone fisiche l&rsquo;estinzione anticipata è senza penale (art. 120-ter TUB). Per gli altri finanziamenti controlla il contratto: la commissione non è inclusa.</Help></div>
    </div>
  );
}

function LoanDetail({ loan, onClose, onEdit }: { loan: plan.LoanWithStatus; onClose: () => void; onEdit: () => void }) {
  const s = loan.status;
  const { db, toast } = useApp();
  const matched = useQuery((d) => plan.paidInstallments(d, loan.id), [loan.id]);
  // rate segnate "Fatto" a mano, senza movimento: si possono annullare
  const marked = useQuery((d) => plan.markedInstallments(d, loan.id).filter((n) => !d.get('SELECT 1 FROM transactions WHERE plan_ref = ?', [`l:${loan.id}:${n}`])), [loan.id]);
  const [all, setAll] = useState(false);
  const unpaid = new Set(s.unpaid.map((r) => r.n));
  const rows = all ? s.schedule : s.schedule.slice(Math.max(0, s.paid - 2), s.paid + 12);
  return (
    <Sheet title={loan.name} onClose={onClose}>
      <LoanAccount loan={loan} />
      <div className="kpis">
        <div className="kpi"><span className="kpi-label">Debito residuo</span><span className="kpi-value"><Money cents={s.residual_cents} /></span></div>
        <div className="kpi"><span className="kpi-label">Rata</span><span className="kpi-value"><Money cents={(s.next ?? s.schedule[s.schedule.length - 1]).payment_cents} /></span></div>
        <div className="kpi"><span className="kpi-label">Interessi ancora da pagare</span><span className="kpi-value"><Money cents={s.remaining_interest_cents} /></span></div>
        <div className="kpi"><span className="kpi-label">Fine</span><span className="kpi-value small-v">{formatDate(s.last_date)}</span></div>
      </div>
      <p className="muted small">
        Capitale {formatCents(loan.principal_cents)} · TAN {loan.annual_rate.toLocaleString('it-IT')}% · {s.schedule.length} rate {FREQ_LABEL[loan.freq ?? 1] ?? 'mensili'} · ammortamento {loan.method}
        {loan.lender ? ` · ${loan.lender}` : ''}. Interessi totali {formatCents(s.total_interest_cents)}.
      </p>
      <div className="table-wrap">
        <table className="amort">
          <thead>
            <tr><th>N.</th><th>Data</th><th>Rata</th><th>Capitale</th><th>Interessi</th><th>Residuo</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.n} className={r.n === s.next?.n ? 'next' : unpaid.has(r.n) ? '' : 'paid'}>
                <td>{r.n}{matched.has(r.n) ? <span className="paid-mark" title="Rata pagata"> ✓</span> : null}</td>
                <td>{formatDate(r.date)}</td>
                <td>{formatCents(r.payment_cents)}</td>
                <td>{formatCents(r.principal_cents)}</td>
                <td>{formatCents(r.interest_cents)}</td>
                <td>{formatCents(r.residual_cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {matched.size > 0 && <p className="muted small">✓ = rata pagata: trovata tra i movimenti o segnata con &ldquo;Fatto&rdquo; ({matched.size} rate).</p>}
      {marked.length > 0 && (
        <ul className="list">
          {marked.map((n) => (
            <li key={n} className="row">
              <div>
                <div className="row-title">Rata {n}/{s.schedule.length} segnata pagata a mano</div>
                <div className="row-sub">{s.schedule[n - 1] ? formatDate(s.schedule[n - 1].date) : ''} · il movimento non è ancora arrivato</div>
              </div>
              <button className="btn small" onClick={() => { plan.unmarkInstallment(db, loan.id, n); toast(`Rata ${n} di nuovo da pagare.`); }}>Annulla</button>
            </li>
          ))}
        </ul>
      )}
      {!all && s.schedule.length > rows.length && <button className="btn small" onClick={() => setAll(true)}>Mostra tutte le {s.schedule.length} rate</button>}
      {s.residual_cents > 0 && <Prepay loan={loan} />}
      <div className="actions">
        <button className="btn primary" onClick={onEdit}>Modifica</button>
      </div>
    </Sheet>
  );
}

export function LoanEditor({ loan, onClose }: { loan: plan.LoanWithStatus | null; onClose: () => void }) {
  const { db } = useApp();
  const [name, setName] = useState(loan?.name ?? '');
  const [kind, setKind] = useState<LoanKind>(loan?.kind ?? 'mutuo');
  const [lender, setLender] = useState(loan?.lender ?? '');
  const [principal, setPrincipal] = useState(loan ? centsToInput(loan.principal_cents) : '');
  const [rate, setRate] = useState(loan ? String(loan.annual_rate).replace('.', ',') : '');
  const [years, setYears] = useState(loan ? String(loan.months % 12 ? loan.months : loan.months / 12) : '');
  const [unit, setUnit] = useState<'anni' | 'mesi'>(loan && loan.months % 12 ? 'mesi' : 'anni');
  const [first, setFirst] = useState(loan?.first_date ?? addMonths(todayIso(), 1));
  const [method, setMethod] = useState<AmortMethod>(loan?.method ?? 'francese');
  const [account, setAccount] = useState<number | null>(loan?.account_id ?? null);
  const [notes, setNotes] = useState(loan?.notes ?? '');
  const [freq, setFreq] = useState<number>(loan?.freq ?? 1);
  const [error, setError] = useState<string | null>(null);

  const p = inputToCents(principal);
  const r = Number(rate.replace(',', '.'));
  const dur = Number(years.replace(',', '.'));
  const months = unit === 'anni' ? Math.round(dur * 12) : Math.round(dur);
  const preview = p && p > 0 && months > 0 && Number.isFinite(r) && r >= 0 && /^\d{4}-\d{2}-\d{2}$/.test(first)
    ? amortization({ principal_cents: p, annual_rate: r, first_date: first, months, method, freq })
    : null;

  function save() {
    if (!name.trim()) return setError('Dai un nome (es. Mutuo casa).');
    if (!preview || !p) return setError('Controlla capitale, tasso, durata e data della prima rata.');
    plan.saveLoan(db, { name, kind, lender, principal_cents: p, annual_rate: r, first_date: first, months, method, account_id: account, notes, freq, scope: loan?.scope ?? null }, loan?.id);
    onClose();
  }

  return (
    <Sheet title={loan ? 'Modifica finanziamento' : 'Nuovo mutuo o prestito'} onClose={onClose}>
      <Field label="Nome"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="es. Mutuo casa, Prestito auto" /></Field>
      <Field label="Tipo"><Picker value={kind} onChange={setKind} title="Tipo" options={LOAN_KINDS.map((k) => ({ value: k.value, label: k.label }))} /></Field>
      <Field label="Banca o finanziaria"><input value={lender} onChange={(e) => setLender(e.target.value)} /></Field>
      <div className="grid2">
        <Field label="Capitale (€)" hint="Importo finanziato, dal contratto."><input inputMode="decimal" value={principal} onChange={(e) => setPrincipal(e.target.value)} placeholder="150000,00" /></Field>
        <Field label="TAN (%)" hint="Tasso annuo nominale, non il TAEG."><input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="3,25" /></Field>
      </div>
      <div className="grid2">
        <Field label={`Durata (${unit})`}><input inputMode="decimal" value={years} onChange={(e) => setYears(e.target.value)} placeholder={unit === 'anni' ? '25' : '60'} /></Field>
        <Field label="Unità" group><Segmented label="Unità" value={unit} onChange={setUnit} options={[{ value: 'anni', label: 'anni' }, { value: 'mesi', label: 'mesi' }]} /></Field>
      </div>
      <Field label="Data della prima rata"><input type="date" value={first} onChange={(e) => e.target.value && setFirst(e.target.value)} /></Field>
      <Field label="Rate" group hint="Molti prestiti agrari hanno rate semestrali o annuali.">
        <Segmented label="Frequenza delle rate" value={freq} onChange={setFreq} options={LOAN_FREQS.map((f) => ({ value: f.value, label: f.label }))} />
      </Field>
      <Field label="Ammortamento" group hint="Quasi tutti i mutui e prestiti in Italia sono alla francese (rata costante).">
        <Segmented label="Ammortamento" value={method} onChange={setMethod} options={[{ value: 'francese', label: 'Francese (rata fissa)' }, { value: 'italiano', label: 'Italiano' }]} />
      </Field>
      <Field label="Conto di addebito"><AccountSelect value={account} onChange={setAccount} placeholder="Nessuno" /></Field>
      <Field label="Note"><input value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      {preview && (
        <p className="card soft small">
          Rata {method === 'francese' ? '' : 'iniziale '}<strong>{formatCents(preview[0].payment_cents)}</strong> · interessi totali {formatCents(preview.reduce((s, x) => s + x.interest_cents, 0))} · ultima rata {formatDate(preview[preview.length - 1].date)}.
          Se la rata del contratto è diversa di pochi euro, controlla il TAN o la data della prima rata.
        </p>
      )}
      {error && <p className="error">{error}</p>}
      <div className="actions">
        {loan && <button className="btn danger" onClick={() => { if (window.confirm('Eliminare questo finanziamento?')) { plan.deleteLoan(db, loan.id); onClose(); } }}>Elimina</button>}
        <button className="btn primary" onClick={save}>Salva</button>
      </div>
    </Sheet>
  );
}

// ---------- Salvadanai ----------

export function GoalsSection() {
  const goals = useQuery((d) => plan.listGoals(d, null));
  const plans = useQuery((d) => goalPlans(d));
  const [editing, setEditing] = useState<plan.Goal | 'new' | null>(null);
  const [moving, setMoving] = useState<plan.Goal | null>(null);
  return (
    <>
      <div className="page-head">
        <h2>Obiettivi</h2>
        <AddButton label="Aggiungi un obiettivo" text="Aggiungi" onClick={() => setEditing('new')} />
      </div>
      {!goals.length ? (
        <GoalQuickStart onPick={(n) => setEditing({ id: 0, name: n, target_cents: 0, target_date: null, archived: 0, saved_cents: 0, scope: 'casa' })} />
      ) : (
        <ul className="list card">
          {goals.map((g) => {
            const p = g.target_cents ? Math.min(1, g.saved_cents / g.target_cents) : 0;
            const need = plan.monthlyNeeded(g);
            const pr = goalProjection(g, plans[g.id] ?? null);
            return (
              <li key={g.id} className="row goal-row">
                <button className="agenda-main" onClick={() => setEditing(g)}>
                  <div className="row-title"><CatIcon name={g.name} size={16} />{g.name}</div>
                  <div className="meter"><div className="meter-fill good" style={{ width: `${Math.round(p * 100)}%` }} /></div>
                  <div className="row-sub">
                    {formatCents(g.saved_cents)} di {formatCents(g.target_cents)} ({Math.round(p * 100)}%)
                    {g.target_date ? ` · entro ${formatDate(g.target_date)}` : ''}
                    {pr.plan ? ` · ${formatCents(pr.plan.monthly_cents)}/mese il ${pr.plan.day}` : need ? ` · servono ${formatCents(need)}/mese` : ''}
                    {pr.eta && g.saved_cents < g.target_cents ? ` · ci arrivi a ${formatMonth(pr.eta.slice(0, 7))}` : g.saved_cents >= g.target_cents ? ' · raggiunto' : ''}
                  </div>
                </button>
                <button className="btn small" onClick={() => setMoving(g)}>± Versa</button>
              </li>
            );
          })}
        </ul>
      )}
      {editing && <GoalEditor goal={editing === 'new' ? null : editing} defaultScope="casa" onClose={() => setEditing(null)} />}
      {moving && <GoalMove goal={moving} onClose={() => setMoving(null)} />}
    </>
  );
}

function GoalEditor({ goal, onClose, defaultScope }: { goal: plan.Goal | null; onClose: () => void; defaultScope: 'casa' | 'impresa' }) {
  const { db } = useApp();
  const scope = goal?.scope ?? defaultScope;
  const [name, setName] = useState(goal?.name ?? '');
  const [target, setTarget] = useState(goal?.target_cents ? centsToInput(goal.target_cents) : '');
  const [date, setDate] = useState(goal?.target_date ?? '');
  const existing = goal ? goalPlans(db)[goal.id] : undefined;
  const [monthly, setMonthly] = useState(existing ? centsToInput(existing.monthly_cents) : '');
  const [day, setDay] = useState(existing?.day ?? 27);
  const [error, setError] = useState<string | null>(null);
  function save() {
    const c = inputToCents(target);
    if (!name.trim()) return setError('Dai un nome all’obiettivo.');
    if (c == null || c <= 0) return setError('Obiettivo non valido.');
    const id = plan.saveGoal(db, { name, target_cents: c, target_date: date || null, scope }, goal?.id || undefined);
    const m = inputToCents(monthly);
    // la quota vale dal mese in corso; se la cambi, i mesi già accantonati restano
    setGoalPlan(db, id, m && m > 0 ? { monthly_cents: m, day, since: existing?.since ?? todayIso().slice(0, 7) } : null);
    onClose();
  }
  return (
    <Sheet title={goal?.id ? 'Modifica obiettivo' : 'Nuovo obiettivo'} onClose={onClose}>
      <Field label="Nome"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="es. Fondo emergenze, Vacanze, Auto" /></Field>
      <div className="grid2">
        <Field label="Obiettivo (€)"><input inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="3000,00" /></Field>
        <Field label="Entro (facoltativo)"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
      <GoalPlanFields goal={goal} monthly={monthly} day={day} onMonthly={setMonthly} onDay={setDay} target={inputToCents(target)} date={date} />
      <div className="help-inline"><Help>Ogni mese, il giorno scelto, Quadra mette da parte la quota nell&rsquo;obiettivo. È un accantonamento: non sposta soldi tra i conti. Consiglio diffuso: un fondo emergenze pari a 3–6 mesi di spese.</Help></div>
      {error && <p className="error">{error}</p>}
      <div className="actions">
        {goal?.id ? <button className="btn danger" onClick={() => { if (window.confirm('Eliminare questo obiettivo?')) { plan.deleteGoal(db, goal.id); onClose(); } }}>Elimina</button> : null}
        <button className="btn primary" onClick={save}>Salva</button>
      </div>
    </Sheet>
  );
}

function GoalMove({ goal, onClose }: { goal: plan.Goal; onClose: () => void }) {
  const { db, toast } = useApp();
  const [dir, setDir] = useState<'in' | 'out'>('in');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  function save() {
    const c = inputToCents(amount.replace(/^-/, ''));
    if (c == null || c <= 0) return setError('Importo non valido.');
    plan.addGoalMove(db, goal.id, dir === 'in' ? c : -c);
    toast(dir === 'in' ? `Versati ${formatCents(c)} in ${goal.name}.` : `Prelevati ${formatCents(c)} da ${goal.name}.`);
    onClose();
  }
  return (
    <Sheet title={goal.name} onClose={onClose}>
      <Field label="Operazione" group>
        <Segmented label="Operazione" value={dir} onChange={setDir} options={[{ value: 'in', label: 'Metto da parte' }, { value: 'out', label: 'Prelevo' }]} />
      </Field>
      <Field label="Importo (€)"><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" autoFocus /></Field>
      <div className="picker-chips">
        {[20, 50, 100, 200].map((v) => (
          <button key={v} className="pick-opt" onClick={() => setAmount(`${v},00`)}><span className="pick-main">{v} €</span></button>
        ))}
      </div>
      <div className="help-inline"><Help>Il salvadanaio è un accantonamento: non sposta soldi tra i conti. Se li sposti davvero (es. su un conto deposito), registralo anche come giroconto.</Help></div>
      {error && <p className="error">{error}</p>}
      <div className="actions"><button className="btn primary" onClick={save}>Conferma</button></div>
    </Sheet>
  );
}

const QUICK_GOALS = ['Fondo emergenze', 'Auto', 'Casa', 'Viaggio', 'Matrimonio', 'Telefono nuovo', 'Corso', 'Qualcosa per me'];

/** Primo obiettivo con un tocco (come Pennii): si sceglie il nome, il resto nell'editor. */
function GoalQuickStart({ onPick }: { onPick: (name: string) => void }) {
  return (
    <div className="card">
      <p className="small">Per cosa stai risparmiando?</p>
      <div className="chip-row">
        {QUICK_GOALS.map((n) => <button key={n} type="button" className="chip-opt" onClick={() => onPick(n)}><CatIcon name={n} size={15} />{n}</button>)}
      </div>
    </div>
  );
}
