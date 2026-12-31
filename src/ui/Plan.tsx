import { CatTile, Ic } from './icons';
import { CalendarClock, CalendarPlus, ChartLine, Check, Gauge, KeyRound, Repeat } from 'lucide-react';
import { useState } from 'react';
import { Empty, Field, Money, Picker, Segmented, Sheet, centsToInput, inputToCents, useApp, useQuery } from './common';
import * as plan from '../domain/planRepo';
import { RECURRENCES, SUGGESTED_REMINDERS, daysUntil, type Recurrence, type Reminder } from '../domain/plans';
import { addDays, addMonths, formatDate, formatMonth, todayIso } from '../domain/dates';
import { formatCents, maskNum } from './privacy';
import { GROUP } from '../domain/money';
import { plannedCategory } from '../domain/groupColors';
import { openOrDownload } from './session';
import { isNative } from '../platform/native';
import { isIOS } from '../platform/ios';
import { SubscriptionsView } from './Subscriptions';
import { RentalsView } from './Rentals';
import { usePlus } from './plusAction';
import { MatchDoubts } from './MatchDoubts';
import { CompleteInstallmentSheet, CompleteSheet, PlannedItemSheet, ReminderEditor, accountLabel, useAccountNames } from './PlannedItem';

type View = 'scadenze' | 'abbonamenti' | 'affitti' | 'budget' | 'previsione';

export function PlanPage({ initialView }: { initialView?: View }) {
  const [view, setView] = useState<View>(initialView ?? 'scadenze');
  return (
    <section className="page">
      <h1>Piano</h1>
      <div className="plan-tabs">
      <Segmented<View>
        label="Sezione"
        value={view}
        onChange={setView}
        options={[{ value: 'scadenze', label: 'Scadenze', icon: CalendarClock }, { value: 'abbonamenti', label: 'Abbonamenti', icon: Repeat }, { value: 'affitti', label: 'Affitti', icon: KeyRound, title: 'Affitti e noleggi' }, { value: 'budget', label: 'Budget', icon: Gauge }, { value: 'previsione', label: 'Previsione', icon: ChartLine }]}
      />
      </div>
      <div className="spacer" />
      {(view === 'scadenze' || view === 'abbonamenti') && <MatchDoubts />}
      {view === 'scadenze' && <Deadlines />}
      {view === 'abbonamenti' && <SubscriptionsView />}
      {view === 'affitti' && <RentalsView />}
      {view === 'budget' && <Budgets />}
      {view === 'previsione' && <ForecastView />}
    </section>
  );
}

// ---------- Scadenze ----------

function Deadlines() {
  const { db, toast } = useApp();
  const today = todayIso();
  const items = useQuery((d) => plan.agenda(d, today, addDays(today, 120)), [today]);
  const reminderCount = useQuery((d) => plan.listReminders(d).length);
  const [editing, setEditing] = useState<Reminder | 'new' | null>(null);
  const [preset, setPreset] = useState<{ title: string; recurrence: Recurrence } | null>(null);
  usePlus('Scadenza', 'Nuova scadenza', () => { setPreset(null); setEditing('new'); });
  const [doing, setDoing] = useState<Reminder | null>(null);
  const [open, setOpen] = useState<plan.AgendaItem | null>(null);
  const [rata, setRata] = useState<plan.AgendaItem | null>(null);
  // di ogni finanziamento si segna come pagata solo la rata più vicina
  const nextRate = new Set<string>();
  const seenLoans = new Set<number>();
  for (const it of items) if (it.source === 'rata' && it.loan_id != null && !seenLoans.has(it.loan_id)) { seenLoans.add(it.loan_id); nextRate.add(it.key); }
  const names = useAccountNames();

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
        <button className="btn" onClick={exportIcs} aria-label="Esporta nel calendario" title="Esporta nel calendario"><Ic i={CalendarPlus} /> Calendario</button>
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
                  <AgendaIcon item={it} />
                  <button className="agenda-main" onClick={() => setOpen(it)} aria-label={`${it.title}: apri per modificare`}>
                    <div className="row-title wrap">{it.title}</div>
                    <div className="row-sub">
                      {formatDate(it.date)} · {d < 0 ? `scaduta da ${-d} gg` : d === 0 ? 'oggi' : `tra ${d} gg`}
                      {it.reminder && it.reminder.recurrence !== 'nessuna' ? ` · ${RECURRENCES.find((r) => r.value === it.reminder!.recurrence)?.label.toLowerCase()}` : ''}
                      {it.source === 'rata' ? ' · rata automatica' : it.source === 'fattura' ? ' · fattura' : it.source === 'fisco' ? (it.estimated ? ' · importo stimato' : ' · F24') : ''}
                    </div>
                    {it.amount_cents != null && <div className={`row-sub plan-acc ${it.account_id == null ? 'todo' : ''}`}>{accountLabel(it, names)} </div>}
                  </button>
                  <div className="row-actions">
                    {it.amount_cents != null && <Money cents={it.amount_cents} signed calm={d >= 0} />}
                    {it.reminder && it.date === it.reminder.due_date && (
                      <DoneButton title={it.title} onClick={() => setDoing(it.reminder!)} />
                    )}
                    {nextRate.has(it.key) && <DoneButton title={it.title} onClick={() => setRata(it)} />}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {editing && <ReminderEditor reminder={editing === 'new' ? null : editing} preset={preset} onClose={() => setEditing(null)} />}
      {doing && <CompleteSheet r={doing} onClose={() => setDoing(null)} />}
      {open && <PlannedItemSheet item={open} onClose={() => setOpen(null)} />}
      {rata && <CompleteInstallmentSheet item={rata} onClose={() => setRata(null)} />}
    </>
  );
}

/** Icona della voce: la categoria scelta nella scadenza, altrimenti quella che si capisce dal titolo, altrimenti un calendario. */
function AgendaIcon({ item }: { item: plan.AgendaItem }) {
  const id = item.reminder?.category_id ?? null;
  const own = useQuery((d) => (id == null ? undefined : d.get<{ name: string; grp: string | null }>('SELECT c.name, p.name AS grp FROM categories c LEFT JOIN categories p ON p.id = c.parent_id WHERE c.id = ?', [id])), [id]);
  const cat = own ? { group: own.grp ?? own.name, name: own.name } : plannedCategory(item.title);
  if (!cat) return <CatTile><CalendarClock size={18} strokeWidth={1.7} className="cat-icon" /></CatTile>;
  return <CatTile name={cat.name} group={cat.group} />;
}

/** Spunta tonda "Fatto": segna pagata la voce (chiede prima conferma). */
function DoneButton({ title, onClick }: { title: string; onClick: () => void }) {
  return <button type="button" className="done-btn" onClick={onClick} aria-label={`Fatto: ${title}`} title="Fatto"><Check size={18} strokeWidth={2} aria-hidden="true" /></button>;
}

// ---------- Budget ----------

function Budgets() {
  const { db } = useApp();
  const [month, setMonth] = useState(todayIso().slice(0, 7));
  const rows = useQuery((d) => plan.budgetForecast(d, month), [month]);
  const [adding, setAdding] = useState<plan.BudgetRow | 'new' | null>(null);
  usePlus('Budget', 'Nuovo budget per categoria', () => setAdding('new'));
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

const euro = (c: number) => `${maskNum(Math.round(c / 100).toLocaleString('it-IT', GROUP))} €`;

function ForecastView() {
  const f = useQuery((d) => plan.forecast(d, 6));
  const min = Math.min(0, ...f.months.map((m) => m.balance_cents), f.start_cents);
  const max = Math.max(1, ...f.months.map((m) => m.balance_cents), f.start_cents);
  const W = 340, H = 170, top = 30, bottom = 140;
  const y = (v: number) => bottom - ((v - min) / (max - min || 1)) * (bottom - top);
  const pts = [f.start_cents, ...f.months.map((m) => m.balance_cents)];
  const pad = 22; // i punti ai bordi non si tagliano
  const step = (W - pad * 2) / (pts.length - 1);
  const x = (i: number) => pad + i * step;
  const last = pts.length - 1;
  return (
    <>
      <div className="card">
        <h2>Liquidità prevista</h2>
        <figure className="chart">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Previsione della liquidità a fine mese">
            {min < 0 && <line x1="0" x2={W} y1={y(0)} y2={y(0)} className="axis zero" />}
            <polygon className="fc-area" points={`${x(0)},${y(min)} ${pts.map((v, i) => `${x(i)},${y(v)}`).join(' ')} ${x(last)},${y(min)}`} />
            <polyline points={pts.map((v, i) => `${x(i)},${y(v)}`).join(' ')} className="fc-line" />
            {pts.map((v, i) => (
              <circle key={i} cx={x(i)} cy={y(v)} r="4" className={v < 0 ? 'fc-dot neg' : 'fc-dot'}>
                <title>{formatCents(v)}</title>
              </circle>
            ))}
            <text x={4} y={y(pts[0]) - 12} className="fc-label">{euro(pts[0])}</text>
            <text x={W - 4} y={y(pts[last]) - 12} textAnchor="end" className="fc-label">{euro(pts[last])}</text>
            {['oggi', ...f.months.map((m) => formatMonth(m.month).split(' ')[0])].map((t, i) => (
              <text key={i} x={x(i)} y={H - 6} textAnchor="middle" className="tick">{t}</text>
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
