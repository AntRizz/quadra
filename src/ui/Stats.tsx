import { useMemo, useState } from 'react';
import { AccountSelect, Empty, Field, Segmented, useQuery, Help } from './common';
import * as st from '../domain/stats';
import { formatDate, todayIso } from '../domain/dates';
import { GROUP } from '../domain/money';
import { formatCents, maskNum } from './privacy';
import { PaceCard } from './Pace';
import { useScope } from './Business';
import { useSelectedAccounts } from './Selection';
import { hasBusinessAccounts } from '../domain/business';
import { ReportOverlay } from './Report';
import { Bars, Donut, LineChart, ShareList, bucketLabel, compactEuro, shortDate, topWithOther, type DonutItem } from './charts';

const PKEY = 'quadra-stats-period';
const SKEY = 'quadra-stats-section';
type Section = 'andamento' | 'torte' | 'classifiche';
function loadPreset(): st.Preset {
  try {
    const v = localStorage.getItem(PKEY) as st.Preset | null;
    return v && st.PRESETS.some((p) => p.value === v) ? v : '6M';
  } catch {
    return '6M';
  }
}

const pct = (x: number | null, digits = 0) => (x == null ? '—' : `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toLocaleString('it-IT', { maximumFractionDigits: digits })}%`);

export function StatsPage() {
  const [preset, setPreset] = useState<st.Preset>(loadPreset);
  const today = todayIso();
  const [custom, setCustom] = useState<st.Range>({ from: `${today.slice(0, 4)}-01-01`, to: today });
  const [scope] = useScope();
  const base = useQuery((db) => st.presetRange(db, preset, today, custom), [preset, custom.from, custom.to]);
  const hasBiz = useQuery((db) => hasBusinessAccounts(db));
  const sel = useSelectedAccounts();
  const range: st.Range = useMemo(() => ({ ...base, scope: hasBiz ? scope : 'tutto', accounts: sel }), [base.from, base.to, scope, hasBiz, sel?.join()]);
  const prev = st.previousRange(range);
  const tot = useQuery((db) => st.totals(db, range), [range.from, range.to, range.scope, range.accounts?.join()]);
  const totPrev = useQuery((db) => st.totals(db, prev), [prev.from, prev.to, prev.scope, prev.accounts?.join()]);

  const [report, setReport] = useState(false);
  const [section, setSection] = useState<Section>(() => {
    try { return (localStorage.getItem(SKEY) as Section) || 'andamento'; } catch { return 'andamento'; }
  });
  function chooseSection(v: Section) {
    setSection(v);
    try { localStorage.setItem(SKEY, v); } catch { /* comodità */ }
  }

  function choose(p: st.Preset) {
    setPreset(p);
    try { localStorage.setItem(PKEY, p); } catch { /* solo comodità */ }
  }

  return (
    <>
      <div className="period-bar" role="radiogroup" aria-label="Periodo">
        {st.PRESETS.map((p) => (
          <button key={p.value} role="radio" aria-checked={preset === p.value} className={preset === p.value ? 'on' : ''} onClick={() => choose(p.value)} aria-label={p.value === 'CUSTOM' ? 'Periodo personalizzato' : undefined}>
            {p.label}
          </button>
        ))}
      </div>
      {preset === 'CUSTOM' && (
        <div className="grid2 custom-range">
          <Field label="Dal"><input type="date" value={custom.from} max={custom.to} onChange={(e) => e.target.value && setCustom({ ...custom, from: e.target.value })} /></Field>
          <Field label="Al"><input type="date" value={custom.to} min={custom.from} onChange={(e) => e.target.value && setCustom({ ...custom, to: e.target.value })} /></Field>
        </div>
      )}
      <div className="period-row">
        <p className="muted small period-note">
          {formatDate(range.from)} – {formatDate(range.to)} · confronto con i {tot.days} giorni prima
        </p>
        <button className="btn small" onClick={() => setReport(true)} aria-label="Report PDF del periodo">📄 PDF</button>
      </div>
      {report && <ReportOverlay range={range} onClose={() => setReport(false)} />}

      <div className="card summary">
        <div className="summary-grid">
          <Kpi label="Entrate" value={tot.income_cents} before={totPrev.income_cents} good="up" />
          <Kpi label="Uscite" value={tot.expense_cents} before={totPrev.expense_cents} good="down" />
          <Kpi label={range.scope === 'impresa' ? 'Margine' : 'Risparmio'} value={tot.net_cents} before={totPrev.net_cents} good="up" signed extra={tot.savings_rate == null ? undefined : `${Math.round(tot.savings_rate * 100)}% delle entrate`} />
        </div>
        <p className="summary-foot">
          Spesa media {formatCents(tot.avg_month_expense_cents)}/mese · {formatCents(tot.avg_day_expense_cents)}/giorno
          {tot.ext_in_cents || tot.ext_out_cents
            ? range.scope === 'impresa'
              ? ` · prelievi del titolare ${formatCents(tot.ext_out_cents)}${tot.ext_in_cents ? ` · apporti ${formatCents(tot.ext_in_cents)}` : ''}`
              : range.scope === 'casa'
                ? ` · dall'impresa e da altri tuoi conti +${formatCents(tot.ext_in_cents)}${tot.ext_out_cents ? ` / −${formatCents(tot.ext_out_cents)}` : ''}`
                : ` · ricariche dai tuoi conti +${formatCents(tot.ext_in_cents)}${tot.ext_out_cents ? ` / −${formatCents(tot.ext_out_cents)}` : ''}`
            : ''}
        </p>
      </div>

      <div className="section-tabs">
        <Segmented label="Sezione" value={section} onChange={chooseSection} options={[{ value: 'andamento', label: 'Andamento' }, { value: 'torte', label: 'Torte' }, { value: 'classifiche', label: 'Classifiche' }]} />
      </div>
      {section === 'andamento' && <Trend range={range} />}
      {section === 'torte' && <Breakdown range={range} total={tot} />}
      {section === 'classifiche' && <Rankings range={range} />}
    </>
  );
}

function Kpi({ label, value, before, good, extra, signed }: { label: string; value: number; before: number; good: 'up' | 'down'; extra?: string; signed?: boolean }) {
  const d = st.delta(value, before);
  const flat = d != null && Math.abs(d) < 0.005;
  const better = d == null || flat ? null : (d > 0) === (good === 'up');
  return (
    <div className="sum-item">
      <span className="kpi-label">{label}</span>
      <span className={`sum-value ${signed && value < 0 ? 'neg' : ''}`}>{maskNum(Math.round(value / 100).toLocaleString('it-IT', GROUP))} €</span>
      <span className={`kpi-delta ${better == null ? '' : better ? 'better' : 'worse'}`}>
        {d == null ? '—' : flat ? '= prima' : `${d >= 0 ? '▲' : '▼'} ${pct(d)}`}
      </span>
      {extra && <span className="kpi-sub">{extra}</span>}
    </div>
  );
}

// ---------- Andamento ----------

type TrendView = 'mese' | 'saldo' | 'flussi' | 'categoria';

function Trend({ range }: { range: st.Range }) {
  const [view, setView] = useState<TrendView>('mese');
  const [account, setAccount] = useState<number | null>(null);
  const [group, setGroup] = useState<number | null | 'none'>('none');
  const bucket = st.bucketFor(range);
  const balance = useQuery((db) => (view === 'saldo' ? st.balanceSeries(db, range, account) : []), [view, range.from, range.to, range.scope, range.accounts?.join(), account]);
  const flows = useQuery((db) => (view === 'flussi' ? st.flowSeries(db, range, bucket) : []), [view, range.from, range.to, range.scope, range.accounts?.join(), bucket]);
  const groups = useQuery((db) => (view === 'categoria' ? st.breakdown(db, range, 'uscite') : []), [view, range.from, range.to, range.scope, range.accounts?.join()]);
  const gSel = group === 'none' ? groups[0]?.id ?? null : group;
  const catSeries = useQuery((db) => (view === 'categoria' && groups.length ? st.categorySeries(db, range, gSel, 'uscite', bucket) : []), [view, range.from, range.to, range.scope, range.accounts?.join(), gSel, bucket, groups.length]);
  const points = useMemo(() => balance.map((p) => ({ x: p.date, y: p.cents })), [balance]);
  const hasExt = flows.some((f) => f.ext_in_cents || f.ext_out_cents);
  const avgCat = catSeries.length ? catSeries.reduce((s, c) => s + c.cents, 0) / catSeries.length : 0;

  return (
    <div className="card">
      <Segmented label="Grafico" value={view} onChange={setView} options={[{ value: 'mese', label: 'Mese' }, { value: 'saldo', label: 'Saldo' }, { value: 'flussi', label: 'Flussi' }, { value: 'categoria', label: 'Categorie' }]} />
      {view === 'mese' && (
        <>
          <PaceCard bare />
          <div className="help-inline"><Help>Spesa da inizio mese giorno per giorno, confrontata con il mese scorso e con la media dei 3 mesi prima. Non dipende dal periodo scelto sopra.</Help></div>
        </>
      )}
      {view === 'saldo' && (
        <>
          <div className="trend-filter"><AccountSelect value={account} onChange={setAccount} placeholder="Tutti i conti (esclusi investimenti)" /></div>
          <LineChart
            points={points}
            label="Saldo giorno per giorno"
            render={(p, first, last) => {
              const cur = p ?? last;
              const ch = cur.y - first.y;
              return (
                <>
                  <span className="line-value">{formatCents(cur.y)}</span>
                  <span className={`line-change ${ch >= 0 ? 'better' : 'worse'}`}>
                    {ch >= 0 ? '▲' : '▼'} {formatCents(Math.abs(ch))}{first.y > 0 ? ` (${pct(ch / first.y, 1)})` : ''}
                  </span>
                  <span className="line-date">{p ? formatDate(p.x) : `dal ${shortDate(first.x)} a oggi`}</span>
                </>
              );
            }}
          />
          <div className="help-inline"><Help>Trascina il dito sul grafico per leggere il saldo di ogni giorno.</Help></div>
        </>
      )}
      {view === 'flussi' && (
        flows.some((f) => f.income_cents || f.expense_cents || f.ext_in_cents || f.ext_out_cents) ? (
          <Bars
            label="Entrate e uscite nel periodo"
            groups={flows.map((f) => ({
              key: f.key,
              label: bucketLabel(f.key, bucket),
              values: [
                { cents: f.income_cents, cls: 'bar-in', name: 'entrate' },
                ...(hasExt ? [{ cents: f.ext_in_cents, cls: 'bar-in ext', name: 'ricariche', stackOn: f.income_cents }] : []),
                { cents: f.expense_cents, cls: 'bar-out', name: 'uscite' },
                ...(hasExt ? [{ cents: f.ext_out_cents, cls: 'bar-out ext', name: 'verso tuoi conti', stackOn: f.expense_cents }] : []),
              ],
            }))}
            legend={
              <>
                <span><i className="dot in" /> Entrate</span>
                <span><i className="dot out" /> Uscite</span>
                {hasExt && <span><i className="dot ext" /> Da/verso tuoi conti fuori dall&rsquo;app</span>}
                <span className="muted">per {bucket === 'day' ? 'giorno' : bucket === 'week' ? 'settimana' : 'mese'}</span>
              </>
            }
          />
        ) : <Empty>Nessun movimento nel periodo.</Empty>
      )}
      {view === 'categoria' && (
        groups.length ? (
          <>
            <div className="picker-chips trend-chips">
              {groups.slice(0, 12).map((g) => (
                <button key={g.id ?? 'none'} className={`pick-opt ${g.id === gSel ? 'on' : ''}`} aria-pressed={g.id === gSel} onClick={() => setGroup(g.id)}>
                  <span className="pick-main">{g.label}</span>
                </button>
              ))}
            </div>
            <Bars
              label="Spesa della categoria nel tempo"
              avg={avgCat}
              groups={catSeries.map((c) => ({ key: c.key, label: bucketLabel(c.key, bucket), values: [{ cents: c.cents, cls: 'bar-out', name: 'spesa' }] }))}
              legend={<span className="muted">Linea tratteggiata: media per {bucket === 'day' ? 'giorno' : bucket === 'week' ? 'settimana' : 'mese'} ({compactEuro(avgCat)})</span>}
            />
          </>
        ) : <Empty>Nessuna spesa nel periodo.</Empty>
      )}
    </div>
  );
}

// ---------- Ripartizione (torte) ----------

type Split = 'uscite' | 'entrate' | 'conti';

function Breakdown({ range, total }: { range: st.Range; total: st.Totals }) {
  const [split, setSplit] = useState<Split>('uscite');
  const [parent, setParent] = useState<{ id: number; label: string } | null>(null);
  const [active, setActive] = useState<string | number | null>(null);
  const rows = useQuery(
    (db) => (split === 'conti' ? st.accountShares(db, range.scope, range.accounts) : st.breakdown(db, range, split, parent?.id ?? null)),
    [split, range.from, range.to, range.scope, range.accounts?.join(), parent?.id],
  );
  const items = topWithOther(rows);
  const sum = items.reduce((s, i) => s + i.cents, 0);
  const drill = (it: DonutItem) => {
    if (split === 'conti' || parent) return setActive(active === it.key ? null : it.key);
    const r = rows.find((x) => (x.id ?? 'none') === it.key);
    if (r?.hasChildren && r.id != null) {
      setParent({ id: r.id, label: r.label });
      setActive(null);
    } else setActive(active === it.key ? null : it.key);
  };
  const title = split === 'conti' ? 'Dove sono i soldi oggi' : parent ? parent.label : split === 'uscite' ? 'Dove vanno i soldi' : 'Da dove arrivano';

  return (
    <div className="card">
      <Segmented label="Ripartizione" value={split} onChange={(v) => { setSplit(v); setParent(null); setActive(null); }} options={[{ value: 'uscite', label: 'Spese' }, { value: 'entrate', label: 'Entrate' }, { value: 'conti', label: 'Conti' }]} />
      <div className="donut-head">
        {parent && <button className="btn small" onClick={() => { setParent(null); setActive(null); }}>‹ Tutte</button>}
        <h3>{title}</h3>
      </div>
      {!items.length ? (
        <Empty>{split === 'conti' ? 'Nessun conto con saldo positivo.' : 'Nessun movimento nel periodo.'}</Empty>
      ) : (
        <div className="donut-wrap">
          <Donut items={items} center={compactEuro(sum)} sub={split === 'conti' ? 'totale' : `${maskNum(Math.round(sum / Math.max(1, total.days) * 30.44 / 100).toLocaleString('it-IT', GROUP))} €/mese`} onPick={drill} active={active} />
          <ShareList items={items} onPick={drill} more={(it) => (!parent && split !== 'conti' && rows.find((x) => (x.id ?? 'none') === it.key)?.hasChildren ? <span className="drill"> ›</span> : null)} />
        </div>
      )}
      {split !== 'conti' && !parent && items.length > 0 && <p className="muted small">Tocca un gruppo per vedere le sue voci.</p>}
    </div>
  );
}

// ---------- Classifiche ----------

const GIORNI = ['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'];

type Rank = 'esercenti' | 'giorni' | 'grandi';

function Rankings({ range }: { range: st.Range }) {
  const [view, setView] = useState<Rank>('esercenti');
  const merchants = useQuery((db) => st.topMerchants(db, range, 10), [range.from, range.to, range.scope, range.accounts?.join()]);
  const week = useQuery((db) => st.weekdaySpend(db, range), [range.from, range.to, range.scope, range.accounts?.join()]);
  const big = useQuery((db) => st.largestExpenses(db, range, 8), [range.from, range.to, range.scope, range.accounts?.join()]);
  const maxM = merchants[0]?.cents ?? 1;
  return (
    <div className="card">
      <Segmented label="Classifica" value={view} onChange={setView} options={[{ value: 'esercenti', label: 'Dove spendi' }, { value: 'giorni', label: 'Giorni' }, { value: 'grandi', label: 'Più grandi' }]} />
      {!merchants.length ? <Empty>Nessuna spesa nel periodo.</Empty> : view === 'esercenti' ? (
        <ul className="share-list">
          {merchants.map((m, i) => (
            <li key={i}>
              <div className="share-row static">
                <span className="share-name">{i + 1}. {m.name}</span>
                <span className="share-val">{formatCents(m.cents)} <small>{m.count}×</small></span>
                <span className="share-bar"><span style={{ width: `${(m.cents / maxM) * 100}%` }} className="bar-fill-out" /></span>
              </div>
            </li>
          ))}
        </ul>
      ) : view === 'giorni' ? (
        <Bars label="Spesa per giorno della settimana" groups={week.map((c, i) => ({ key: GIORNI[i], label: GIORNI[i], values: [{ cents: c, cls: 'bar-out', name: 'spesa' }] }))} />
      ) : (
        <ul className="list">
          {big.map((b) => (
            <li key={b.id} className="row">
              <div><div className="row-title">{b.description}</div><div className="row-sub">{formatDate(b.date)}</div></div>
              <span className="money neg">−{formatCents(b.cents)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
