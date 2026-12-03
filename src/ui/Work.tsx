import { useState } from 'react';
import { Download, Sprout, Wrench, X } from 'lucide-react';
import { Empty, Field, Money, Picker, Segmented, Sheet, centsToInput, inputToCents, useApp, useQuery, Help } from './common';
import * as work from '../domain/work';
import { businessProfile, isAgricultural } from '../domain/business';
import { addMonths, formatDate, formatMonth, todayIso } from '../domain/dates';
import { formatCents } from '../domain/money';
import { downloadBytes } from './session';

type View = 'diario' | 'lavori' | 'persone' | 'mese';
const VKEY = 'quadra-work-view';

export function WorkPage({ embedded }: { embedded?: boolean } = {}) {
  const [view, setViewS] = useState<View>(() => {
    try { return (localStorage.getItem(VKEY) as View) || 'diario'; } catch { return 'diario'; }
  });
  const setView = (v: View) => { setViewS(v); try { localStorage.setItem(VKEY, v); } catch { /* comodità */ } };
  const agri = useQuery((d) => isAgricultural(businessProfile(d)));
  return (
    <section className={embedded ? '' : 'page'}>
      {!embedded && <h1>Lavoro</h1>}
      <div className="plan-tabs">
        <Segmented<View> label="Sezione" value={view} onChange={setView} options={[{ value: 'diario', label: 'Diario' }, { value: 'lavori', label: agri ? 'Appezzamenti' : 'Commesse' }, { value: 'persone', label: 'Persone' }, { value: 'mese', label: 'Mese' }]} />
      </div>
      <div className="spacer" />
      {view === 'diario' && <Diary goPeople={() => setView('persone')} />}
      {view === 'lavori' && <Jobs agri={agri} />}
      {view === 'persone' && <People agri={agri} />}
      {view === 'mese' && <Month />}
    </section>
  );
}

// ---------- Diario ----------

function Diary({ goPeople }: { goPeople: () => void }) {
  const { db, toast } = useApp();
  const workers = useQuery((d) => work.listWorkers(d));
  const jobs = useQuery((d) => work.listJobs(d));
  const recent = useQuery((d) => work.listWork(d, { limit: 60 }));
  const suggestions = useQuery((d) => work.activitySuggestions(d));
  const warnings = useQuery((d) => work.loagriWarnings(d));
  const [date, setDate] = useState(todayIso());
  const [who, setWho] = useState<number[]>([]);
  const [job, setJob] = useState<number | null>(null);
  const [activity, setActivity] = useState('');
  const [mode, setMode] = useState<'giornata' | 'mezza' | 'ore'>('giornata');
  const [hours, setHours] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!workers.length) {
    return <Empty>Prima aggiungi chi lavora: tu, i familiari, gli operai. <button className="link" onClick={goPeople}>Aggiungi persone ›</button></Empty>;
  }

  function save() {
    if (!who.length) return setError('Scegli chi ha lavorato.');
    let n = 0;
    for (const id of who) {
      const w = workers.find((x) => x.id === id)!;
      const h = mode === 'giornata' ? w.hours_per_day : mode === 'mezza' ? w.hours_per_day / 2 : Number(hours.replace(',', '.'));
      if (!(h > 0) || h > 24) return setError('Ore non valide.');
      const year = Number(date.slice(0, 4));
      if (w.role === 'loagri' && work.daysWorked(db, w.id, year) >= work.LOAGRI_MAX_DAYS && !work.listWork(db, { workerId: w.id, from: date, to: date }).length) {
        if (!window.confirm(`${w.name} ha già ${work.LOAGRI_MAX_DAYS} giornate di lavoro occasionale quest'anno: è il massimo consentito. Segnare lo stesso?`)) continue;
      }
      work.addWork(db, { date, worker_id: id, job_id: job, activity, hours: h });
      n++;
    }
    setError(null);
    setActivity('');
    if (n) toast(n === 1 ? 'Segnato.' : `Segnato per ${n} persone.`);
  }

  const byDate: { date: string; items: work.WorkEntry[] }[] = [];
  for (const r of recent) {
    const g = byDate.at(-1);
    if (g && g.date === r.date) g.items.push(r);
    else byDate.push({ date: r.date, items: [r] });
  }

  return (
    <>
      {warnings.map((w) => (
        <div key={w.worker.id} className={`banner ${w.days >= work.LOAGRI_MAX_DAYS ? '' : 'soft'}`}>
          {w.worker.name}: {w.days} giornate di lavoro occasionale quest&rsquo;anno su {work.LOAGRI_MAX_DAYS} consentite.
        </div>
      ))}
      <div className="card">
        <h2>Chi ha lavorato</h2>
        <div className="picker-chips">
          {workers.map((w) => (
            <button key={w.id} className={`pick-opt ${who.includes(w.id) ? 'on' : ''}`} aria-pressed={who.includes(w.id)} onClick={() => setWho(who.includes(w.id) ? who.filter((x) => x !== w.id) : [...who, w.id])}>
              <span className="pick-main">{w.name}</span>
            </button>
          ))}
        </div>
        <div className="grid2">
          <Field label="Giorno"><input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
          <Field label="Su cosa">
            <Picker value={job} onChange={setJob} title="Su cosa" options={[{ value: null, label: 'Generale (nessun lavoro)' }, ...jobs.map((j) => ({ value: j.id as number | null, label: j.name, sub: j.kind === 'appezzamento' ? [j.crop, j.hectares ? `${j.hectares} ha` : null].filter(Boolean).join(' · ') : j.client ?? undefined }))]} />
          </Field>
        </div>
        <Field label="Quanto" group>
          <Segmented label="Quanto" value={mode} onChange={setMode} options={[{ value: 'giornata', label: 'Giornata' }, { value: 'mezza', label: 'Mezza' }, { value: 'ore', label: 'Ore' }]} />
        </Field>
        {mode === 'ore' && <Field label="Ore"><input inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} placeholder="es. 3,5" /></Field>}
        <Field label="Attività (facoltativa)">
          <input value={activity} onChange={(e) => setActivity(e.target.value)} list="work-acts" placeholder="es. potatura, raccolta, consegna" />
          <datalist id="work-acts">{suggestions.map((s) => <option key={s} value={s} />)}</datalist>
        </Field>
        {error && <p className="error">{error}</p>}
        <button className="btn primary wide" onClick={save}>Segna</button>
      </div>

      {byDate.map((g) => (
        <div key={g.date} className="day">
          <div className="day-head">{formatDate(g.date)}</div>
          <ul className="list">
            {g.items.map((w) => (
              <li key={w.id} className="row">
                <div>
                  <div className="row-title">{w.worker_name} · {w.hours.toLocaleString('it-IT')} h</div>
                  <div className="row-sub">{[w.job_name, w.activity].filter(Boolean).join(' · ') || 'generale'} · {formatCents(w.cost_cents)}</div>
                </div>
                <button className="btn small" aria-label={`Elimina la riga di ${w.worker_name} del ${formatDate(w.date)}`} onClick={() => work.deleteWork(db, w.id)}><X size={15} strokeWidth={1.7} aria-hidden="true" /></button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </>
  );
}

// ---------- Lavori ----------

function Jobs({ agri }: { agri: boolean }) {
  const year = Number(todayIso().slice(0, 4));
  const [y, setY] = useState<number | null>(year);
  const margins = useQuery((d) => work.jobMargins(d, { year: y ?? undefined }), [y]);
  const [editing, setEditing] = useState<work.Job | 'new' | null>(null);
  return (
    <>
      <div className="actions left">
        <button className="btn primary" onClick={() => setEditing('new')}>+ {agri ? 'Appezzamento o commessa' : 'Nuova commessa'}</button>
        <Segmented label="Anno" value={y === null ? 'tutti' : String(y)} onChange={(v) => setY(v === 'tutti' ? null : Number(v))} options={[{ value: String(year - 1), label: String(year - 1) }, { value: String(year), label: String(year) }, { value: 'tutti', label: 'Tutti' }]} />
      </div>
      {!margins.length ? (
        <Empty>
          {agri
            ? 'Aggiungi i tuoi appezzamenti (nome, coltura, ettari) e le commesse per i clienti. Poi collega a ognuno ore di lavoro, spese e vendite: vedi quanto ti rende davvero ogni coltura.'
            : 'Aggiungi le commesse (lavori per i clienti). Collega ore, spese e incassi: vedi quanto ti rende ogni lavoro e ogni ora.'}
        </Empty>
      ) : (
        <ul className="list card">
          {margins.map((m) => (
            <li key={m.job.id}>
              <button className={`row ${m.job.closed ? 'archived' : ''}`} onClick={() => setEditing(m.job)}>
                <div>
                  <div className="row-title">{m.job.kind === 'appezzamento' ? <Sprout size={15} strokeWidth={1.7} aria-hidden="true" /> : <Wrench size={15} strokeWidth={1.7} aria-hidden="true" />} {m.job.name}</div>
                  <div className="row-sub">
                    {[m.job.crop, m.job.hectares ? `${m.job.hectares.toLocaleString('it-IT')} ha` : null, m.job.client].filter(Boolean).join(' · ')}
                    {m.job.crop || m.job.hectares || m.job.client ? ' · ' : ''}
                    ricavi {formatCents(m.revenue_cents)} · spese {formatCents(m.costs_cents)} · lavoro {formatCents(m.labor_cents)} ({m.hours.toLocaleString('it-IT')} h)
                  </div>
                  {(m.per_hectare_cents != null || m.per_hour_cents != null) && (
                    <div className="row-sub">
                      {m.per_hectare_cents != null ? `${formatCents(m.per_hectare_cents)} per ettaro` : ''}
                      {m.per_hectare_cents != null && m.per_hour_cents != null ? ' · ' : ''}
                      {m.per_hour_cents != null ? `${formatCents(m.per_hour_cents)} per ora lavorata` : ''}
                    </div>
                  )}
                </div>
                <span className="sub-month"><Money cents={m.margin_cents} signed /><small>margine</small></span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="help-inline"><Help>Margine = ricavi − spese collegate − costo del lavoro dal diario. Collega vendite e spese aprendo il movimento e scegliendo &ldquo;Lavoro&rdquo;. &ldquo;Per ora&rdquo; = (ricavi − spese) diviso le ore segnate.</Help></div>
      {editing && <JobEditor job={editing === 'new' ? null : editing} agri={agri} onClose={() => setEditing(null)} />}
    </>
  );
}

function JobEditor({ job, agri, onClose }: { job: work.Job | null; agri: boolean; onClose: () => void }) {
  const { db } = useApp();
  const [kind, setKind] = useState<work.Job['kind']>(job?.kind ?? (agri ? 'appezzamento' : 'commessa'));
  const [name, setName] = useState(job?.name ?? '');
  const [client, setClient] = useState(job?.client ?? '');
  const [crop, setCrop] = useState(job?.crop ?? '');
  const [ha, setHa] = useState(job?.hectares != null ? String(job.hectares).replace('.', ',') : '');
  const [budget, setBudget] = useState(job?.budget_cents != null ? centsToInput(job.budget_cents) : '');
  const [closed, setClosed] = useState(!!job?.closed);
  const [error, setError] = useState<string | null>(null);
  function save() {
    if (!name.trim()) return setError('Dai un nome.');
    const hectares = ha.trim() ? Number(ha.replace(',', '.')) : null;
    if (hectares != null && !(hectares > 0)) return setError('Ettari non validi.');
    work.saveJob(db, { kind, name, client: kind === 'commessa' ? client : null, crop: kind === 'appezzamento' ? crop : null, hectares: kind === 'appezzamento' ? hectares : null, year: null, budget_cents: budget.trim() ? inputToCents(budget) : null, closed: closed ? 1 : 0, notes: null }, job?.id);
    onClose();
  }
  return (
    <Sheet title={job ? job.name : kind === 'appezzamento' ? 'Nuovo appezzamento' : 'Nuova commessa'} onClose={onClose}>
      {agri && (
        <Field label="Tipo" group>
          <Segmented label="Tipo" value={kind} onChange={setKind} options={[{ value: 'appezzamento', label: 'Appezzamento' }, { value: 'commessa', label: 'Commessa' }]} />
        </Field>
      )}
      <Field label="Nome"><input value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === 'appezzamento' ? 'es. Vigna del colle' : 'es. Potatura uliveto Bianchi'} /></Field>
      {kind === 'appezzamento' ? (
        <div className="grid2">
          <Field label="Coltura"><input value={crop} onChange={(e) => setCrop(e.target.value)} placeholder="es. Uva da vino" /></Field>
          <Field label="Ettari"><input inputMode="decimal" value={ha} onChange={(e) => setHa(e.target.value)} placeholder="es. 2,5" /></Field>
        </div>
      ) : (
        <div className="grid2">
          <Field label="Cliente"><input value={client} onChange={(e) => setClient(e.target.value)} /></Field>
          <Field label="Preventivo (€)"><input inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="facoltativo" /></Field>
        </div>
      )}
      {job && <label className="check"><input type="checkbox" checked={closed} onChange={(e) => setClosed(e.target.checked)} /> {kind === 'appezzamento' ? 'Non più coltivato' : 'Commessa chiusa'}</label>}
      {error && <p className="error">{error}</p>}
      <div className="actions">
        {job && <button className="btn danger" onClick={() => { if (window.confirm('Eliminare? Le ore e i movimenti restano, senza collegamento.')) { work.deleteJob(db, job.id); onClose(); } }}>Elimina</button>}
        <button className="btn primary" onClick={save}>Salva</button>
      </div>
    </Sheet>
  );
}

// ---------- Persone ----------

function People({ agri }: { agri: boolean }) {
  const workers = useQuery((d) => work.listWorkers(d, true).map((w) => ({ ...w, days: work.daysWorked(d, w.id, Number(todayIso().slice(0, 4))) })));
  const [editing, setEditing] = useState<work.Worker | 'new' | null>(null);
  return (
    <>
      <div className="actions left"><button className="btn primary" onClick={() => setEditing('new')}>+ Persona</button></div>
      {!workers.length ? (
        <Empty>Aggiungi chi lavora nell&rsquo;impresa, compreso te stesso: serve per sapere quanto costa davvero ogni lavoro.</Empty>
      ) : (
        <ul className="list card">
          {workers.map((w) => (
            <li key={w.id}>
              <button className={`row ${w.active ? '' : 'archived'}`} onClick={() => setEditing(w)}>
                <div>
                  <div className="row-title">{w.name}</div>
                  <div className="row-sub">{work.roleLabel(w.role)} · {w.days} {w.days === 1 ? 'giornata' : 'giornate'} quest&rsquo;anno{w.role === 'loagri' ? ` su ${work.LOAGRI_MAX_DAYS}` : ''}</div>
                </div>
                <span className="sub-month">{formatCents(w.hourly_cost_cents)}<small>/ora</small></span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {editing && <WorkerEditor worker={editing === 'new' ? null : editing} agri={agri} onClose={() => setEditing(null)} />}
    </>
  );
}

function WorkerEditor({ worker, agri, onClose }: { worker: work.Worker | null; agri: boolean; onClose: () => void }) {
  const { db } = useApp();
  const [name, setName] = useState(worker?.name ?? '');
  const [role, setRole] = useState<work.WorkerRole>(worker?.role ?? (agri ? 'otd' : 'dipendente'));
  const [cost, setCost] = useState(worker ? centsToInput(worker.hourly_cost_cents) : '');
  const [hpd, setHpd] = useState(worker ? String(worker.hours_per_day).replace('.', ',') : '6,5');
  const [gross, setGross] = useState('');
  const [zone, setZone] = useState<'normale' | 'svantaggiata' | 'molto_svantaggiata'>('normale');
  const [active, setActive] = useState(worker ? !!worker.active : true);
  const [error, setError] = useState<string | null>(null);
  const isAgriWorker = role === 'otd' || role === 'oti' || role === 'loagri';
  const grossC = inputToCents(gross);
  const est = grossC ? work.agriHourlyCost(grossC, role, zone) : null;
  function save() {
    if (!name.trim()) return setError('Scrivi il nome.');
    const c = cost.trim() ? inputToCents(cost) : 0;
    const h = Number(hpd.replace(',', '.'));
    if (c == null || c < 0) return setError('Costo orario non valido.');
    if (!(h > 0 && h <= 24)) return setError('Ore per giornata non valide.');
    work.saveWorker(db, { name, role, hourly_cost_cents: c, hours_per_day: h, active: active ? 1 : 0, notes: null }, worker?.id);
    onClose();
  }
  return (
    <Sheet title={worker ? worker.name : 'Nuova persona'} onClose={onClose}>
      <Field label="Nome e cognome"><input value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="Inquadramento">
        <Picker value={role} onChange={setRole} title="Inquadramento" options={work.ROLES.filter((r) => agri || !r.agri).map((r) => ({ value: r.value, label: r.label }))} />
      </Field>
      {role === 'loagri' && <div className="help-inline"><span className="muted small">Al massimo {work.LOAGRI_MAX_DAYS} giornate l&rsquo;anno</span><Help text="Solo pensionati, disoccupati o percettori di NASpI/ADI, studenti under 25, detenuti: tranne i pensionati, senza rapporti agricoli ordinari negli ultimi 3 anni." /></div>}
      {isAgriWorker && (
        <div className="card soft">
          <h3>Calcola il costo orario</h3>
          <div className="grid2">
            <Field label="Paga oraria lorda (€)" hint="Dalla tabella provinciale del CCNL."><input inputMode="decimal" value={gross} onChange={(e) => setGross(e.target.value)} placeholder="es. 9,00" /></Field>
            {role !== 'loagri' && (
              <Field label="Zona">
                <Picker value={zone} onChange={setZone} title="Zona" options={[{ value: 'normale', label: 'Normale' }, { value: 'svantaggiata', label: 'Svantaggiata (contributi al 32%)' }, { value: 'molto_svantaggiata', label: 'Particolarmente svantaggiata (25%)' }]} />
              </Field>
            )}
          </div>
          {est != null && (
            <p className="small">
              Costo per l&rsquo;impresa circa <strong>{formatCents(est)}/ora</strong>: paga + 30,44% (ferie, festività, 13a e 14a) + contributi INPS 30,50%{role === 'loagri' ? ' al 32%' : zone !== 'normale' ? ' ridotti' : ''} + INAIL 8,5%. Stima con le aliquote 2026.{' '}
              <button className="link" onClick={() => setCost(centsToInput(est))}>Usa questo</button>
            </p>
          )}
        </div>
      )}
      <div className="grid2">
        <Field label="Costo orario (€)" hint={role === 'titolare' || role === 'familiare' ? 'Quanto vale un’ora del tuo lavoro: serve per i margini. Anche 0.' : 'Tutto compreso, per l’impresa.'}>
          <input inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="0,00" />
        </Field>
        <Field label="Ore in una giornata"><input inputMode="decimal" value={hpd} onChange={(e) => setHpd(e.target.value)} /></Field>
      </div>
      {worker && <label className="check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Lavora ancora con noi</label>}
      {error && <p className="error">{error}</p>}
      <div className="actions">
        {worker && <button className="btn danger" onClick={() => { if (window.confirm(`Eliminare ${worker.name} e tutte le sue ore segnate?`)) { work.deleteWorker(db, worker.id); onClose(); } }}>Elimina</button>}
        <button className="btn primary" onClick={save}>Salva</button>
      </div>
    </Sheet>
  );
}

// ---------- Riepilogo del mese ----------

function Month() {
  const { toast } = useApp();
  const [month, setMonth] = useState(todayIso().slice(0, 7));
  const rows = useQuery((d) => work.monthSummary(d, month), [month]);
  const tot = rows.reduce((s, r) => ({ days: s.days + r.days, hours: s.hours + r.hours, cost: s.cost + r.cost_cents }), { days: 0, hours: 0, cost: 0 });
  function exportCsv() {
    downloadBytes(new TextEncoder().encode('﻿' + work.monthSummaryCsv(rows, month)), `quadra-presenze-${month}.csv`, 'text/csv;charset=utf-8');
    toast('Riepilogo scaricato: lo puoi mandare al consulente del lavoro.');
  }
  return (
    <>
      <div className="cal-head card">
        <button className="btn small" onClick={() => setMonth(addMonths(`${month}-01`, -1).slice(0, 7))} aria-label="Mese prima">‹</button>
        <h2>{formatMonth(month)}</h2>
        <button className="btn small" onClick={() => setMonth(addMonths(`${month}-01`, 1).slice(0, 7))} aria-label="Mese dopo">›</button>
      </div>
      {!rows.length ? <Empty>Nessuna ora segnata in questo mese.</Empty> : (
        <>
          <div className="card summary">
            <div className="summary-grid">
              <div className="sum-item"><span className="kpi-label">Giornate</span><span className="sum-value">{tot.days}</span></div>
              <div className="sum-item"><span className="kpi-label">Ore</span><span className="sum-value">{tot.hours.toLocaleString('it-IT')}</span></div>
              <div className="sum-item"><span className="kpi-label">Costo stimato</span><span className="sum-value">{formatCents(tot.cost)}</span></div>
            </div>
          </div>
          <ul className="list card">
            {rows.map((r) => (
              <li key={r.worker_id} className="row">
                <div>
                  <div className="row-title">{r.name}</div>
                  <div className="row-sub">{work.roleLabel(r.role)} · {r.days} {r.days === 1 ? 'giornata' : 'giornate'}, {r.hours.toLocaleString('it-IT')} h{r.role === 'loagri' ? ` · ${r.year_days}/${work.LOAGRI_MAX_DAYS} nell'anno` : ''}</div>
                  <div className="row-sub">giorni: {r.dates.map((d) => Number(d.slice(8, 10))).join(', ')}</div>
                </div>
                <span className="money">{formatCents(r.cost_cents)}</span>
              </li>
            ))}
          </ul>
          <button className="btn wide" onClick={exportCsv}><Download size={15} strokeWidth={1.7} aria-hidden="true" /> Scarica il riepilogo per il consulente (CSV)</button>
        </>
      )}
      <div className="help-inline"><Help>Il costo è una stima per i margini. Buste paga, LUL e denunce INPS restano al consulente del lavoro: questo riepilogo gli dà giorni e ore.</Help></div>
    </>
  );
}
