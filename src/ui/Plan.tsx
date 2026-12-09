import { useState } from 'react';
import { AccountSelect, CategorySelect, Empty, Field, Money, Picker, Segmented, Sheet, centsToInput, inputToCents, useApp, useQuery, Help } from './common';
import * as plan from '../domain/planRepo';
import * as repo from '../domain/repo';
import { RECURRENCES, SUGGESTED_REMINDERS, daysUntil, type Recurrence, type Reminder } from '../domain/plans';
import { addDays, addMonths, formatDate, formatMonth, todayIso } from '../domain/dates';
import { formatCents } from './privacy';
import { openOrDownload } from './session';
import { isNative } from '../platform/native';
import { isIOS } from '../platform/ios';
import { SubscriptionsView } from './Subscriptions';
import { ScopeField, useScopeValue } from './Business';
import { CalculatorsView } from './Calculators';
import { GroupsView } from './Groups';
import { GroceryView } from './Grocery';

type View = 'scadenze' | 'abbonamenti' | 'budget' | 'spesa' | 'insieme' | 'previsione' | 'calcolatori';

export function PlanPage() {
  const [view, setView] = useState<View>('scadenze');
  return (
    <section className="page">
      <h1>Piano</h1>
      <div className="plan-tabs">
      <Segmented<View>
        label="Sezione"
        value={view}
        onChange={setView}
        options={[{ value: 'scadenze', label: 'Scadenze' }, { value: 'abbonamenti', label: 'Abbonamenti' }, { value: 'budget', label: 'Budget' }, { value: 'spesa', label: 'Spesa' }, { value: 'insieme', label: 'Insieme' }, { value: 'previsione', label: 'Previsione' }, { value: 'calcolatori', label: 'Calcolatori' }]}
      />
      </div>
      <div className="spacer" />
      {view === 'scadenze' && <Deadlines />}
      {view === 'abbonamenti' && <SubscriptionsView />}
      {view === 'budget' && <Budgets />}
      {view === 'spesa' && <GroceryView />}
      {view === 'insieme' && <GroupsView />}
      {view === 'previsione' && <ForecastView />}
      {view === 'calcolatori' && <CalculatorsView />}
    </section>
  );
}

// ---------- Scadenze ----------

function Deadlines() {
  const { db, toast } = useApp();
  const today = todayIso();
  const sc = useScopeValue();
  const items = useQuery((d) => plan.agenda(d, today, addDays(today, 120)).filter((i) => !sc || i.scope === sc), [today, sc]);
  const reminderCount = useQuery((d) => plan.listReminders(d).length);
  const [editing, setEditing] = useState<Reminder | 'new' | null>(null);
  const [preset, setPreset] = useState<{ title: string; recurrence: Recurrence } | null>(null);
  const [doing, setDoing] = useState<Reminder | null>(null);

  const byMonth: { month: string; items: plan.AgendaItem[] }[] = [];
  for (const it of items) {
    const m = it.date < today ? today.slice(0, 7) : it.date.slice(0, 7);
    const g = byMonth.at(-1);
    if (g && g.month === m) g.items.push(it);
    else byMonth.push({ month: m, items: [it] });
  }

  function exportIcs() {
    openOrDownload(plan.calendarIcs(db), 'quadra-scadenze.ics', 'text/calendar;charset=utf-8', 'Apri con Calendario');
    if (!isNative() && !isIOS()) toast('File calendario scaricato: aprilo per aggiungere le scadenze a Google Calendar.');
  }

  return (
    <>
      <div className="actions left">
        <button className="btn primary" onClick={() => { setPreset(null); setEditing('new'); }}>+ Nuova scadenza</button>
        <button className="btn" onClick={exportIcs}>📅 Esporta nel calendario</button>
      </div>
      {reminderCount < 3 && (
        <div className="card">
          <p className="small">Scadenze tipiche: toccane una per aggiungerla.</p>
          <div className="picker-chips">
            {SUGGESTED_REMINDERS.map((s) => (
              <button key={s.title} className="pick-opt" onClick={() => { setPreset(s); setEditing('new'); }}>
                <span className="pick-main">{s.title}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {!items.length && <Empty>Nessuna scadenza nei prossimi 4 mesi.</Empty>}
      {byMonth.map((g) => (
        <div key={g.month} className="day">
          <div className="day-head">{formatMonth(g.month)}</div>
          <ul className="list">
            {g.items.map((it) => {
              const d = daysUntil(it.date, today);
              const tone = d < 0 ? 'late' : it.reminder && d <= it.reminder.notice_days ? 'soon' : '';
              return (
                <li key={it.key} className={`row agenda ${tone}`}>
                  <button className="agenda-main" onClick={() => it.reminder && setEditing(it.reminder)} disabled={!it.reminder}>
                    <div className="row-title">{it.title}</div>
                    <div className="row-sub">
                      {formatDate(it.date)} · {d < 0 ? `scaduta da ${-d} gg` : d === 0 ? 'oggi' : `tra ${d} gg`}
                      {it.reminder && it.reminder.recurrence !== 'nessuna' ? ` · ${RECURRENCES.find((r) => r.value === it.reminder!.recurrence)?.label.toLowerCase()}` : ''}
                      {it.source === 'rata' ? ' · rata automatica' : it.source === 'fattura' ? ' · fattura' : it.source === 'fisco' ? (it.estimated ? ' · importo stimato' : ' · F24') : ''}
                    </div>
                  </button>
                  <div className="row-actions">
                    {it.amount_cents != null && <Money cents={it.amount_cents} signed />}
                    {it.reminder && it.date === it.reminder.due_date && (
                      <button className="btn small" onClick={() => setDoing(it.reminder!)}>Fatto</button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      <div className="help-inline"><Help>Gli avvisi compaiono nel cruscotto quando apri l&rsquo;app. Per ricevere una notifica sul telefono anche ad app chiusa, esporta le scadenze nel calendario.</Help></div>
      {editing && <ReminderEditor reminder={editing === 'new' ? null : editing} preset={preset} onClose={() => setEditing(null)} />}
      {doing && <CompleteSheet r={doing} onClose={() => setDoing(null)} />}
    </>
  );
}

function CompleteSheet({ r, onClose }: { r: Reminder; onClose: () => void }) {
  const { db, toast } = useApp();
  const acc = useQuery((d) => (r.account_id ? repo.listAccounts(d).find((a) => a.id === r.account_id) ?? null : null), [r.account_id]);
  const short = acc && r.amount_cents && r.amount_cents < 0 && acc.balance_cents + r.amount_cents < 0 ? acc : null;
  const done = (record: boolean) => {
    plan.completeReminder(db, r.id, { record });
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
      {short && (
        <p className="warn">Su {short.name} ci sono {formatCents(short.balance_cents)}: dopo il pagamento andresti a {formatCents(short.balance_cents + r.amount_cents!)}. Controlla di avere il fido o paga da un altro conto.</p>
      )}
      <div className="stack">
        {r.amount_cents && r.account_id ? (
          <button className="btn primary wide" onClick={() => done(true)}>Pagata: registra anche il movimento</button>
        ) : null}
        <button className={`btn wide ${r.amount_cents && r.account_id ? '' : 'primary'}`} onClick={() => done(false)}>
          {r.amount_cents && r.account_id ? 'Pagata, il movimento arriva con l’import' : 'Fatto'}
        </button>
      </div>
    </Sheet>
  );
}

function ReminderEditor({ reminder, preset, onClose }: { reminder: Reminder | null; preset: { title: string; recurrence: Recurrence } | null; onClose: () => void }) {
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
  const [scope, setScope] = useState<'casa' | 'impresa' | null>(reminder?.scope ?? null);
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
          <Field label="Da quale conto" hint="Serve per registrare il movimento quando la segni come pagata.">
            <AccountSelect value={account} onChange={setAccount} placeholder="Nessuno" />
          </Field>
        </>
      )}
      <ScopeField value={scope} onChange={setScope} allowAuto />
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

// ---------- Budget ----------

function Budgets() {
  const { db } = useApp();
  const [month, setMonth] = useState(todayIso().slice(0, 7));
  const rows = useQuery((d) => plan.budgetForecast(d, month), [month]);
  const [adding, setAdding] = useState<plan.BudgetRow | 'new' | null>(null);
  const tot = rows.reduce((s, r) => ({ b: s.b + r.budget_cents, s: s.s + r.spent_cents, p: s.p + r.projected_cents }), { b: 0, s: 0, p: 0 });
  const today = todayIso();
  const isCurrent = month === today.slice(0, 7);
  const daysInMonth = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
  const dayShare = Number(today.slice(8, 10)) / daysInMonth;
  return (
    <>
      <div className="actions left">
        <button className="btn primary" onClick={() => setAdding('new')}>+ Budget per categoria</button>
      </div>
      {!rows.length ? (
        <Empty>Un budget è un tetto di spesa mensile per una categoria (es. Alimentari 500 €). Ti dico come finirai il mese al ritmo attuale, con un semaforo, e ti avviso prima di sforare.</Empty>
      ) : (
        <div className="card">
          <div className="month-nav">
            <button className="btn small" aria-label="Mese prima" onClick={() => setMonth(addMonths(`${month}-01`, -1, 1).slice(0, 7))}>‹</button>
            <h2>{formatMonth(month)}</h2>
            <button className="btn small" aria-label="Mese dopo" onClick={() => setMonth(addMonths(`${month}-01`, 1, 1).slice(0, 7))}>›</button>
          </div>
          <p className="muted small">Speso {formatCents(tot.s)} su {formatCents(tot.b)} · previsione a fine mese <b>{formatCents(tot.p)}</b>. {isCurrent ? 'La barra chiara è la previsione, la linea verticale indica a che punto del mese siamo.' : month < today.slice(0, 7) ? 'Mese chiuso: la barra mostra quanto hai speso.' : 'Mese futuro: la barra mostra le scadenze già note.'}</p>
          <ul className="list">
            {rows.map((r) => {
              const p = r.budget_cents > 0 ? r.spent_cents / r.budget_cents : 1;
              return (
                <li key={r.category_id}>
                  <button className="row budget-row" onClick={() => setAdding(r)}>
                    <div>
                      <div className="row-title"><span className={`lamp small ${r.level}`} aria-label={r.level === 'verde' ? 'In linea' : r.level === 'arancio' ? 'Attenzione' : 'Fuori budget'} /> {r.label}{r.rollover ? <span className="split-badge" title="L'avanzo passa al mese dopo">↻ riporto</span> : null}{r.custom_month ? <span className="split-badge">tetto del mese</span> : null}</div>
                      <div className="meter">
                        <div className="meter-proj" style={{ width: `${Math.min(100, (r.projected_cents / r.budget_cents) * 100)}%` }} />
                        <div className={`meter-fill ${p >= 1 ? 'm-over' : r.level === 'rosso' ? 'm-over' : r.level === 'arancio' ? 'm-warn' : ''}`} style={{ width: `${Math.min(100, p * 100)}%` }} />
                        {isCurrent && <div className="meter-today" style={{ left: `${Math.min(100, dayShare * 100)}%` }} />}
                      </div>
                      <div className="row-sub">{formatCents(r.spent_cents)} di {formatCents(r.budget_cents)} · {p >= 1 ? `superato di ${formatCents(r.spent_cents - r.budget_cents)}` : `restano ${formatCents(r.budget_cents - r.spent_cents)}`} · a fine mese circa {formatCents(r.projected_cents)}{r.upcoming_cents ? ` (con ${formatCents(r.upcoming_cents)} di scadenze)` : ''}{r.carry_cents ? ` · ${r.carry_cents > 0 ? 'avanzo' : 'sforamento'} dai mesi prima ${formatCents(r.carry_cents)}` : ''}</div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {adding && <BudgetEditor row={adding === 'new' ? null : adding} month={month} onClose={() => setAdding(null)} db={db} />}
    </>
  );
}

function BudgetEditor({ row, month, onClose }: { row: plan.BudgetRow | null; month: string; onClose: () => void; db: unknown }) {
  const { db } = useApp();
  const [cat, setCat] = useState<number | null>(row?.category_id ?? null);
  const [amount, setAmount] = useState(row ? centsToInput(row.default_cents) : '');
  const [rollover, setRollover] = useState(!!row?.rollover);
  const [monthAmount, setMonthAmount] = useState(row?.custom_month ? centsToInput(row.base_cents) : '');
  const avg = useQuery((d) => (cat ? plan.averageSpend(d, cat) : 0), [cat]);
  const [error, setError] = useState<string | null>(null);
  function save() {
    if (!cat) return setError('Scegli la categoria.');
    const c = inputToCents(amount);
    if (c == null || c <= 0) return setError('Importo non valido.');
    const mc = monthAmount.trim() ? inputToCents(monthAmount) : null;
    if (monthAmount.trim() && (mc == null || mc < 0)) return setError('Tetto del mese non valido.');
    db.transaction(() => {
      plan.setBudget(db, cat, c);
      if (rollover !== !!row?.rollover) plan.setBudgetRollover(db, cat, rollover, rollover ? month : undefined);
      plan.setBudgetMonth(db, cat, month, mc);
    });
    onClose();
  }
  return (
    <Sheet title={row ? `Budget ${row.label}` : 'Nuovo budget'} onClose={onClose}>
      {!row && (
        <Field label="Categoria" hint="Puoi scegliere un gruppo intero (es. Alimentari) o una singola voce.">
          <GroupOrCategory value={cat} onChange={setCat} />
        </Field>
      )}
      <Field label="Tetto mensile (€)" hint={avg ? `Negli ultimi 3 mesi hai speso in media ${formatCents(avg)} al mese.` : undefined}>
        <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" />
      </Field>
      {avg > 0 && !amount && <button className="btn small" onClick={() => setAmount(centsToInput(avg))}>Usa la media ({formatCents(avg)})</button>}
      <label className="check">
        <input type="checkbox" checked={rollover} onChange={(e) => setRollover(e.target.checked)} />
        <span>Riporta l&rsquo;avanzo al mese dopo <span className="muted small">(e lo sforamento si recupera nei mesi seguenti)</span></span>
      </label>
      <Field label={`Solo per ${formatMonth(month)}: tetto diverso (€)`} hint="Es. dicembre con i regali. Lascia vuoto per usare il tetto mensile.">
        <input inputMode="decimal" value={monthAmount} onChange={(e) => setMonthAmount(e.target.value)} placeholder={amount || '0,00'} />
      </Field>
      {row && row.carry_cents !== 0 && (
        <p className="small">{row.carry_cents > 0 ? 'Avanzo' : 'Sforamento'} portato dai mesi prima: <b>{formatCents(row.carry_cents)}</b> · disponibile in {formatMonth(month)}: <b>{formatCents(row.budget_cents)}</b></p>
      )}
      {error && <p className="error">{error}</p>}
      <div className="actions">
        {row && <button className="btn danger" onClick={() => { plan.setBudget(db, row.category_id, null); onClose(); }}>Togli budget</button>}
        <button className="btn primary" onClick={save}>Salva</button>
      </div>
    </Sheet>
  );
}

function GroupOrCategory({ value, onChange }: { value: number | null; onChange: (v: number | null) => void }) {
  const cats = useQuery((d) => d.all<{ id: number; name: string; parent_id: number | null; kind: string }>("SELECT id, name, parent_id, kind FROM categories WHERE kind = 'uscita' ORDER BY name"));
  const options = cats
    .filter((c) => c.parent_id == null)
    .flatMap((g) => [
      { value: g.id as number | null, label: `${g.name} (tutto il gruppo)`, short: 'Tutto il gruppo', group: g.name },
      ...cats.filter((c) => c.parent_id === g.id).map((c) => ({ value: c.id as number | null, label: `${g.name} › ${c.name}`, short: c.name, group: g.name })),
    ]);
  return <Picker value={value} onChange={onChange} options={options} title="Categoria" placeholder="Scegli la categoria" searchable chips />;
}

// ---------- Previsione ----------

function ForecastView() {
  const f = useQuery((d) => plan.forecast(d, 6));
  const min = Math.min(0, ...f.months.map((m) => m.balance_cents), f.start_cents);
  const max = Math.max(1, ...f.months.map((m) => m.balance_cents), f.start_cents);
  const W = 340, H = 170, top = 12, bottom = 140;
  const y = (v: number) => bottom - ((v - min) / (max - min || 1)) * (bottom - top);
  const pts = [f.start_cents, ...f.months.map((m) => m.balance_cents)];
  const step = W / (pts.length - 1);
  return (
    <>
      <div className="card">
        <h2>Liquidità prevista</h2>
        <figure className="chart">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Previsione della liquidità a fine mese">
            {min < 0 && <line x1="0" x2={W} y1={y(0)} y2={y(0)} className="axis zero" />}
            <polyline points={pts.map((v, i) => `${i * step},${y(v)}`).join(' ')} className="fc-line" />
            {pts.map((v, i) => (
              <circle key={i} cx={i * step} cy={y(v)} r="4" className={v < 0 ? 'fc-dot neg' : 'fc-dot'}>
                <title>{formatCents(v)}</title>
              </circle>
            ))}
            {['oggi', ...f.months.map((m) => formatMonth(m.month).split(' ')[0])].map((t, i) => (
              <text key={i} x={Math.min(W - 14, Math.max(14, i * step))} y={H - 6} textAnchor="middle" className="tick">{t}</text>
            ))}
          </svg>
        </figure>
        <ul className="list">
          {f.months.map((m) => (
            <li key={m.month} className="row">
              <div>
                <div className="row-title">Fine {formatMonth(m.month)}</div>
                <div className="row-sub">
                  {f.method === 'media' ? `media ${formatCents(m.base_net_cents)}` : ''}
                  {m.known_cents ? `${f.method === 'media' ? ' · ' : ''}scadenze ${formatCents(m.known_cents)}` : ''}
                </div>
              </div>
              <Money cents={m.balance_cents} />
            </li>
          ))}
        </ul>
      </div>
      <p className="muted small">
        {f.method === 'media'
          ? `Come la calcolo: parto dalla liquidità di oggi (${formatCents(f.start_cents)}), aggiungo ogni mese la media degli ultimi 3 mesi (entrate ${formatCents(f.avg_income_cents)}, uscite ${formatCents(f.avg_expense_cents)}, comprese le ricariche da e verso tuoi conti che non sono nell'app) e le scadenze non mensili (bollo, IMU, assicurazioni…), che la media non vede. È una stima, non una certezza.`
          : `Ho meno di 3 mesi di movimenti, quindi uso solo le scadenze e le rate che conosco, partendo dalla liquidità di oggi (${formatCents(f.start_cents)}). Con più storico la stima include anche le spese abituali.`}
      </p>
    </>
  );
}
