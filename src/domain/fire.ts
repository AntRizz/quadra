// Calcolatori: indipendenza finanziaria (FIRE) e piano di accumulo (PAC).
// Tutto in termini reali: il rendimento da indicare è quello al netto dell'inflazione, così i risultati
// sono in euro di oggi. Le tasse sui rendimenti non sono simulate: conviene indicare un rendimento già netto.

export interface FireInput {
  annual_expenses_cents: number; // spese annue che vuoi coprire con il patrimonio
  invested_cents: number; // patrimonio già investito o investibile
  monthly_saving_cents: number; // quanto aggiungi ogni mese
  real_return: number; // rendimento annuo reale atteso, es. 0.04
  withdrawal_rate: number; // prelievo annuo sostenibile, es. 0.035 (la "regola del 4%" è nata sui dati USA)
}

export interface FireResult {
  target_cents: number; // patrimonio che serve
  progress: number; // 0..1
  months: number | null; // mesi per arrivarci (null = non ci arrivi entro 100 anni)
  path: { month: number; value_cents: number }[]; // un punto all'anno
  coast_cents: number; // quanto basterebbe oggi per arrivarci senza più versare entro 'coast_years'
  coast_years: number;
}

export function fire(i: FireInput, coastYears = 20): FireResult {
  const target = i.withdrawal_rate > 0 ? Math.round(i.annual_expenses_cents / i.withdrawal_rate) : Infinity;
  const r = Math.pow(1 + i.real_return, 1 / 12) - 1;
  let v = i.invested_cents;
  let months: number | null = v >= target ? 0 : null;
  const path = [{ month: 0, value_cents: Math.round(v) }];
  for (let m = 1; m <= 1200 && months == null; m++) {
    v = v * (1 + r) + i.monthly_saving_cents;
    if (m % 12 === 0) path.push({ month: m, value_cents: Math.round(v) });
    if (v >= target) months = m;
  }
  if (months != null && months % 12 !== 0) path.push({ month: months, value_cents: Math.round(v) });
  const coast = Number.isFinite(target) ? Math.round(target / Math.pow(1 + i.real_return, coastYears)) : 0;
  return {
    target_cents: Number.isFinite(target) ? target : 0,
    progress: Number.isFinite(target) && target > 0 ? Math.min(1, i.invested_cents / target) : 0,
    months,
    path,
    coast_cents: coast,
    coast_years: coastYears,
  };
}

export interface PacInput {
  initial_cents: number;
  amount_cents: number; // versamento per rata
  every_months: number; // 1 mensile, 3 trimestrale…
  years: number;
  annual_return: number; // es. 0.05
}

export interface PacResult {
  paid_cents: number;
  value_cents: number;
  gain_cents: number;
  path: { year: number; paid_cents: number; value_cents: number }[];
}

/** Versamenti a inizio periodo, capitalizzazione mensile composta. */
export function simulatePac(p: PacInput): PacResult {
  const r = Math.pow(1 + p.annual_return, 1 / 12) - 1;
  const step = Math.max(1, Math.round(p.every_months));
  let v = p.initial_cents;
  let paid = p.initial_cents;
  const path = [{ year: 0, paid_cents: paid, value_cents: v }];
  for (let m = 0; m < Math.round(p.years * 12); m++) {
    if (m % step === 0) {
      v += p.amount_cents;
      paid += p.amount_cents;
    }
    v *= 1 + r;
    if ((m + 1) % 12 === 0) path.push({ year: (m + 1) / 12, paid_cents: paid, value_cents: Math.round(v) });
  }
  return { paid_cents: paid, value_cents: Math.round(v), gain_cents: Math.round(v) - paid, path };
}
