// Flussi del mese: grafico a nastri (Sankey) da dove arrivano i soldi a dove vanno, per gli stessi periodi della torta.
// Tocca un nastro o una voce per leggerne l'importo; i nastri degli altri si attenuano.
import { useMemo, useState } from 'react';
import { Empty, Help, Segmented, useQuery } from './common';
import { flows, type FlowNode } from '../domain/flows';
import { PERIODS, PERIOD_LABEL, isPeriod, periodFrom, type Period } from '../domain/periods';
import { todayIso } from '../domain/dates';
import { formatCents } from './privacy';
import { seriesVar } from './charts';
import { hapticSelect } from '../platform/haptics';

const PKEY = 'quadra-flows-period';
const W = 340, PAD = 6, NODE = 8, MID = W / 2;

interface Placed extends FlowNode { y: number; h: number; color: string }

function place(nodes: FlowNode[], total: number, height: number, color: (n: FlowNode, i: number) => string): Placed[] {
  const gap = nodes.length > 1 ? 6 : 0;
  const usable = height - gap * (nodes.length - 1);
  let y = 0;
  return nodes.map((n, i) => {
    const h = Math.max(2, total ? (n.cents / total) * usable : 0);
    const p = { ...n, y, h, color: color(n, i) };
    y += h + gap;
    return p;
  });
}

/** Nastro curvo tra due bande verticali (x0,y0..y0+h0) → (x1,y1..y1+h1). */
function ribbon(x0: number, y0: number, h0: number, x1: number, y1: number, h1: number): string {
  const c = (x0 + x1) / 2;
  return `M${x0},${y0} C${c},${y0} ${c},${y1} ${x1},${y1} L${x1},${y1 + h1} C${c},${y1 + h1} ${c},${y0 + h0} ${x0},${y0 + h0} Z`;
}

// spese con gli stessi colori della torta (stesso ordine per importo), entrate e quello che resta in verde,
// il risparmio in tinta neutra scura, "Altro" grigio, il saldo usato in rosso
const sideColor = (n: FlowNode, i: number) =>
  n.key.endsWith('-altro') ? 'var(--s-other)'
  : n.kind === 'risparmio' ? 'var(--text)'
  : n.kind === 'resta' || n.kind === 'entrata' ? 'var(--pos)'
  : n.kind === 'saldo' ? 'var(--neg)'
  : seriesVar(i);

export function FlowsCard({ accounts }: { accounts: number[] | null }) {
  const today = todayIso();
  const [period, setPeriod] = useState<Period>(() => {
    try { const v = localStorage.getItem(PKEY); return isPeriod(v) ? v : '1M'; } catch { return '1M'; }
  });
  const [active, setActive] = useState<string | null>(null);
  const range = useMemo(() => ({ from: periodFrom(period, today), to: today, scope: 'tutto' as const, accounts }), [period, today, accounts?.join()]);
  const f = useQuery((db) => flows(db, range), [range.from, range.to, range.accounts?.join()]);

  const rows = Math.max(f.sources.length, f.targets.length);
  const H = Math.max(150, rows * 34);
  const left = place(f.sources, f.total_cents, H, sideColor);
  const right = place(f.targets, f.total_cents, H, sideColor);
  // il nodo centrale è tutto quello che passa: le bande arrivano impilate nello stesso ordine
  const midIn = place(f.sources, f.total_cents, H, sideColor).map((n, i, a) => ({ ...n, y: a.slice(0, i).reduce((s, x) => s + (f.total_cents ? (x.cents / f.total_cents) * H : 0), 0), h: f.total_cents ? (n.cents / f.total_cents) * H : 0 }));
  const midOut = right.map((n, i, a) => ({ ...n, y: a.slice(0, i).reduce((s, x) => s + (f.total_cents ? (x.cents / f.total_cents) * H : 0), 0), h: f.total_cents ? (n.cents / f.total_cents) * H : 0 }));
  const shown = [...left, ...right].find((n) => n.key === active) ?? null;
  const pick = (k: string) => { hapticSelect(); setActive(active === k ? null : k); };
  const dim = (k: string) => (active != null && active !== k ? 'dim' : '');

  return (
    <div className="card flows-card">
      <h2>Flussi del periodo
        <Help text="A sinistra da dove arrivano i soldi (entrate per gruppo), a destra dove vanno: spese per gruppo, Risparmio (giroconti verso conti deposito, investimenti o fondi, o con l’etichetta Deposito, Conto deposito o Piano d’accumulo) e quello che resta sui conti. Se esce più di quanto entra, la differenza arriva dal saldo dei conti. I giroconti tra conti liquidi non contano." />
      </h2>
      <Segmented label="Periodo" value={period} onChange={(p) => { setPeriod(p); setActive(null); try { localStorage.setItem(PKEY, p); } catch { /* comodità */ } }} options={PERIODS.map((p) => ({ value: p.value, label: p.label }))} />
      <p className="muted small">{PERIOD_LABEL[period]}</p>
      {f.total_cents <= 0 ? (
        <Empty>Nessuna entrata o spesa in questo periodo.</Empty>
      ) : (
        <>
          <div className="flows-readout" aria-live="polite">
            {shown ? <><span className="flows-dot" style={{ background: shown.color }} />{shown.label} <b>{formatCents(shown.cents)}</b> <span className="muted">{Math.round((shown.cents / f.total_cents) * 100)}%</span></> : <span className="muted">Tocca un nastro per l’importo</span>}
          </div>
          <svg viewBox={`${-PAD} ${-PAD} ${W + PAD * 2} ${H + PAD * 2}`} className="flows" role="img" aria-label={`Flussi: entrate ${formatCents(f.income_cents)}, spese ${formatCents(f.expense_cents)}${f.saving_cents ? `, risparmio ${formatCents(f.saving_cents)}` : ''}`}>
            {left.map((n, i) => (
              <path key={n.key} d={ribbon(NODE, n.y, n.h, MID - NODE / 2, midIn[i].y, midIn[i].h)} className={`flow-ribbon ${dim(n.key)}`} style={{ fill: n.color }} onClick={() => pick(n.key)}>
                <title>{`${n.label}: ${formatCents(n.cents)}`}</title>
              </path>
            ))}
            {right.map((n, i) => (
              <path key={n.key} d={ribbon(MID + NODE / 2, midOut[i].y, midOut[i].h, W - NODE, n.y, n.h)} className={`flow-ribbon ${dim(n.key)}`} style={{ fill: n.color }} onClick={() => pick(n.key)}>
                <title>{`${n.label}: ${formatCents(n.cents)}`}</title>
              </path>
            ))}
            {left.map((n) => <rect key={n.key} x={0} y={n.y} width={NODE} height={n.h} rx={2} style={{ fill: n.color }} className={dim(n.key)} />)}
            {right.map((n) => <rect key={n.key} x={W - NODE} y={n.y} width={NODE} height={n.h} rx={2} style={{ fill: n.color }} className={dim(n.key)} />)}
            <rect x={MID - NODE / 2} y={0} width={NODE} height={H} rx={2} className="flow-mid" />
          </svg>
          <div className="flows-legend">
            <ul>
              {left.map((n) => (
                <li key={n.key}><button type="button" className={dim(n.key)} onClick={() => pick(n.key)}><span className="flows-dot" style={{ background: n.color }} />{n.label}<b>{formatCents(n.cents)}</b></button></li>
              ))}
            </ul>
            <ul>
              {right.map((n) => (
                <li key={n.key}><button type="button" className={dim(n.key)} onClick={() => pick(n.key)}><span className="flows-dot" style={{ background: n.color }} />{n.label}<b>{formatCents(n.cents)}</b></button></li>
              ))}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}
