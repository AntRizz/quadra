// Calcolatori nel Piano: indipendenza finanziaria (FIRE) e piano di accumulo (PAC).
// I valori di partenza vengono dai tuoi dati (spese e risparmio degli ultimi 12 mesi, patrimonio investito).
import { useMemo, useState } from 'react';
import { Field, Segmented, centsToInput, inputToCents, useQuery, Help } from './common';
import { LineChart } from './charts';
import { fire, simulatePac } from '../domain/fire';
import { lastMonths, monthlyFlows } from '../domain/reports';
import { netWorth } from '../domain/planRepo';
import { addMonths, todayIso } from '../domain/dates';
import { formatCents } from '../domain/money';

type View = 'fire' | 'pac';

export function CalculatorsView() {
  const [view, setView] = useState<View>('fire');
  return (
    <>
      <Segmented<View> label="Calcolatore" value={view} onChange={setView} options={[{ value: 'fire', label: 'Indipendenza finanziaria' }, { value: 'pac', label: 'Piano di accumulo' }]} />
      <div className="spacer" />
      {view === 'fire' ? <FireCalc /> : <PacCalc />}
    </>
  );
}

const pctIn = (s: string) => {
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) ? n / 100 : null;
};

function FireCalc() {
  const base = useQuery((db) => {
    const months = lastMonths(13).slice(0, 12);
    const flows = monthlyFlows(db, months).filter((m) => m.income_cents || m.expense_cents);
    const n = Math.max(1, flows.length);
    const exp = flows.reduce((s, m) => s + m.expense_cents, 0);
    const inc = flows.reduce((s, m) => s + m.income_cents, 0);
    const nw = netWorth(db);
    return { yearly: Math.round((exp / n) * 12), saving: Math.max(0, Math.round((inc - exp) / n)), invested: nw.investments_cents, months: flows.length };
  });
  const [exp, setExp] = useState(centsToInput(base.yearly));
  const [inv, setInv] = useState(centsToInput(base.invested));
  const [save, setSave] = useState(centsToInput(base.saving));
  const [ret, setRet] = useState('4');
  const [swr, setSwr] = useState('3,5');
  const r = useMemo(() => {
    const e = inputToCents(exp), i = inputToCents(inv), s = inputToCents(save), rr = pctIn(ret), w = pctIn(swr);
    if (e == null || i == null || s == null || rr == null || w == null || w <= 0) return null;
    return fire({ annual_expenses_cents: e, invested_cents: i, monthly_saving_cents: s, real_return: rr, withdrawal_rate: w });
  }, [exp, inv, save, ret, swr]);
  const today = todayIso();
  return (
    <div className="card">
      <h2>Quando potresti vivere di rendita</h2>
      <p className="muted small">
        {base.months ? `Precompilato con la media degli ultimi ${base.months} mesi registrati.` : 'Inserisci i tuoi numeri.'} Rendimento reale = al netto dell&rsquo;inflazione e delle tasse: i risultati sono in euro di oggi.
      </p>
      <div className="grid2">
        <Field label="Spese annue da coprire (€)"><input inputMode="decimal" value={exp} onChange={(e) => setExp(e.target.value)} /></Field>
        <Field label="Patrimonio investito oggi (€)"><input inputMode="decimal" value={inv} onChange={(e) => setInv(e.target.value)} /></Field>
        <Field label="Risparmio investito al mese (€)"><input inputMode="decimal" value={save} onChange={(e) => setSave(e.target.value)} /></Field>
        <Field label="Rendimento reale annuo (%)"><input inputMode="decimal" value={ret} onChange={(e) => setRet(e.target.value)} /></Field>
        <Field label="Prelievo sostenibile (%)" hint="La &quot;regola del 4%&quot; viene da studi sui mercati USA; per l'Europa molti usano 3–3,5%."><input inputMode="decimal" value={swr} onChange={(e) => setSwr(e.target.value)} /></Field>
      </div>
      {!r ? <p className="error">Controlla i numeri inseriti.</p> : (
        <>
          <div className="kpis">
            <div className="kpi"><span className="kpi-label">Obiettivo</span><span className="kpi-value">{formatCents(r.target_cents)}</span></div>
            <div className="kpi"><span className="kpi-label">A che punto sei</span><span className="kpi-value">{Math.round(r.progress * 100)}%</span><div className="progress"><span style={{ width: `${r.progress * 100}%` }} /></div></div>
            <div className="kpi">
              <span className="kpi-label">Ci arrivi</span>
              <span className="kpi-value">{r.months == null ? 'oltre 100 anni' : r.months === 0 ? 'già ora' : `in ${Math.floor(r.months / 12)} anni${r.months % 12 ? ` e ${r.months % 12} mesi` : ''}`}</span>
              {r.months ? <span className="kpi-sub">verso {addMonths(today, r.months, 1).slice(0, 4)}</span> : null}
            </div>
            <div className="kpi"><span className="kpi-label">Coast FIRE ({r.coast_years} anni)</span><span className="kpi-value">{formatCents(r.coast_cents)}</span><span className="kpi-sub">basterebbe oggi, senza più versare</span></div>
          </div>
          {r.path.length > 1 && (
            <LineChart
              points={r.path.map((p) => ({ x: addMonths(today, p.month, 1), y: p.value_cents }))}
              label="Crescita del patrimonio investito"
              render={(p, _f, last) => <><span className="line-value">{formatCents((p ?? last).y)}</span><span className="muted small"> {p ? `nel ${p.x.slice(0, 4)}` : 'all’arrivo'}</span></>}
            />
          )}
        </>
      )}
    </div>
  );
}

function PacCalc() {
  const [initial, setInitial] = useState('0');
  const [amount, setAmount] = useState('200');
  const [every, setEvery] = useState<1 | 3 | 6 | 12>(1);
  const [years, setYears] = useState('20');
  const [ret, setRet] = useState('5');
  const r = useMemo(() => {
    const i = inputToCents(initial), a = inputToCents(amount), y = Number(years.replace(',', '.')), rr = pctIn(ret);
    if (i == null || a == null || !(y > 0 && y <= 60) || rr == null) return null;
    return simulatePac({ initial_cents: i, amount_cents: a, every_months: every, years: y, annual_return: rr });
  }, [initial, amount, every, years, ret]);
  const today = todayIso();
  return (
    <div className="card">
      <h2>Piano di accumulo</h2>
      <div className="grid2">
        <Field label="Versamento iniziale (€)"><input inputMode="decimal" value={initial} onChange={(e) => setInitial(e.target.value)} /></Field>
        <Field label="Versamento periodico (€)"><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Ogni" group>
          <Segmented<1 | 3 | 6 | 12> label="Frequenza" value={every} onChange={setEvery} options={[{ value: 1, label: 'mese' }, { value: 3, label: '3 mesi' }, { value: 6, label: '6 mesi' }, { value: 12, label: 'anno' }]} />
        </Field>
        <Field label="Per quanti anni"><input inputMode="numeric" value={years} onChange={(e) => setYears(e.target.value)} /></Field>
        <Field label="Rendimento annuo atteso (%)" hint="Netto di costi e tasse, se vuoi un numero realistico."><input inputMode="decimal" value={ret} onChange={(e) => setRet(e.target.value)} /></Field>
      </div>
      {!r ? <p className="error">Controlla i numeri inseriti (anni tra 1 e 60).</p> : (
        <>
          <div className="kpis">
            <div className="kpi"><span className="kpi-label">Versato</span><span className="kpi-value">{formatCents(r.paid_cents)}</span></div>
            <div className="kpi"><span className="kpi-label">Valore stimato</span><span className="kpi-value">{formatCents(r.value_cents)}</span></div>
            <div className="kpi"><span className="kpi-label">Rendimento</span><span className={`kpi-value ${r.gain_cents >= 0 ? 'pos' : 'neg'}`}>{formatCents(r.gain_cents)}</span></div>
            <div className="kpi"><span className="kpi-label">Moltiplicatore</span><span className="kpi-value">× {r.paid_cents ? (r.value_cents / r.paid_cents).toLocaleString('it-IT', { maximumFractionDigits: 2 }) : '—'}</span></div>
          </div>
          <LineChart
            points={r.path.map((p) => ({ x: addMonths(today, p.year * 12, 1), y: p.value_cents }))}
            label="Valore del piano negli anni"
            render={(p, _f, last) => {
              const cur = p ?? last;
              const row = r.path.find((x) => addMonths(today, x.year * 12, 1) === cur.x);
              return <><span className="line-value">{formatCents(cur.y)}</span><span className="muted small"> {row ? `dopo ${row.year} anni · versati ${formatCents(row.paid_cents)}` : ''}</span></>;
            }}
          />
        </>
      )}
      <div className="help-inline"><Help>Stima a rendimento costante: i mercati veri salgono e scendono. Non è una consulenza finanziaria.</Help></div>
    </div>
  );
}
