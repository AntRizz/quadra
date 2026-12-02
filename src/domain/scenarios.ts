// Scenari futuri per un investimento o un PAC: simulazione con rendimenti mensili casuali (log-normali)
// e numeri casuali ripetibili, così lo stesso input dà sempre lo stesso grafico.
// Le ipotesi di rendimento e volatilità sono medie di lungo periodo indicative, non previsioni: si possono cambiare.
// Gli "scenari di crisi" applicano all'inizio un calo e un recupero semplificati, ispirati a episodi noti.
import type { AssetClass } from './holdings';

export interface Assumption { ret: number; vol: number }

/** Ipotesi annue di partenza per tipo di titolo (rendimento medio atteso e volatilità), lorde. */
export const ASSUMPTIONS: Record<AssetClass, Assumption> = {
  azioni: { ret: 0.06, vol: 0.18 },
  etf: { ret: 0.06, vol: 0.15 },
  fondi: { ret: 0.045, vol: 0.1 },
  obbligazioni: { ret: 0.03, vol: 0.06 },
  titoli_stato: { ret: 0.03, vol: 0.05 },
  liquidita: { ret: 0.02, vol: 0.005 },
  crypto: { ret: 0.08, vol: 0.6 },
  altro: { ret: 0.04, vol: 0.1 },
};

export type Shock = 'nessuna' | 'crisi2008' | 'covid2020' | 'inflazione2022';
export const SHOCKS: { value: Shock; label: string; text: string; drop: number; down: number; up: number }[] = [
  { value: 'nessuna', label: 'Normale', text: '', drop: 0, down: 0, up: 0 },
  { value: 'crisi2008', label: 'Crisi 2008', text: 'Calo di circa il 50% in 17 mesi e lento recupero (circa 4 anni), come le borse mondiali nel 2007–2009.', drop: 0.5, down: 17, up: 48 },
  { value: 'covid2020', label: 'Covid 2020', text: 'Calo di circa un terzo in un mese e recupero in circa 6 mesi, come nel marzo 2020.', drop: 0.33, down: 1, up: 6 },
  { value: 'inflazione2022', label: 'Inflazione 2022', text: 'Calo di circa il 18% in 9 mesi con recupero in circa 2 anni, come nel 2022 (azioni e obbligazioni giù insieme).', drop: 0.18, down: 9, up: 24 },
];

export interface ScenarioInput {
  start_cents: number;
  monthly_cents: number;
  years: number;
  ret: number;
  vol: number;
  shock?: Shock;
  runs?: number;
}

export interface ScenarioResult {
  months: number;
  p10: number[];
  p50: number[];
  p90: number[];
  invested: number[];
  /** probabilità di finire sotto quanto versato */
  loss_prob: number;
}

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(r: () => number): number {
  const u = Math.max(1e-12, r());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}

/** Fattore mensile della crisi: calo distribuito sui mesi di discesa, poi risalita fino al livello di partenza. */
function shockFactor(s: Shock | undefined, m: number): number {
  const sh = SHOCKS.find((x) => x.value === s);
  if (!sh || !sh.drop) return 1;
  const downF = Math.pow(1 - sh.drop, 1 / sh.down);
  const upF = Math.pow(1 / (1 - sh.drop), 1 / sh.up);
  if (m < sh.down) return downF;
  if (m < sh.down + sh.up) return upF;
  return 1;
}

export function simulate(inp: ScenarioInput): ScenarioResult {
  const months = Math.max(1, Math.round(inp.years * 12));
  const runs = inp.runs ?? 1500;
  // rendimento log mensile: media tale che il rendimento atteso annuo sia inp.ret
  const sm = inp.vol / Math.sqrt(12);
  const mu = Math.log(1 + inp.ret) / 12 - (sm * sm) / 2;
  const r = rng(1234567 + Math.round(inp.ret * 1e4) * 31 + Math.round(inp.vol * 1e4) * 17 + months);
  const paths: Float64Array[] = [];
  for (let k = 0; k < runs; k++) {
    const p = new Float64Array(months + 1);
    let v = inp.start_cents;
    p[0] = v;
    for (let m = 0; m < months; m++) {
      v = v * Math.exp(mu + sm * gauss(r)) * shockFactor(inp.shock, m) + inp.monthly_cents;
      p[m + 1] = v;
    }
    paths.push(p);
  }
  const q = (arr: number[], f: number) => arr[Math.min(arr.length - 1, Math.max(0, Math.floor(f * (arr.length - 1))))];
  const p10: number[] = [], p50: number[] = [], p90: number[] = [], invested: number[] = [];
  for (let m = 0; m <= months; m++) {
    const col = paths.map((p) => p[m]).sort((a, b) => a - b);
    p10.push(Math.round(q(col, 0.1)));
    p50.push(Math.round(q(col, 0.5)));
    p90.push(Math.round(q(col, 0.9)));
    invested.push(inp.start_cents + inp.monthly_cents * m);
  }
  const lastInv = invested[months];
  const loss = paths.filter((p) => p[months] < lastInv).length / runs;
  return { months, p10, p50, p90, invested, loss_prob: loss };
}

/** Ipotesi del portafoglio: media pesata per valore delle ipotesi dei singoli titoli. */
export function blendAssumption(parts: { asset_class: AssetClass; value_cents: number }[]): Assumption {
  const tot = parts.reduce((s, p) => s + Math.max(0, p.value_cents), 0);
  if (!tot) return ASSUMPTIONS.etf;
  let ret = 0, varSum = 0;
  for (const p of parts) {
    const w = Math.max(0, p.value_cents) / tot;
    const a = ASSUMPTIONS[p.asset_class] ?? ASSUMPTIONS.altro;
    ret += w * a.ret;
    varSum += w * a.vol; // prudente: volatilità sommata senza benefici di diversificazione
  }
  return { ret, vol: varSum };
}
