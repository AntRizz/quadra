import { useMemo, useState } from 'react';
import { Help, Money, inputToCents, useApp, useQuery } from './common';
import { AccountKindIcon, CatIcon } from './icons';
import { BUDGET_SUGGESTIONS, GOAL_SUGGESTIONS, PRESETS, PRESET_VOUCHER, applySetup, type ChosenAccount, type Preset } from '../domain/onboarding';
import { listCategories } from '../domain/repo';
import type { IncomePlan } from '../domain/month';
import { expectedMonthlyIncome } from '../domain/month';
import { formatCents } from './privacy';
import type { GoOpts, Tab } from './App';

// Prima configurazione a domande (come Pennii), pensata per chi ha tanti conti:
// tocchi i conti che hai, scrivi i saldi tutti in una schermata, poi entrate, spese e obiettivi.
type Step = 'conti' | 'saldi' | 'entrate' | 'spese' | 'obiettivi' | 'riepilogo';
const STEPS: Step[] = ['conti', 'saldi', 'entrate', 'spese', 'obiettivi', 'riepilogo'];

// buoni pasto: al posto del saldo si scrivono valore del buono e quanti ne hai (unit e count)
interface Pick { key: string; name: string; kind: Preset['kind']; color: string | null; balance: string; unit?: string; count?: string }

const isPasto = (p: Pick) => PRESET_VOUCHER[p.key] === 'pasto';
const countOf = (p: Pick) => (/^\d+$/.test((p.count ?? '').trim()) ? Number(p.count) : (p.count ?? '').trim() ? NaN : 0);
const pickCents = (p: Pick) => (isPasto(p) ? (inputToCents(p.unit ?? '') ?? 0) * (countOf(p) || 0) : inputToCents(p.balance) ?? 0);

export function Onboarding({ go }: { go: (t: Tab, opts?: GoOpts) => void }) {
  const { db, toast } = useApp();
  const [step, setStep] = useState<Step>('conti');
  const [picked, setPicked] = useState<Pick[]>([]);
  const [custom, setCustom] = useState('');
  const [freq, setFreq] = useState<IncomePlan['freq']>('mensile');
  const [income, setIncome] = useState('');
  const [payday, setPayday] = useState(27);
  const [budgets, setBudgets] = useState<Record<string, string>>({});
  const [goals, setGoals] = useState<Record<string, { target: string; monthly: string }>>({});
  const cats = useQuery((d) => listCategories(d).filter((c) => c.kind === 'uscita' && c.parent_id != null));
  const idx = STEPS.indexOf(step);
  const next = () => { setStep(STEPS[Math.min(STEPS.length - 1, idx + 1)]); window.scrollTo(0, 0); };
  const back = () => { setStep(STEPS[Math.max(0, idx - 1)]); window.scrollTo(0, 0); };

  const togglePreset = (p: Preset) =>
    setPicked((cur) => (cur.some((x) => x.key === p.key) ? cur.filter((x) => x.key !== p.key) : [...cur, { key: p.key, name: p.name, kind: p.kind, color: p.color, balance: '' }]));
  const addCustom = () => {
    const n = custom.trim();
    if (!n) return;
    setPicked((cur) => [...cur, { key: `c-${Date.now()}`, name: n, kind: 'conto', color: null, balance: '' }]);
    setCustom('');
  };

  const incomePlan: IncomePlan | null = useMemo(() => {
    const c = inputToCents(income);
    return c && c > 0 ? { amount_cents: c, day: freq === 'mensile' ? payday : null, freq } : null;
  }, [income, payday, freq]);
  const monthIncome = incomePlan ? expectedMonthlyIncome(incomePlan) : 0;
  const budgetTotal = Object.values(budgets).reduce((s, v) => s + (inputToCents(v) ?? 0), 0);
  // importo scritto male (es. "12.5.2"): non diventa zero in silenzio, si chiede di correggerlo
  const bad = (v: string) => v.trim() !== '' && inputToCents(v) == null;
  const badPick = (p: Pick) => (isPasto(p) ? bad(p.unit ?? '') || Number.isNaN(countOf(p)) || (countOf(p) > 0 && !((inputToCents(p.unit ?? '') ?? 0) > 0)) : bad(p.balance));
  const badMsg = <p className="error">Controlla gli importi in rosso (es. 1.250,50).</p>;
  const goalsTotal = Object.values(goals).reduce((s, v) => s + (inputToCents(v.monthly) ?? 0), 0);

  function finish() {
    const accounts: ChosenAccount[] = picked.map((p) => {
      const mode = PRESET_VOUCHER[p.key];
      const voucher = mode === 'pasto' ? { mode, unit_cents: inputToCents(p.unit ?? '') ?? null, count: countOf(p) || 0 } : mode ? { mode } : null;
      return { name: p.name, kind: p.kind, color: p.color, balance_cents: pickCents(p), voucher };
    });
    const b: Record<number, number> = {};
    for (const [name, v] of Object.entries(budgets)) {
      const c = cats.find((x) => x.name === name);
      const cents = inputToCents(v);
      if (c && cents) b[c.id] = cents;
    }
    const g = Object.entries(goals).map(([name, v]) => ({ name, target_cents: inputToCents(v.target) ?? 0, monthly_cents: inputToCents(v.monthly) ?? 0, day: payday }));
    const r = applySetup(db, { accounts, income: incomePlan, budgets: b, goals: g });
    toast(`Fatto: ${r.accounts} ${r.accounts === 1 ? 'conto' : 'conti'}${r.budgets ? `, ${r.budgets} tetti di spesa` : ''}${r.goals ? `, ${r.goals} obiettivi` : ''}.`);
  }

  const groups = [...new Set(PRESETS.map((p) => p.group))];
  return (
    <section className="page onboarding">
      <div className="ob-progress" aria-hidden="true"><span style={{ width: `${((idx + 1) / STEPS.length) * 100}%` }} /></div>
      {idx > 0 && <button className="link ob-back" onClick={back}>‹ Indietro</button>}

      {step === 'conti' && (
        <>
          <h1>Quali conti hai?</h1>
          <p className="muted">Tocca tutti quelli che usi, anche carte, app, buoni e fondo pensione.</p>
          {groups.map((g) => (
            <div key={g} className="ob-group">
              <h3 className="menu-group">{g}</h3>
              <div className="chip-row">
                {PRESETS.filter((p) => p.group === g).map((p) => {
                  const on = picked.some((x) => x.key === p.key);
                  return (
                    <button key={p.key} type="button" className={`chip-opt ob-acc ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => togglePreset(p)} style={{ ['--acc' as string]: p.color }}>
                      <i className="ob-dot" /><AccountKindIcon kind={p.kind} size={15} />{p.name}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          <div className="ob-custom">
            <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Un altro conto (es. Banca di paese)" onKeyDown={(e) => e.key === 'Enter' && addCustom()} />
            <button className="btn" onClick={addCustom} disabled={!custom.trim()}>Aggiungi</button>
          </div>
          {picked.filter((p) => p.key.startsWith('c-')).map((p) => <span key={p.key} className="chip-opt on ob-extra">{p.name}</span>)}
          <div className="ob-actions">
            <button className="btn primary wide" disabled={!picked.length} onClick={next}>Continua{picked.length ? ` con ${picked.length} ${picked.length === 1 ? 'conto' : 'conti'}` : ''}</button>
            <button className="link" onClick={() => go('importa')}>Preferisco partire da un estratto conto</button>
          </div>
        </>
      )}

      {step === 'saldi' && (
        <>
          <h1>Quanto c&rsquo;è oggi?</h1>
          <p className="muted">Guarda le app e scrivi i saldi. Se non lo sai, lascia vuoto.<Help text="Per i conti titoli e il fondo pensione scrivi il valore di oggi. Le carte di credito con un debito vanno col meno davanti (es. −120). Per i buoni pasto scrivi quanti ne hai e quanto vale un buono. I movimenti da domani in poi li importi dagli estratti conto." /></p>
          <ul className="ob-balances card">
            {picked.map((p, i) => (
              <li key={p.key} style={{ ['--acc' as string]: p.color ?? 'var(--line)' }}>
                <span className="ob-bal-name"><i className="ob-dot" /><AccountKindIcon kind={p.kind} size={15} />{p.name}</span>
                {isPasto(p) ? (
                  <span className="ob-vouchers" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <input inputMode="numeric" placeholder="quanti" style={{ width: '5.5em' }} aria-invalid={Number.isNaN(countOf(p))} className={Number.isNaN(countOf(p)) ? 'bad' : undefined} value={p.count ?? ''} onChange={(e) => setPicked((cur) => cur.map((x, k) => (k === i ? { ...x, count: e.target.value } : x)))} aria-label={`Quanti buoni ${p.name}`} />
                    <span className="muted small">da</span>
                    <input inputMode="decimal" placeholder="8,00 €" style={{ width: '6em' }} aria-invalid={bad(p.unit ?? '')} className={bad(p.unit ?? '') ? 'bad' : undefined} value={p.unit ?? ''} onChange={(e) => setPicked((cur) => cur.map((x, k) => (k === i ? { ...x, unit: e.target.value } : x)))} aria-label={`Valore di un buono ${p.name}`} />
                  </span>
                ) : (
                  <input inputMode="decimal" placeholder="0,00" aria-invalid={bad(p.balance)} className={bad(p.balance) ? 'bad' : undefined} value={p.balance} onChange={(e) => setPicked((cur) => cur.map((x, k) => (k === i ? { ...x, balance: e.target.value } : x)))} aria-label={`Saldo ${p.name}`} />
                )}
              </li>
            ))}
          </ul>
          <p className="ob-total">Totale <Money cents={picked.reduce((s, p) => s + pickCents(p), 0)} /></p>
          {picked.some(badPick) && badMsg}
          <div className="ob-actions"><button className="btn primary wide" disabled={picked.some(badPick)} onClick={next}>Continua</button></div>
        </>
      )}

      {step === 'entrate' && (
        <>
          <h1>Come arrivano i soldi?</h1>
          <div className="ob-choices">
            {([['mensile', 'Stesso giorno ogni mese', 'Uno stipendio fisso'], ['quindicinale', 'Ogni due settimane', ''], ['settimanale', 'Ogni settimana', 'Paga settimanale o turni'], ['irregolare', 'Irregolarmente', 'Partita IVA, mance, lavori']] as const).map(([v, t, sub]) => (
              <button key={v} type="button" className={`ob-choice ${freq === v ? 'on' : ''}`} onClick={() => setFreq(v)}>
                <span>{t}</span>{sub && <span className="muted small">{sub}</span>}
              </button>
            ))}
          </div>
          <label className="field"><span className="field-label">{freq === 'irregolare' ? 'Quanto arriva in media al mese (€)' : 'Quanto arriva ogni volta (€)'}</span><input inputMode="decimal" aria-invalid={bad(income)} className={bad(income) ? 'bad' : undefined} value={income} onChange={(e) => setIncome(e.target.value)} placeholder="es. 1.800" /></label>
          {freq === 'mensile' && (
            <div className="field"><span className="field-label">Il giorno</span>
              <div className="chip-row">{[1, 5, 10, 15, 20, 23, 25, 27, 28].map((d) => <button key={d} type="button" className={`chip-opt ${payday === d ? 'on' : ''}`} onClick={() => setPayday(d)}>{d}</button>)}</div>
            </div>
          )}
          {bad(income) && badMsg}
          <div className="ob-actions"><button className="btn primary wide" disabled={bad(income)} onClick={next}>{income ? 'Continua' : 'Salta'}</button></div>
        </>
      )}

      {step === 'spese' && (
        <>
          <h1>Dove vanno di solito?</h1>
          <p className="muted">Tocca le spese che vuoi tenere d&rsquo;occhio e scrivi un tetto al mese.</p>
          <div className="chip-row">
            {BUDGET_SUGGESTIONS.filter((n) => cats.some((c) => c.name === n)).map((n) => {
              const on = n in budgets;
              return (
                <button key={n} type="button" className={`chip-opt ${on ? 'on' : ''}`} onClick={() => setBudgets((b) => { const x = { ...b }; if (on) delete x[n]; else x[n] = ''; return x; })}>
                  <CatIcon name={n} size={15} />{n}
                </button>
              );
            })}
          </div>
          {Object.keys(budgets).length > 0 && (
            <ul className="ob-balances card">
              {Object.keys(budgets).map((n) => (
                <li key={n}>
                  <span className="ob-bal-name"><CatIcon name={n} size={15} />{n}</span>
                  <input inputMode="decimal" placeholder="€ al mese" aria-invalid={bad(budgets[n])} className={bad(budgets[n]) ? 'bad' : undefined} value={budgets[n]} onChange={(e) => setBudgets((b) => ({ ...b, [n]: e.target.value }))} aria-label={`Tetto ${n}`} />
                </li>
              ))}
            </ul>
          )}
          {monthIncome > 0 && budgetTotal > 0 && <p className="ob-total">{formatCents(budgetTotal)} di {formatCents(monthIncome)} al mese</p>}
          {Object.values(budgets).some(bad) && badMsg}
          <div className="ob-actions"><button className="btn primary wide" disabled={Object.values(budgets).some(bad)} onClick={next}>{Object.keys(budgets).length ? 'Continua' : 'Salta'}</button></div>
        </>
      )}

      {step === 'obiettivi' && (
        <>
          <h1>Stai risparmiando per qualcosa?</h1>
          <div className="chip-row">
            {GOAL_SUGGESTIONS.map((n) => {
              const on = n in goals;
              return (
                <button key={n} type="button" className={`chip-opt ${on ? 'on' : ''}`} onClick={() => setGoals((g) => { const x = { ...g }; if (on) delete x[n]; else x[n] = { target: '', monthly: '' }; return x; })}>
                  <CatIcon name={n} size={15} />{n}
                </button>
              );
            })}
          </div>
          {Object.keys(goals).map((n) => (
            <div key={n} className="card ob-goal">
              <div className="ob-bal-name"><CatIcon name={n} size={15} />{n}</div>
              <div className="grid2">
                <label className="field"><span className="field-label">Quanto ti serve (€)</span><input inputMode="decimal" className={bad(goals[n].target) ? 'bad' : undefined} value={goals[n].target} onChange={(e) => setGoals((g) => ({ ...g, [n]: { ...g[n], target: e.target.value } }))} /></label>
                <label className="field"><span className="field-label">Ogni mese (€)</span><input inputMode="decimal" className={bad(goals[n].monthly) ? 'bad' : undefined} value={goals[n].monthly} onChange={(e) => setGoals((g) => ({ ...g, [n]: { ...g[n], monthly: e.target.value } }))} /></label>
              </div>
            </div>
          ))}
          {Object.values(goals).some((v) => bad(v.target) || bad(v.monthly)) && badMsg}
          <div className="ob-actions"><button className="btn primary wide" disabled={Object.values(goals).some((v) => bad(v.target) || bad(v.monthly))} onClick={next}>{Object.keys(goals).length ? 'Continua' : 'Salta'}</button></div>
        </>
      )}

      {step === 'riepilogo' && (
        <>
          <h1>Ecco il tuo mese</h1>
          <div className="card">
            <div className="bigline"><span>Conti</span><b>{picked.length}</b></div>
            <div className="bigline"><span>Saldo totale oggi</span><b><Money cents={picked.reduce((s, p) => s + pickCents(p), 0)} /></b></div>
            {monthIncome > 0 && <div className="bigline"><span>Entrate al mese</span><b>{formatCents(monthIncome)}</b></div>}
            {budgetTotal > 0 && <div className="bigline"><span>Spese tenute d&rsquo;occhio</span><b>−{formatCents(budgetTotal)}</b></div>}
            {goalsTotal > 0 && <div className="bigline"><span>Obiettivi</span><b>−{formatCents(goalsTotal)}</b></div>}
            {monthIncome > 0 && <div className="bigline total"><span>Liberi ogni mese</span><b><Money cents={monthIncome - budgetTotal - goalsTotal} /></b></div>}
          </div>
          <div className="ob-actions">
            <button className="btn primary wide" onClick={finish}>Inizia</button>
          </div>
        </>
      )}
    </section>
  );
}
