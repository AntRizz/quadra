// Cruscotto a torta (decisione di Anto, 12/12): al posto di Statistiche e degli altri grafici, una sola
// torta con entrate, spese e totale, per gli stessi periodi del resto dell'app (1M, 2M, 3M, 5M, 1A).
import { useMemo, useState } from 'react';
import { Empty, Segmented, useQuery } from './common';
import * as st from '../domain/stats';
import { PERIODS, PERIOD_LABEL, isPeriod, periodFrom, type Period } from '../domain/periods';
import { formatDate, todayIso } from '../domain/dates';
import { GROUP } from '../domain/money';
import { maskNum } from './privacy';
import { Donut, ShareList, compactEuro, topWithOther, type DonutItem } from './charts';

const PKEY = 'quadra-pie-period';
type Split = 'uscite' | 'entrate' | 'totale';

const euro = (c: number) => `${maskNum(Math.round(c / 100).toLocaleString('it-IT', GROUP))} €`;

export function PieCard({ accounts }: { accounts: number[] | null }) {
  const today = todayIso();
  const [period, setPeriod] = useState<Period>(() => {
    try { const v = localStorage.getItem(PKEY); return isPeriod(v) ? v : '1M'; } catch { return '1M'; }
  });
  const choose = (p: Period) => {
    setPeriod(p);
    try { localStorage.setItem(PKEY, p); } catch { /* comodità */ }
  };
  const range: st.Range = useMemo(() => ({ from: periodFrom(period, today), to: today, scope: 'tutto', accounts }), [period, today, accounts?.join()]);
  const deps = [range.from, range.to, range.accounts?.join()];
  const tot = useQuery((db) => st.totals(db, range), deps);
  const [split, setSplit] = useState<Split>('uscite');
  const [parent, setParent] = useState<{ id: number; label: string } | null>(null);
  const [active, setActive] = useState<string | number | null>(null);
  const rows = useQuery((db) => (split === 'totale' ? [] : st.breakdown(db, range, split, parent?.id ?? null)), [...deps, split, parent?.id]);

  const items: DonutItem[] = split === 'totale'
    ? [
        ...(tot.income_cents > 0 ? [{ key: 'in', label: 'Entrate', cents: tot.income_cents, colorIndex: 2 }] : []),
        ...(tot.expense_cents > 0 ? [{ key: 'out', label: 'Spese', cents: tot.expense_cents, colorIndex: 0 }] : []),
      ]
    : topWithOther(rows);
  const sum = items.reduce((s, i) => s + i.cents, 0);
  const net = tot.income_cents - tot.expense_cents;

  const pick = (it: DonutItem) => {
    if (split === 'totale') return setSplit(it.key === 'in' ? 'entrate' : 'uscite');
    if (parent) return setActive(active === it.key ? null : it.key);
    const r = rows.find((x) => (x.id ?? 'none') === it.key);
    if (r?.hasChildren && r.id != null) {
      setParent({ id: r.id, label: r.label });
      setActive(null);
    } else setActive(active === it.key ? null : it.key);
  };
  const title = split === 'totale' ? 'Entrate e spese' : parent ? parent.label : split === 'uscite' ? 'Dove vanno i soldi' : 'Da dove arrivano';

  return (
    <div className="card pie-card">
      <h2>Entrate e spese{accounts?.length ? ' · conti scelti' : ''}</h2>
      <div className="period-bar" role="radiogroup" aria-label="Periodo">
        {PERIODS.map((p) => (
          <button key={p.value} role="radio" aria-checked={period === p.value} className={period === p.value ? 'on' : ''} onClick={() => choose(p.value)}>{p.label}</button>
        ))}
      </div>
      <p className="muted small">{PERIOD_LABEL[period]}: {formatDate(range.from)} – {formatDate(range.to)}</p>
      <div className="pie-kpis">
        <button className="sum-item link-like" onClick={() => { setSplit('entrate'); setParent(null); }}>
          <span className="kpi-label">Entrate</span>
          <span className="sum-value">{euro(tot.income_cents)}</span>
        </button>
        <button className="sum-item link-like" onClick={() => { setSplit('uscite'); setParent(null); }}>
          <span className="kpi-label">Spese</span>
          <span className="sum-value">{euro(tot.expense_cents)}</span>
        </button>
        <button className="sum-item link-like" onClick={() => { setSplit('totale'); setParent(null); }}>
          <span className="kpi-label">Totale</span>
          <span className={`sum-value ${net < 0 ? 'neg' : 'pos'}`}>{net < 0 ? '−' : '+'}{euro(Math.abs(net))}</span>
          {st.savingsNote(tot.savings_rate) && <span className="kpi-sub">{st.savingsNote(tot.savings_rate)}</span>}
        </button>
      </div>
      <Segmented label="Torta" value={split} onChange={(v) => { setSplit(v); setParent(null); setActive(null); }} options={[{ value: 'uscite', label: 'Spese' }, { value: 'entrate', label: 'Entrate' }, { value: 'totale', label: 'Totale' }]} />
      <div className="donut-head">
        {parent && <button className="btn small" onClick={() => { setParent(null); setActive(null); }}>‹ Tutte</button>}
        <h3>{title}</h3>
      </div>
      {!items.length ? (
        <Empty>Nessun movimento nel periodo.</Empty>
      ) : (
        <div className="donut-wrap">
          <Donut items={items} center={split === 'totale' ? `${net < 0 ? '−' : '+'}${compactEuro(Math.abs(net))}` : compactEuro(sum)} sub={split === 'totale' ? 'totale' : PERIOD_LABEL[period]} onPick={pick} active={active} />
          <ShareList items={items} onPick={pick} more={(it) => (!parent && split !== 'totale' && rows.find((x) => (x.id ?? 'none') === it.key)?.hasChildren ? <span className="drill"> ›</span> : null)} />
        </div>
      )}
      {split !== 'totale' && !parent && items.length > 0 && <p className="muted small">Tocca un gruppo per vedere le sue voci.</p>}
    </div>
  );
}
