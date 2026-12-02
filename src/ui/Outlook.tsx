// Pannelli del cruscotto presi dal gestionale desktop e rifatti per Quadra:
// uscite in arrivo (7 giorni, 30 giorni, 12 mesi), saldo minimo previsto, interessi annui,
// curva della liquidità giorno per giorno e patrimonio netto nel tempo.
import { useState } from 'react';
import { Money, Segmented, useQuery } from './common';
import { LineChart } from './charts';
import { outlook } from '../domain/outlook';
import { netWorthHistory } from '../domain/history';
import { formatDate, todayIso } from '../domain/dates';
import { formatCents } from '../domain/money';
import { useScopeValue } from './Business';
import { useSelectedAccounts } from './Selection';

export function OutlookKpis({ onOpenPlan }: { onOpenPlan: () => void }) {
  const sc = useScopeValue();
  const sel = useSelectedAccounts();
  const o = useQuery((db) => outlook(db, todayIso(), sc, 365, sel), [sc, sel?.join()]);
  if (!o.items.length && !o.interest_year_cents) return null;
  return (
      <div className="kpis k4">
        <div className="kpi">
          <span className="kpi-label">Uscite 7 giorni</span>
          <span className="kpi-value"><Money cents={-o.out7_cents} /></span>
        </div>
        <div className="kpi">
          <span className="kpi-label">Uscite 30 giorni</span>
          <span className="kpi-value"><Money cents={-o.out30_cents} /></span>
        </div>
        <div className="kpi">
          <span className="kpi-label">Uscite 12 mesi</span>
          <span className="kpi-value"><Money cents={-o.out365_cents} /></span>
          {o.in365_cents > 0 && <span className="kpi-sub">entrate note {formatCents(o.in365_cents)}</span>}
        </div>
        <div className="kpi">
          <span className="kpi-label">Saldo minimo 30 giorni</span>
          <span className={`kpi-value ${o.min30.cents < 0 ? 'neg' : ''}`}><Money cents={o.min30.cents} /></span>
          <span className="kpi-sub">il {formatDate(o.min30.date)}</span>
        </div>
        {o.overdue_count > 0 && (
          <button className="kpi" onClick={onOpenPlan} style={{ textAlign: 'left', cursor: 'pointer' }}>
            <span className="kpi-label">Scadute da segnare</span>
            <span className="kpi-value neg"><Money cents={o.overdue_cents} /></span>
            <span className="kpi-sub">{o.overdue_count} {o.overdue_count === 1 ? 'voce' : 'voci'} · contate come da pagare oggi</span>
          </button>
        )}
        {o.interest_year_cents > 0 && (
          <div className="kpi">
            <span className="kpi-label">Interessi annui stimati</span>
            <span className="kpi-value"><Money cents={-o.interest_year_cents} /></span>
            <span className="kpi-sub">su finanziamenti e fidi usati</span>
          </div>
        )}
      </div>
  );
}

export function LiquidityCard() {
  const sc = useScopeValue();
  const sel = useSelectedAccounts();
  const o = useQuery((db) => outlook(db, todayIso(), sc, 365, sel), [sc, sel?.join()]);
  const [range, setRange] = useState<90 | 365>(90);
  if (!o.items.length) return null;
  const points = o.curve.slice(0, range + 1);
  return (
      <div className="card">
        <div className="page-head">
          <h2>Liquidità prevista</h2>
          <Segmented<90 | 365> label="Periodo" value={range} onChange={setRange} options={[{ value: 90, label: '3 mesi' }, { value: 365, label: '12 mesi' }]} />
        </div>
        <LineChart
          points={points}
          label="Liquidità prevista giorno per giorno"
          render={(p, first, last) => (
            <>
              <span className="line-value"><Money cents={(p ?? last).y} /></span>
              <span className="muted small"> {p ? `il ${formatDate(p.x)}` : `tra ${range === 90 ? '3 mesi' : '12 mesi'} (oggi ${formatCents(first.y)})`}</span>
            </>
          )}
        />
        {o.first_negative && o.first_negative <= points.at(-1)!.x ? (
          <p className="error small">Con le sole uscite note la liquidità va sotto zero il {formatDate(o.first_negative)}.</p>
        ) : null}
        <p className="panel-note">Solo entrate e uscite già note: scadenze (ripetute per tutto il periodo), rate, fatture aperte, F24 e IMU. Per l&rsquo;andamento medio di stipendi e spese guarda Piano › Previsione.</p>
      </div>
  );
}

export function NetWorthHistory() {
  const sc = useScopeValue();
  const sel = useSelectedAccounts();
  const [months, setMonths] = useState<12 | 36>(12);
  const h = useQuery((db) => netWorthHistory(db, months, todayIso(), sc, sel), [months, sc, sel?.join()]);
  if (h.length < 2) return null;
  const points = h.map((p) => ({ x: p.date, y: p.net_cents }));
  return (
    <div className="card">
      <div className="page-head">
        <h2>Patrimonio netto nel tempo</h2>
        <Segmented<12 | 36> label="Periodo" value={months} onChange={setMonths} options={[{ value: 12, label: '1 anno' }, { value: 36, label: '3 anni' }]} />
      </div>
      <LineChart
        points={points}
        label="Patrimonio netto a fine mese"
        render={(p, first, last) => {
          const cur = p ?? last;
          const row = h.find((x) => x.date === cur.x)!;
          const delta = last.y - first.y;
          return (
            <>
              <span className="line-value"><Money cents={cur.y} /></span>
              <span className="muted small">
                {p ? ` al ${formatDate(p.x)} · liquidità ${formatCents(row.liquidity_cents)}, investimenti ${formatCents(row.investments_cents)}, debiti ${formatCents(row.debts_cents)}` : ` · ${delta >= 0 ? '+' : ''}${formatCents(delta)} dal ${formatDate(first.x)}`}
              </span>
            </>
          );
        }}
      />
      <p className="panel-note">Ricostruito a fine mese da saldi dei conti, valori degli investimenti e piani dei finanziamenti. Prestiti tra persone e salvadanai contano solo nel valore di oggi.</p>
    </div>
  );
}
