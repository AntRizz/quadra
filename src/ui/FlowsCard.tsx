// Flussi del periodo: grafico a nastri (Sankey) come quelli dei bilanci di famiglia.
// A sinistra le entrate con nome e cifra, al centro "Entrate nette … €/mese", a destra ogni spesa e ogni
// accantonamento con cifra e percentuale accanto al nodo; una parentesi raggruppa il Risparmio.
// Cifre in media al mese sul periodo scelto, arrotondate all'euro. Tocca un nastro per metterlo in evidenza.
import { useMemo, useState } from 'react';
import { Empty, Help, useQuery } from './common';
import { flows, type FlowNode } from '../domain/flows';
import { PERIODS, PERIOD_LABEL, periodFrom, type Period } from '../domain/periods';
import { todayIso } from '../domain/dates';
import { GROUP } from '../domain/money';
import { maskNum } from './privacy';
import { groupColor } from '../domain/groupColors';
import { PeriodBar } from './PeriodBar';
import { hapticSelect } from '../platform/haptics';

// misure nel sistema del disegno (viewBox): sul telefono 1 unità ≈ 1 px
const W = 360;
const X_SRC = 66, X_MID = 128, X_DST = 180, NODE = 7;
const TOP = 30; // spazio per l'etichetta del nodo centrale
const SLOT = 30; // altezza minima di una voce (due righe di testo)
const GAP = 5;

// colori pieni sui nodi, nastri chiari dello stesso colore: ogni gruppo ha il suo, lo stesso della torta
function nodeColor(n: FlowNode): string {
  if (n.kind === 'saldo') return 'var(--neg)';
  if (n.kind === 'resta') return 'var(--g-rest)';
  if (n.kind === 'risparmio') return groupColor('Risparmio e investimenti').css;
  return groupColor(n.id == null ? null : n.label).css;
}

interface Placed extends FlowNode { y: number; h: number; color: string; slot: number }

const monthsOf = (p: Period) => PERIODS.find((x) => x.value === p)!.months;
const eur = (cents: number) => `${maskNum(Math.round(cents / 100).toLocaleString('it-IT', GROUP))} €`;
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
/** Nome su due righe al massimo (colonna stretta a sinistra). */
function wrap(s: string, n: number): string[] {
  const words = s.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) cur = w;
    else if ((cur + ' ' + w).length <= n) cur += ' ' + w;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines.length > 2 ? [lines[0], short(lines.slice(1).join(' '), n)] : lines.map((l) => short(l, n));
}

/** Nodi impilati: altezza proporzionale, ma ognuno ha almeno lo spazio per la sua etichetta. */
function stack(nodes: FlowNode[], scale: number, top: number, colors: (n: FlowNode, i: number) => string): Placed[] {
  let y = top;
  return nodes.map((n, i) => {
    const h = Math.max(2, n.cents * scale);
    const slot = Math.max(h, SLOT);
    const p = { ...n, y: y + (slot - h) / 2, h, slot, color: colors(n, i) };
    y += slot + GAP;
    return p;
  });
}

/** Nastro curvo da una banda verticale all'altra. */
function ribbon(x0: number, y0: number, h0: number, x1: number, y1: number, h1: number): string {
  const c = (x0 + x1) / 2;
  return `M${x0},${y0} C${c},${y0} ${c},${y1} ${x1},${y1} L${x1},${y1 + h1} C${c},${y1 + h1} ${c},${y0 + h0} ${x0},${y0 + h0} Z`;
}

export function FlowsCard({ accounts, period, onPeriod }: { accounts: number[] | null; period: Period; onPeriod?: (p: Period) => void }) {
  const today = todayIso();
  const [active, setActive] = useState<string | null>(null);
  const range = useMemo(() => ({ from: periodFrom(period, today), to: today, scope: 'tutto' as const, accounts }), [period, today, accounts?.join()]);
  const f = useQuery((db) => flows(db, range), [range.from, range.to, range.accounts?.join()]);
  const months = monthsOf(period);
  const total = f.total_cents;

  const midH = Math.max(170, f.targets.length * 22);
  const scale = total > 0 ? midH / total : 0;
  const right = stack(f.targets, scale, TOP, nodeColor);
  const rightEnd = right.length ? right[right.length - 1].y + right[right.length - 1].h + (right[right.length - 1].slot - right[right.length - 1].h) / 2 : TOP + midH;
  // nodo centrale e fonti in alto, come nei bilanci di famiglia: l'etichetta del centro sta sopra
  const midTop = TOP;
  const leftH = f.sources.reduce((x, n) => x + Math.max(SLOT, n.cents * scale), 0) + GAP * Math.max(0, f.sources.length - 1);
  const left = stack(f.sources, scale, TOP, nodeColor);
  const H = Math.max(rightEnd, midTop + midH, TOP + leftH) + 8;
  let a = midTop, b = midTop;
  const inMid = left.map((n) => { const y = a; a += n.cents * scale; return { y, h: n.cents * scale }; });
  const outMid = right.map((n) => { const y = b; b += n.cents * scale; return { y, h: n.cents * scale }; });
  const sav = right.filter((n) => n.kind === 'risparmio');
  const savTotal = sav.reduce((x, n) => x + n.cents, 0);
  const pick = (k: string) => { hapticSelect(); setActive(active === k ? null : k); };
  const dim = (k: string) => (active != null && active !== k ? 'dim' : undefined);
  // sul totale che passa (entrate + quello preso dai saldi): così la somma è sempre 100%
  const pct = (c: number) => `${Math.round((c / total) * 100)}%`;
  const nameLen = sav.length ? 19 : 28;

  return (
    <div className="card flows-card">
      <h2>Flussi del periodo
        <Help text="A sinistra le entrate, al centro le entrate nette al mese, a destra dove vanno: ogni gruppo di spese e ogni accantonamento (giroconti verso conti deposito, investimenti o fondi, o con l’etichetta Deposito, Conto deposito o Piano d’accumulo), raccolti nella parentesi Risparmio, e quello che resta sui conti. Cifre in media al mese sul periodo scelto; le percentuali sono sul totale. Se esce più di quanto entra, la differenza arriva dal saldo dei conti. I giroconti tra conti liquidi non contano." />
      </h2>
      {onPeriod && <PeriodBar value={period} onChange={(p) => { setActive(null); onPeriod(p); }} />}
      <p className="muted small">{months === 1 ? 'ultimo mese' : `media al mese, ${PERIOD_LABEL[period]}`}</p>
      {total <= 0 ? (
        <Empty>Nessuna entrata o spesa in questo periodo.</Empty>
      ) : (
        <svg viewBox={`0 0 ${W} ${H}`} className="flows" role="img" aria-label={`Flussi al mese: entrate ${eur(f.income_cents / months)}, spese ${eur(f.expense_cents / months)}${f.saving_cents ? `, risparmio ${eur(f.saving_cents / months)}` : ''}`}>
          <text x={X_MID + NODE / 2} y={midTop - 12} textAnchor="middle" className="fl-mid">Entrate nette {eur(f.income_cents / months)}/mese</text>
          {left.map((n, i) => (
            <path key={n.key} d={ribbon(X_SRC + NODE, n.y, n.h, X_MID, inMid[i].y, inMid[i].h)} className={`fl-ribbon ${dim(n.key) ?? ''}`} style={{ fill: n.color }} onClick={() => pick(n.key)} />
          ))}
          {right.map((n, i) => (
            <path key={n.key} d={ribbon(X_MID + NODE, outMid[i].y, outMid[i].h, X_DST, n.y, n.h)} className={`fl-ribbon ${dim(n.key) ?? ''}`} style={{ fill: n.color }} onClick={() => pick(n.key)} />
          ))}
          <rect x={X_MID} y={midTop} width={NODE} height={midH} style={{ fill: 'var(--text)' }} />
          {left.map((n) => (
            <g key={n.key} className={dim(n.key)} onClick={() => pick(n.key)}>
              <rect x={X_SRC} y={n.y} width={NODE} height={n.h} style={{ fill: n.color }} />
              {(() => {
                const lines = wrap(n.label, 11);
                const y = n.y + n.h / 2 - (lines.length - 1) * 6 - 2;
                return (
                  <>
                    {lines.map((l, k) => <text key={k} x={X_SRC - 4} y={y + k * 12} textAnchor="end" className="fl-name">{l}</text>)}
                    <text x={X_SRC - 4} y={y + lines.length * 12} textAnchor="end" className="fl-val">{eur(n.cents / months)}</text>
                  </>
                );
              })()}
            </g>
          ))}
          {right.map((n) => (
            <g key={n.key} className={dim(n.key)} onClick={() => pick(n.key)}>
              <rect x={X_DST} y={n.y} width={NODE} height={n.h} style={{ fill: n.color }} />
              <text x={X_DST + NODE + 5} y={n.y + n.h / 2 - 2} className="fl-name">{short(n.label, nameLen)}</text>
              <text x={X_DST + NODE + 5} y={n.y + n.h / 2 + 10} className="fl-val">{eur(n.cents / months)} · {pct(n.cents)}</text>
            </g>
          ))}
          {sav.length > 0 && (() => {
            const y0 = sav[0].y + sav[0].h / 2 - 12, y1 = sav[sav.length - 1].y + sav[sav.length - 1].h / 2 + 12, bx = W - 56, mid = (y0 + y1) / 2;
            return (
              <g className="fl-bracket">
                <path d={`M${bx - 5},${y0} H${bx} V${y1} H${bx - 5}`} />
                <text x={bx + 5} y={mid - 4} className="fl-name strong">Risparmio</text>
                <text x={bx + 5} y={mid + 8} className="fl-val">{eur(savTotal / months)}</text>
                <text x={bx + 5} y={mid + 20} className="fl-val">{pct(savTotal)}</text>
              </g>
            );
          })()}
        </svg>
      )}
    </div>
  );
}
