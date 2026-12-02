import { useMemo, useState } from 'react';
import { Empty, Field, Help, Money, inputToCents, useQuery } from './common';
import { LineChart } from './charts';
import { positions, priceHistory, type AssetClass } from '../domain/holdings';
import { ASSUMPTIONS, SHOCKS, blendAssumption, simulate, type Shock } from '../domain/scenarios';
import { addMonths, formatDate, todayIso } from '../domain/dates';
import { formatCents } from '../domain/money';

const YEARS = [1, 3, 5, 10, 20, 30];
const pct = (x: number) => `${(x * 100).toLocaleString('it-IT', { maximumFractionDigits: 1 })}%`;

/** Il conto o un singolo titolo: com'è andato e cosa può succedere (PAC, orizzonte, crisi). */
export function FuturePanel({ accountId, value }: { accountId: number; value: number }) {
  const pos = useQuery((d) => positions(d, accountId), [accountId]);
  const [symbol, setSymbol] = useState<string | null>(null);
  const cur = symbol ? pos.find((p) => p.symbol === symbol) ?? null : null;
  const hist = useQuery((d) => (symbol ? priceHistory(d, symbol) : []), [symbol]);
  const base = cur ? ASSUMPTIONS[cur.asset_class as AssetClass] ?? ASSUMPTIONS.altro : blendAssumption(pos.map((p) => ({ asset_class: p.asset_class as AssetClass, value_cents: p.value_cents })));
  const [years, setYears] = useState(10);
  const [monthly, setMonthly] = useState('');
  const [ret, setRet] = useState<number | null>(null);
  const [shock, setShock] = useState<Shock>('nessuna');
  const r = ret ?? base.ret;
  const start = cur ? cur.value_cents : value;
  const m = inputToCents(monthly) ?? 0;
  const sim = useMemo(() => simulate({ start_cents: start, monthly_cents: m, years, ret: r, vol: base.vol, shock }), [start, m, years, r, base.vol, shock]);
  const today = todayIso();
  const step = years > 10 ? 3 : 1; // meno punti sugli orizzonti lunghi
  const idx = sim.p50.map((_, i) => i).filter((i) => i % step === 0 || i === sim.months);
  const shockInfo = SHOCKS.find((x) => x.value === shock)!;
  const pts = idx.map((i) => ({ x: addMonths(today, i), y: sim.p50[i] }));
  return (
    <>
      {pos.length > 0 && (
        <div className="chip-row">
          <button type="button" className={`chip-opt ${symbol ? '' : 'on'}`} onClick={() => { setSymbol(null); setRet(null); }}>Tutto il conto</button>
          {pos.map((p) => <button key={p.symbol} type="button" className={`chip-opt ${symbol === p.symbol ? 'on' : ''}`} onClick={() => { setSymbol(p.symbol); setRet(null); }}>{p.name || p.symbol}</button>)}
        </div>
      )}
      {cur && (
        <>
          <h3>{cur.name || cur.symbol} nel tempo</h3>
          {hist.length > 1 ? (
            <LineChart
              points={hist.map((h) => ({ x: h.date, y: Math.round(h.price * 100) }))}
              label={`Prezzo di ${cur.symbol}`}
              extras={{ threshold: { y: Math.round(cur.pma * 100), label: `prezzo medio ${formatCents(Math.round(cur.pma * 100))}` }, marks: [{ i: hist.length - 1, text: cur.unrealized_pct != null ? `${cur.unrealized_pct >= 0 ? '+' : ''}${pct(cur.unrealized_pct)}` : '', tone: (cur.unrealized_pct ?? 0) >= 0 ? 'pos' : 'neg' }] }}
              render={(p, first, last) => (<><span className="line-value">{formatCents((p ?? last).y)}</span><span className="muted small"> {p ? formatDate(p.x) : `dal ${formatDate(first.x)}`}</span></>)}
            />
          ) : <Empty>Servono almeno due prezzi: aggiornali dalla tabella Titoli ogni tanto e qui vedi l&rsquo;andamento.</Empty>}
        </>
      )}
      <h3>Cosa può succedere<Help text={`Simulazione con ${pct(r)} di rendimento medio annuo e ${pct(base.vol)} di volatilità (ipotesi di lungo periodo per ${cur ? 'questo tipo di titolo' : 'i titoli del conto'}, al lordo di tasse e costi). La fascia va dal caso sfavorevole (1 su 10 va peggio) a quello favorevole (1 su 10 va meglio). Non è una previsione: i rendimenti passati non garantiscono quelli futuri.`} /></h3>
      <div className="chip-row">{YEARS.map((y) => <button key={y} type="button" className={`chip-opt ${years === y ? 'on' : ''}`} onClick={() => setYears(y)}>{y} {y === 1 ? 'anno' : 'anni'}</button>)}</div>
      <div className="grid2">
        <Field label="PAC: aggiungo ogni mese (€)"><input inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value)} placeholder="0" /></Field>
        <Field label="Rendimento annuo" group>
          <div className="chip-row">
            {[base.ret - 0.02, base.ret, base.ret + 0.02].map((v, i) => (
              <button key={i} type="button" className={`chip-opt ${Math.abs(r - v) < 1e-6 ? 'on' : ''}`} onClick={() => setRet(v)}>{['Prudente', 'Medio', 'Ottimista'][i]} {pct(Math.max(0, v))}</button>
            ))}
          </div>
        </Field>
      </div>
      <div className="field"><span className="field-label">Periodi particolari{shockInfo.text && <Help text={`${shockInfo.text} Simulazione semplificata applicata all'inizio del periodo, non una ricostruzione esatta.`} />}</span>
        <div className="chip-row">{SHOCKS.map((x) => <button key={x.value} type="button" className={`chip-opt ${shock === x.value ? 'on' : ''}`} onClick={() => setShock(x.value)}>{x.label}</button>)}</div>
      </div>
      <LineChart
        points={pts}
        label="Scenari futuri"
        extras={{ band: { lo: idx.map((i) => sim.p10[i]), hi: idx.map((i) => sim.p90[i]) }, plan: idx.map((i) => sim.invested[i]), planLabel: 'versato' }}
        render={(p, _f, last) => {
          const i = p ? idx[Math.max(0, pts.findIndex((q) => q.x === p.x))] : sim.months;
          return (<><span className="line-value"><Money cents={(p ?? last).y} /></span><span className="muted small"> {p ? formatDate(p.x) : `tra ${years} ${years === 1 ? 'anno' : 'anni'}`} · da {formatCents(sim.p10[i])} a {formatCents(sim.p90[i])}</span></>);
        }}
      />
      <div className="kpis">
        <div className="kpi"><span className="kpi-label">Sfavorevole</span><span className="kpi-value">{formatCents(sim.p10[sim.months])}</span></div>
        <div className="kpi"><span className="kpi-label">Mediano</span><span className="kpi-value">{formatCents(sim.p50[sim.months])}</span></div>
        <div className="kpi"><span className="kpi-label">Favorevole</span><span className="kpi-value">{formatCents(sim.p90[sim.months])}</span></div>
        <div className="kpi"><span className="kpi-label">Versato</span><span className="kpi-value">{formatCents(sim.invested[sim.months])}</span><span className="kpi-sub">sotto il versato: {Math.round(sim.loss_prob * 100)} casi su 100</span></div>
      </div>
    </>
  );
}
