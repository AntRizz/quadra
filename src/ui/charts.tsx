// Grafici in SVG puro, senza librerie: torta ad anello, linea con cursore (come i titoli), barre.
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { GROUP } from '../domain/money';
import { amountsHidden, formatCents } from './privacy';

/** 8 colori in ordine fisso (validati per daltonismo, chiaro e scuro); il nono in poi va in "Altro". */
export const SERIES = 8;
export const seriesVar = (i: number) => (i < SERIES ? `var(--s${i + 1})` : 'var(--s-other)');

export function compactEuro(cents: number): string {
  if (amountsHidden()) return '••• €';
  const v = cents / 100;
  const a = Math.abs(v);
  if (a >= 1_000_000) return `${(v / 1_000_000).toLocaleString('it-IT', { maximumFractionDigits: 1 })} M€`;
  if (a >= 10_000) return `${Math.round(v / 1000).toLocaleString('it-IT', GROUP)}k €`;
  if (a >= 1000) return `${(v / 1000).toLocaleString('it-IT', { maximumFractionDigits: 1 })}k €`;
  return `${Math.round(v).toLocaleString('it-IT', GROUP)} €`;
}

function niceTicks(min: number, max: number, n = 3): number[] {
  if (min === max) return [min];
  const span = max - min;
  const step0 = span / n;
  const mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= step0) ?? step0;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(v);
  return out;
}

// ---------- Torta ad anello ----------

export interface DonutItem {
  key: string | number;
  label: string;
  cents: number;
  colorIndex: number;
  /** colore già deciso (gruppo di categorie); altrimenti quello di serie */
  color?: string;
}
const itemColor = (it: DonutItem) => it.color ?? seriesVar(it.colorIndex);

export function Donut({ items, center, sub, onPick, active }: { items: DonutItem[]; center: string; sub?: string; onPick?: (i: DonutItem) => void; active?: string | number | null }) {
  const total = items.reduce((s, i) => s + i.cents, 0);
  const R = 70, r = 46, C = 90;
  let a0 = -Math.PI / 2;
  const gap = items.length > 1 ? 0.012 : 0; // piccolo stacco tra le fette
  const arcs = items.map((it) => {
    const frac = total ? it.cents / total : 0;
    const a1 = a0 + frac * Math.PI * 2;
    const s = a0 + gap, e = Math.max(s, a1 - gap);
    a0 = a1;
    const large = e - s > Math.PI ? 1 : 0;
    const p = (rad: number, ang: number) => `${C + rad * Math.cos(ang)} ${C + rad * Math.sin(ang)}`;
    const d = frac >= 0.9999
      ? `M ${C} ${C - R} A ${R} ${R} 0 1 1 ${C - 0.01} ${C - R} L ${C - 0.01} ${C - r} A ${r} ${r} 0 1 0 ${C} ${C - r} Z`
      : `M ${p(R, s)} A ${R} ${R} 0 ${large} 1 ${p(R, e)} L ${p(r, e)} A ${r} ${r} 0 ${large} 0 ${p(r, s)} Z`;
    return { it, d, frac };
  });
  return (
    <svg viewBox="0 0 180 180" className="donut" role="img" aria-label={`Ripartizione: totale ${center}`}>
      {arcs.map(({ it, d, frac }) => (
        <path
          key={it.key}
          d={d}
          style={{ fill: itemColor(it) }}
          className={active != null && active !== it.key ? 'dim' : ''}
          onClick={() => onPick?.(it)}
        >
          <title>{`${it.label}: ${formatCents(it.cents)} (${Math.round(frac * 100)}%)`}</title>
        </path>
      ))}
      <text x={C} y={sub ? C - 2 : C + 5} textAnchor="middle" className="donut-total">{center}</text>
      {sub && <text x={C} y={C + 16} textAnchor="middle" className="donut-sub">{sub}</text>}
    </svg>
  );
}

/** Legenda-classifica sotto la torta: nome, barra, importo e percentuale (così il colore non è mai l'unico indizio). */
export function ShareList({ items, onPick, more }: { items: DonutItem[]; onPick?: (i: DonutItem) => void; more?: (i: DonutItem) => ReactNode }) {
  const total = items.reduce((s, i) => s + i.cents, 0) || 1;
  const max = Math.max(...items.map((i) => i.cents), 1);
  return (
    <ul className="share-list">
      {items.map((it) => (
        <li key={it.key}>
          <button className="share-row" onClick={() => onPick?.(it)} disabled={!onPick}>
            <span className="share-name"><i className="swatch" style={{ background: itemColor(it) }} />{it.label}{more?.(it)}</span>
            <span className="share-val">{formatCents(it.cents)} <small>{Math.round((it.cents / total) * 100)}%</small></span>
            <span className="share-bar"><span style={{ width: `${(it.cents / max) * 100}%`, background: itemColor(it) }} /></span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Massimo 7 fette con nome + "Altro". */
export function topWithOther<T extends { cents: number; label: string; id: number | null }>(rows: T[], max = 7): DonutItem[] {
  const head = rows.slice(0, rows.length > max + 1 ? max : max + 1).map((r, i) => ({ key: r.id ?? 'none', label: r.label, cents: r.cents, colorIndex: i }));
  const rest = rows.slice(head.length);
  if (rest.length) head.push({ key: 'altro', label: `Altro (${rest.length})`, cents: rest.reduce((s, r) => s + r.cents, 0), colorIndex: SERIES });
  return head;
}

// ---------- Linea con cursore ----------

export interface LinePoint {
  x: string; // data ISO
  y: number; // centesimi
}

/**
 * Opzioni in stile Chartosaur: plan = linea tratteggiata di confronto (piano, obiettivo) con l'ammanco colorato;
 * band = fascia di scenari (pessimista–ottimista); marks = etichette dirette su punti scelti; threshold = soglia orizzontale.
 */
export interface LineExtras {
  plan?: (number | null)[];
  planLabel?: string;
  band?: { lo: number[]; hi: number[] };
  marks?: { i: number; text: string; tone?: 'pos' | 'neg' | 'muted' }[];
  threshold?: { y: number; label: string };
}

export function LineChart({ points, label, render, extras }: { points: LinePoint[]; label: string; render: (p: LinePoint | null, first: LinePoint, last: LinePoint) => ReactNode; extras?: LineExtras }) {
  const [hover, setHover] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const W = 340, H = 170, L = 4, Rm = 44, T = 14, B = 22;
  const geo = useMemo(() => {
    if (!points.length) return null;
    const ys = [
      ...points.map((p) => p.y),
      ...((extras?.plan ?? []).filter((v): v is number => v != null)),
      ...(extras?.band ? [...extras.band.lo, ...extras.band.hi] : []),
      ...(extras?.threshold ? [extras.threshold.y] : []),
    ];
    let min = Math.min(...ys), max = Math.max(...ys);
    if (min === max) { min -= 100; max += 100; }
    const pad = (max - min) * 0.08;
    min -= pad; max += pad;
    const ticks = niceTicks(min, max, 3);
    const X = (i: number) => L + (points.length === 1 ? 0 : (i / (points.length - 1)) * (W - L - Rm));
    const Y = (v: number) => T + (1 - (v - min) / (max - min)) * (H - T - B);
    const d = points.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(p.y).toFixed(1)}`).join(' ');
    const area = `${d} L${X(points.length - 1).toFixed(1)} ${H - B} L${X(0).toFixed(1)} ${H - B} Z`;
    const zero = min < 0 && max > 0 ? Y(0) : null;
    const plan = extras?.plan;
    const planD = plan ? plan.map((v, i) => (v == null ? '' : `${i && plan[i - 1] != null ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`)).join(' ') : null;
    // ammanco: dove il reale sta sotto il piano, l'area tra le due linee
    let gap: string | null = null;
    if (plan) {
      const segs: string[] = [];
      let run: number[] = [];
      const flush = () => {
        if (run.length > 1) segs.push(`M${run.map((i) => `${X(i).toFixed(1)} ${Y(points[i].y).toFixed(1)}`).join(' L')} L${[...run].reverse().map((i) => `${X(i).toFixed(1)} ${Y(plan[i]!).toFixed(1)}`).join(' L')} Z`);
        run = [];
      };
      points.forEach((p, i) => (plan[i] != null && p.y < plan[i]! ? run.push(i) : flush()));
      flush();
      gap = segs.join(' ') || null;
    }
    const band = extras?.band
      ? `M${extras.band.hi.map((v, i) => `${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join(' L')} L${extras.band.lo.map((v, i) => `${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).reverse().join(' L')} Z`
      : null;
    return { X, Y, d, area, ticks, zero, planD, gap, band };
  }, [points, extras]);
  if (!geo || !points.length) return <p className="muted small">Nessun dato nel periodo.</p>;
  const first = points[0], last = points[points.length - 1];
  const up = last.y >= first.y;
  const hp = hover != null ? points[hover] : null;

  function move(e: React.PointerEvent) {
    const box = svgRef.current!.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * W;
    const i = Math.round(((x - L) / (W - L - Rm)) * (points.length - 1));
    setHover(Math.max(0, Math.min(points.length - 1, i)));
  }
  const labelsX = [0, Math.floor((points.length - 1) / 2), points.length - 1].filter((v, i, a) => a.indexOf(v) === i);
  return (
    <div className="line-chart">
      <div className="line-head">{render(hp, first, last)}</div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={label}
        className={up ? 'up' : 'down'}
        onPointerDown={move}
        onPointerMove={(e) => (e.buttons || e.pointerType === 'mouse' ? move(e) : undefined)}
        onPointerLeave={(e) => e.pointerType === 'mouse' && setHover(null)}
        style={{ touchAction: 'pan-y' }}
      >
        {geo.ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - Rm} y1={geo.Y(t)} y2={geo.Y(t)} className="grid" />
            <text x={W - Rm + 4} y={geo.Y(t) + 3} className="tick">{compactEuro(t)}</text>
          </g>
        ))}
        {geo.zero != null && <line x1={L} x2={W - Rm} y1={geo.zero} y2={geo.zero} className="zero" />}
        {geo.band && <path d={geo.band} className="line-band" />}
        {!geo.planD && !geo.band && <path d={geo.area} className="line-area" />}
        {geo.gap && <path d={geo.gap} className="line-gap" />}
        {geo.planD && <path d={geo.planD} className="line-plan" />}
        {extras?.threshold && (
          <g>
            <line x1={L} x2={W - Rm} y1={geo.Y(extras.threshold.y)} y2={geo.Y(extras.threshold.y)} className="line-threshold" />
            <text x={W - Rm - 2} y={geo.Y(extras.threshold.y) - 4} textAnchor="end" className="tick mark-text">{extras.threshold.label}</text>
          </g>
        )}
        <path d={geo.d} className="line-path" />
        <circle cx={geo.X(points.length - 1)} cy={geo.Y(last.y)} r="3.5" className="end-dot" />
        {extras?.planLabel && geo.planD && extras.plan?.at(-1) != null && (
          <text x={W - Rm - 2} y={geo.Y(extras.plan.at(-1)!) - 5} textAnchor="end" className="tick mark-text plan">{extras.planLabel}</text>
        )}
        {extras?.marks?.map((m) => (
          <g key={m.i}>
            <circle cx={geo.X(m.i)} cy={geo.Y(points[m.i].y)} r="3" className={`mark-dot ${m.tone ?? ''}`} />
            <text x={Math.min(W - Rm - 4, Math.max(L + 4, geo.X(m.i)))} y={Math.max(10, geo.Y(points[m.i].y) - 8)} textAnchor={m.i === 0 ? 'start' : m.i === points.length - 1 ? 'end' : 'middle'} className={`tick mark-text ${m.tone ?? ''}`}>{m.text}</text>
          </g>
        ))}
        {labelsX.map((i) => (
          <text key={i} x={geo.X(i)} y={H - 6} textAnchor={i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'} className="tick">{shortDate(points[i].x)}</text>
        ))}
        {hp && hover != null && (
          <g>
            <line x1={geo.X(hover)} x2={geo.X(hover)} y1={T} y2={H - B} className="cursor" />
            <circle cx={geo.X(hover)} cy={geo.Y(hp.y)} r="4.5" className="cursor-dot" />
          </g>
        )}
      </svg>
    </div>
  );
}

const MESI_BREVI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
export function shortDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return d ? `${Number(d)} ${MESI_BREVI[Number(m) - 1]}` : `${MESI_BREVI[Number(m) - 1]} ${y.slice(2)}`;
}
export function bucketLabel(key: string, b: 'day' | 'week' | 'month'): string {
  if (b === 'month') return shortDate(key);
  return b === 'week' ? `sett. ${shortDate(key)}` : shortDate(key);
}

// ---------- Barre ----------

export interface BarGroup {
  key: string;
  label: string;
  values: { cents: number; cls: string; name: string; stackOn?: number }[];
}

/** Barre affiancate (es. entrate/uscite) con eventuale pezzo impilato; tocca una colonna per i valori. */
export function Bars({ groups, label, avg, legend }: { groups: BarGroup[]; label: string; avg?: number; legend?: ReactNode }) {
  const [sel, setSel] = useState<number | null>(null);
  const W = 340, H = 160, T = 8, B = 22, Rm = 40;
  const max = Math.max(1, avg ?? 0, ...groups.map((g) => Math.max(...g.values.map((v) => v.cents + (v.stackOn ?? 0)))));
  const ticks = niceTicks(0, max, 3);
  const top = Math.max(max, ticks[ticks.length - 1] ?? max);
  const Y = (v: number) => T + (1 - v / top) * (H - T - B);
  const colW = (W - Rm) / Math.max(1, groups.length);
  const nBars = Math.max(1, ...groups.map((g) => g.values.filter((v) => v.stackOn == null).length));
  const bw = Math.max(2, Math.min(16, (colW - 4) / nBars - 2));
  const every = Math.ceil(groups.length / 8);
  const s = sel != null ? groups[sel] : null;
  return (
    <figure className="chart">
      <div className="bars-readout">
        {s ? (
          <><strong>{s.label}</strong>{s.values.map((v) => <span key={v.name}> · {v.name} {formatCents(v.cents)}</span>)}</>
        ) : (
          <span className="muted small">Tocca una colonna per i valori</span>
        )}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1="0" x2={W - Rm} y1={Y(t)} y2={Y(t)} className="grid" />
            <text x={W - Rm + 4} y={Y(t) + 3} className="tick">{compactEuro(t)}</text>
          </g>
        ))}
        {groups.map((g, gi) => {
          const x0 = gi * colW + (colW - nBars * (bw + 2)) / 2;
          let slot = -1;
          return (
            <g key={g.key} className={sel != null && sel !== gi ? 'dim' : ''} onClick={() => setSel(sel === gi ? null : gi)}>
              <rect x={gi * colW} y={T} width={colW} height={H - T - B} className="hit" />
              {g.values.map((v) => {
                if (v.stackOn == null) slot++;
                const x = x0 + slot * (bw + 2);
                const base = v.stackOn ?? 0;
                const h = Math.max(0, Y(base) - Y(base + v.cents));
                return h > 0 ? <rect key={v.name} x={x} y={Y(base + v.cents)} width={bw} height={h} rx={Math.min(3, bw / 2)} className={v.cls} /> : null;
              })}
              {gi % every === 0 && <text x={gi * colW + colW / 2} y={H - 6} textAnchor="middle" className="tick">{g.label}</text>}
            </g>
          );
        })}
        {avg != null && avg > 0 && (
          <g>
            <line x1="0" x2={W - Rm} y1={Y(avg)} y2={Y(avg)} className="avg-line" />
            <text x={W - Rm + 4} y={Y(avg) + 3} className="tick avg">media</text>
          </g>
        )}
      </svg>
      {legend && <figcaption className="legend">{legend}</figcaption>}
    </figure>
  );
}

// ---------- Ritmo di spesa del mese: linee cumulate a confronto ----------

export interface PaceSeries {
  name: string;
  values: number[];
  cls: string; // stile della linea
}

/** Spesa cumulata del mese contro mese scorso e media: trascina per leggere ogni giorno. */
export function PaceChart({ days, series, render, label }: { days: number; series: PaceSeries[]; label: string; render: (day: number | null) => ReactNode }) {
  const [hover, setHover] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const W = 340, H = 160, L = 4, Rm = 44, T = 8, B = 22;
  const max = Math.max(100, ...series.flatMap((s) => s.values));
  const ticks = niceTicks(0, max * 1.05, 3);
  const top = Math.max(max * 1.05, ticks[ticks.length - 1] ?? max);
  const X = (i: number) => L + (days <= 1 ? 0 : (i / (days - 1)) * (W - L - Rm));
  const Y = (v: number) => T + (1 - v / top) * (H - T - B);
  const path = (vals: number[]) => vals.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join(' ');
  function move(e: React.PointerEvent) {
    const box = svgRef.current!.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * W;
    setHover(Math.max(0, Math.min(days - 1, Math.round(((x - L) / (W - L - Rm)) * (days - 1)))));
  }
  const main = series[series.length - 1];
  return (
    <div className="line-chart pace">
      <div className="line-head">{render(hover)}</div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={label}
        onPointerDown={move}
        onPointerMove={(e) => (e.buttons || e.pointerType === 'mouse' ? move(e) : undefined)}
        onPointerLeave={(e) => e.pointerType === 'mouse' && setHover(null)}
        style={{ touchAction: 'pan-y' }}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - Rm} y1={Y(t)} y2={Y(t)} className="grid" />
            <text x={W - Rm + 4} y={Y(t) + 3} className="tick">{compactEuro(t)}</text>
          </g>
        ))}
        {series.map((s) => s.values.length > 0 && <path key={s.name} d={path(s.values)} className={`pace-line ${s.cls}`} />)}
        {main.values.length > 0 && <circle cx={X(main.values.length - 1)} cy={Y(main.values[main.values.length - 1])} r="3.5" className={`pace-end ${main.cls}`} />}
        {[0, Math.floor((days - 1) / 2), days - 1].map((i) => (
          <text key={i} x={X(i)} y={H - 6} textAnchor={i === 0 ? 'start' : i === days - 1 ? 'end' : 'middle'} className="tick">{i + 1}</text>
        ))}
        {hover != null && (
          <g>
            <line x1={X(hover)} x2={X(hover)} y1={T} y2={H - B} className="cursor" />
            {series.map((s) => hover < s.values.length && <circle key={s.name} cx={X(hover)} cy={Y(s.values[hover])} r="3.5" className={`cursor-dot pace-dot ${s.cls}`} />)}
          </g>
        )}
      </svg>
      <div className="legend">
        {series.map((s) => <span key={s.name}><i className={`pace-key ${s.cls}`} /> {s.name}</span>)}
      </div>
    </div>
  );
}

/** Colonne con l'etichetta sopra ogni barra (niente legenda da decifrare), la più alta in evidenza. */
export function Columns({ items, label }: { items: { label: string; cents: number; colorIndex: number }[]; label: string }) {
  const W = 340, H = 170, T = 22, B = 34;
  const max = Math.max(1, ...items.map((i) => Math.abs(i.cents)));
  const colW = W / Math.max(1, items.length), bw = Math.min(52, colW * 0.58);
  const top = items.reduce((m, i, k) => (Math.abs(i.cents) > Math.abs(items[m].cents) ? k : m), 0);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="columns">
      <line x1="0" x2={W} y1={H - B} y2={H - B} className="axis" />
      {items.map((it, k) => {
        const h = (Math.abs(it.cents) / max) * (H - T - B);
        const cx = colW * k + colW / 2;
        return (
          <g key={it.label} className={k === top ? 'col-top' : 'col'}>
            <rect x={cx - bw / 2} y={H - B - h} width={bw} height={Math.max(1, h)} rx="4" style={{ fill: seriesVar(it.colorIndex) }}>
              <title>{`${it.label}: ${formatCents(it.cents)}`}</title>
            </rect>
            <text x={cx} y={H - B - h - 6} textAnchor="middle" className="tick mark-text">{compactEuro(it.cents)}</text>
            <text x={cx} y={H - B + 16} textAnchor="middle" className="tick">{it.label}</text>
          </g>
        );
      })}
    </svg>
  );
}
