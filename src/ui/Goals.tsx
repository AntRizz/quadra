// Obiettivi con quota mensile e "Ti restano da spendere" (idee di Pennii, rifatte per Quadra).
import { useState } from 'react';
import { Field, Help, Money, Segmented, Sheet, centsToInput, inputToCents, useApp, useQuery } from './common';
import { LineChart } from './charts';
import * as plan from '../domain/planRepo';
import { expectedMonthlyIncome, goalPlans, goalProjection, incomePlan, leftToSpend, setIncomePlan, type GoalPlan, type IncomePlan } from '../domain/month';
import { formatDate, formatMonth, todayIso } from '../domain/dates';
import { formatCents } from './privacy';
import { CatIcon } from './icons';

/** Quanto resta da spendere fino a fine mese, tolte spese fatte, scadenze in arrivo e quote degli obiettivi. */
export function LeftToSpendCard({ accounts }: { accounts: number[] | null }) {
  const l = useQuery((db) => leftToSpend(db, todayIso(), accounts), [accounts?.join()]);
  const [editing, setEditing] = useState(false);
  const hasPlan = useQuery((db) => incomePlan(db) != null);
  const sheet = editing && <IncomeSheet onClose={() => setEditing(false)} />;
  // senza entrate (né arrivate né attese) il conto verrebbe sempre in negativo: si invita a scriverle
  if (!l.income_cents) {
    return (
      <div className="card left-card empty-income">
        <span className="kpi-label">Ti restano da spendere · {formatMonth(l.month)}</span>
        <p className="muted small">
          {accounts?.length ? 'Su questi conti non sono ancora arrivate entrate questo mese.' : 'Quanto ti entra di solito al mese? Scrivilo e Quadra ti dice ogni giorno quanto puoi ancora spendere.'}
          {l.spent_cents > 0 && <> Finora hai speso {formatCents(l.spent_cents)}.</>}
        </p>
        {!accounts?.length && <button className="btn small primary" onClick={() => setEditing(true)}>Imposta l’entrata del mese</button>}
        {sheet}
      </div>
    );
  }
  const used = l.income_cents > 0 ? Math.min(1, (l.spent_cents + l.bills_cents + l.goals_cents) / l.income_cents) : 1;
  const spentW = l.income_cents ? (l.spent_cents / l.income_cents) * 100 : 0;
  const billsW = l.income_cents ? (l.bills_cents / l.income_cents) * 100 : 0;
  const goalsW = l.income_cents ? (l.goals_cents / l.income_cents) * 100 : 0;
  return (
    <div className={`card left-card ${l.left_cents < 0 ? 'over' : ''}`}>
      <div className="left-head">
        <span className="kpi-label">Ti restano da spendere · {formatMonth(l.month)}
          <Help text={`Entrate del mese ${formatCents(l.income_cents)}${l.income_expected ? ' (quella attesa: non è ancora arrivata tutta)' : ''} − spese fatte ${formatCents(l.spent_cents)} − scadenze e rate fino a fine mese ${formatCents(l.bills_cents)} − quote degli obiettivi ancora da mettere da parte ${formatCents(l.goals_cents)}.`} />
        </span>
        <span className="left-days">{l.days_left} {l.days_left === 1 ? 'giorno' : 'giorni'}</span>
      </div>
      <div className="left-value"><Money cents={l.left_cents} /> <span className="muted small">di {formatCents(l.income_cents)}</span></div>
      <div className="left-bar" aria-hidden="true">
        <span className="spent" style={{ width: `${Math.min(100, spentW)}%` }} />
        <span className="bills" style={{ width: `${Math.min(100 - Math.min(100, spentW), billsW)}%` }} />
        <span className="goals" style={{ width: `${Math.max(0, Math.min(100 - spentW - billsW, goalsW))}%` }} />
      </div>
      <div className="nw-bar-legend">
        <span><i style={{ background: 'var(--s2)' }} />Spese {formatCents(l.spent_cents)}</span>
        {l.bills_cents > 0 && <span><i style={{ background: 'var(--s4)' }} />Da pagare {formatCents(l.bills_cents)}</span>}
        {l.goals_cents > 0 && <span><i style={{ background: 'var(--s1)' }} />Obiettivi {formatCents(l.goals_cents)}</span>}
      </div>
      {l.left_cents > 0 && used < 1 && <p className="left-per-day">circa <b>{formatCents(l.per_day_cents)}</b> al giorno</p>}
      {!accounts?.length && <button className="link small" onClick={() => setEditing(true)}>Entrata attesa: {hasPlan ? 'modifica' : 'imposta'}</button>}
      {sheet}
    </div>
  );
}

/** Entrata attesa del mese (la stessa della configurazione guidata), modificabile quando si vuole. */
export function IncomeSheet({ onClose }: { onClose: () => void }) {
  const { db, toast } = useApp();
  const cur = useQuery((d) => incomePlan(d));
  const [freq, setFreq] = useState<IncomePlan['freq']>(cur?.freq ?? 'mensile');
  const [amount, setAmount] = useState(cur ? centsToInput(cur.amount_cents) : '');
  const [day, setDay] = useState(String(cur?.day ?? 27));
  const [error, setError] = useState<string | null>(null);
  const cents = amount.trim() ? inputToCents(amount) : 0;
  function save() {
    if (cents == null || cents < 0) return setError('Importo non valido (es. 1.800).');
    const d = Math.round(Number(day));
    if (freq === 'mensile' && cents > 0 && !(d >= 1 && d <= 31)) return setError('Giorno del mese da 1 a 31.');
    const p: IncomePlan | null = cents > 0 ? { amount_cents: cents, freq, day: freq === 'mensile' ? d : null } : null;
    setIncomePlan(db, p);
    toast(p ? `Entrata attesa: ${formatCents(expectedMonthlyIncome(p))} al mese.` : 'Entrata attesa tolta.');
    onClose();
  }
  return (
    <Sheet title="Entrata del mese" onClose={onClose}>
      <Field label="Come arriva" group>
        <Segmented label="Frequenza" value={freq} onChange={setFreq} options={[{ value: 'mensile', label: 'Ogni mese' }, { value: 'quindicinale', label: '2 settimane' }, { value: 'settimanale', label: 'Settimana' }, { value: 'irregolare', label: 'Irregolare' }]} />
      </Field>
      <Field label={freq === 'irregolare' ? 'In media al mese (€)' : 'Quanto arriva ogni volta (€)'}>
        <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="es. 1.800" />
      </Field>
      {freq === 'mensile' && <Field label="Il giorno del mese"><input inputMode="numeric" value={day} onChange={(e) => setDay(e.target.value.replace(/\D/g, '').slice(0, 2))} /></Field>}
      <p className="muted small">Serve per «Ti restano da spendere»: finché lo stipendio non arriva, Quadra conta quello atteso. Lascia vuoto per toglierla.</p>
      {error && <p className="error">{error}</p>}
      <div className="modal-actions"><button className="btn primary" onClick={save}>Salva</button></div>
    </Sheet>
  );
}

/** Obiettivi in breve, per la panoramica: avanzamento e quando ci arrivi. */
export function GoalsMini({ onOpen }: { onOpen: () => void }) {
  const goals = useQuery((db) => {
    const plans = goalPlans(db);
    return plan.listGoals(db).map((g) => ({ g, pr: goalProjection(g, plans[g.id] ?? null) }));
  });
  if (!goals.length) return null;
  return (
    <div className="card">
      <div className="page-head"><h2>Obiettivi</h2><button className="btn small ghost" onClick={onOpen}>Tutti ›</button></div>
      <ul className="goal-mini">
        {goals.slice(0, 4).map(({ g, pr }) => {
          const p = g.target_cents ? Math.min(1, g.saved_cents / g.target_cents) : 0;
          return (
            <li key={g.id}>
              <div className="goal-mini-top">
                <span><CatIcon name={g.name} size={15} />{g.name}</span>
                <span className="muted small">{formatCents(g.saved_cents)} / {formatCents(g.target_cents)}</span>
              </div>
              <div className="meter"><div className="meter-fill good" style={{ width: `${Math.round(p * 100)}%` }} /></div>
              <div className="row-sub">{goalLine(g, pr)}</div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function goalLine(g: plan.Goal, pr: ReturnType<typeof goalProjection>): string {
  if (g.saved_cents >= g.target_cents) return 'Raggiunto';
  const parts: string[] = [];
  if (pr.plan) parts.push(`${formatCents(pr.plan.monthly_cents)} al mese il giorno ${pr.plan.day}`);
  if (pr.eta) parts.push(`ci arrivi a ${formatMonth(pr.eta.slice(0, 7))}`);
  if (pr.late_months != null && pr.late_months > 0) parts.push(`${pr.late_months} ${pr.late_months === 1 ? 'mese' : 'mesi'} dopo la data scelta`);
  if (!pr.plan && pr.needed_cents) parts.push(`servono ${formatCents(pr.needed_cents)} al mese`);
  return parts.join(' · ') || 'Nessuna quota mensile';
}

/** Campi della quota mensile nell'editor dell'obiettivo, con il grafico piano e data scelta. */
export function GoalPlanFields({ goal, monthly, day, onMonthly, onDay, target, date }: {
  goal: plan.Goal | null;
  monthly: string;
  day: number;
  onMonthly: (v: string) => void;
  onDay: (d: number) => void;
  target: number | null;
  date: string;
}) {
  const m = inputToCents(monthly);
  const g: plan.Goal = { id: goal?.id ?? 0, name: goal?.name ?? '', target_cents: target ?? 0, target_date: date || null, archived: 0, saved_cents: goal?.saved_cents ?? 0, scope: goal?.scope ?? 'casa' };
  const p: GoalPlan | null = m && m > 0 ? { monthly_cents: m, day, since: todayIso().slice(0, 7) } : null;
  const pr = target ? goalProjection(g, p) : null;
  return (
    <>
      <div className="grid2">
        <Field label="Ogni mese metto da parte (€)"><input inputMode="decimal" value={monthly} onChange={(e) => onMonthly(e.target.value)} placeholder={pr?.needed_cents ? centsToInput(pr.needed_cents) : 'es. 100'} /></Field>
        <Field label="Il giorno" group>
          <div className="chip-row day-row">
            {[1, 5, 10, 15, 20, 27].map((d) => (
              <button key={d} type="button" className={`chip-opt ${day === d ? 'on' : ''}`} onClick={() => onDay(d)}>{d}</button>
            ))}
          </div>
        </Field>
      </div>
      {pr && pr.path.length > 1 && (p || pr.needed_cents) ? (
        <LineChart
          points={pr.path.map((x) => ({ x: x.date, y: x.plan }))}
          label="Obiettivo nel tempo"
          extras={{ plan: pr.path.map((x) => x.needed), planLabel: g.target_date ? `per il ${formatDate(g.target_date)}` : undefined, threshold: { y: g.target_cents, label: formatCents(g.target_cents) } }}
          render={(hp, _f, last) => (
            <>
              <span className="line-value">{formatCents((hp ?? last).y)}</span>
              <span className="muted small"> {hp ? formatDate(hp.x) : pr.eta ? `con questa quota ci arrivi a ${formatMonth(pr.eta.slice(0, 7))}` : 'scrivi una quota'}</span>
            </>
          )}
        />
      ) : null}
      {pr && pr.late_months != null && pr.late_months > 0 && pr.needed_cents ? (
        <p className="warn small">Con questa quota arrivi {pr.late_months} {pr.late_months === 1 ? 'mese' : 'mesi'} dopo. Per la data scelta servono {formatCents(pr.needed_cents)} al mese.</p>
      ) : null}
    </>
  );
}
