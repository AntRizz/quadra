import { ScopeMonthCard } from './Ambiti';
import { Suspense, lazy, useState } from 'react';
import { AccountDot, Empty, Money, Segmented, useApp, useQuery } from './common';
import { PaceCard } from './Pace';
import { LiquidityCard, NetWorthHistory, OutlookKpis } from './Outlook';
// statistiche e grafici: caricati alla prima apertura
const StatsPage = lazy(() => import('./Stats').then((m) => ({ default: m.StatsPage })));
import { buildDashboard, type MonthFlow, type CategorySpend } from '../domain/reports';
import { formatMonth } from '../domain/dates';
import { formatCents } from '../domain/money';
import type { GoOpts, Tab } from './App';
import { alerts, netWorth } from '../domain/planRepo';
import { useScopeValue } from './Business';
import { todayIso } from '../domain/dates';

type View = 'home' | 'stat';
const VKEY = 'quadra-dash-view';
function loadView(): View {
  try { return localStorage.getItem(VKEY) === 'stat' ? 'stat' : 'home'; } catch { return 'home'; }
}
function ViewSwitch({ view, onChange }: { view: View; onChange: (v: View) => void }) {
  return (
    <div className="view-switch">
      <Segmented
        label="Vista"
        value={view}
        onChange={(v) => { onChange(v); try { localStorage.setItem(VKEY, v); } catch { /* comodità */ } window.scrollTo(0, 0); }}
        options={[{ value: 'home', label: 'Panoramica' }, { value: 'stat', label: '📊 Statistiche' }]}
      />
    </div>
  );
}

export function Dashboard({ go }: { go: (t: Tab, opts?: GoOpts) => void }) {
  const sc = useScopeValue();
  const d = useQuery((db) => buildDashboard(db, todayIso(), sc), [sc]);
  const nw = useQuery((db) => netWorth(db, todayIso(), sc), [sc]);
  const al = useQuery((db) => alerts(db).filter((a) => !sc || !a.scope || a.scope === sc), [sc]);
  const cur = d.months.at(-1)!;
  const { session } = useApp();
  // nei dati di esempio non c'è niente da salvare
  const backupOld = !session.ephemeral && (d.lastBackupDays == null || d.lastBackupDays >= 7);
  const [view, setView] = useState<View>(loadView);

  const anyAccount = useQuery((db) => (db.get<{ n: number }>('SELECT COUNT(*) AS n FROM accounts')?.n ?? 0) > 0);
  if (!anyAccount) {
    return (
      <section className="page">
        <h1>Benvenuto</h1>
        <div className="card">
          <p>Quadra si prepara in tre passi, tutti modificabili dopo.</p>
          <ol className="steps">
            <li>
              <b>I tuoi conti.</b> Banca, carte, contanti: per ognuno il saldo di partenza.
              <div><button className="btn primary small" onClick={() => go('conti')}>Aggiungi un conto</button></div>
            </li>
            <li>
              <b>I movimenti.</b> Scarica l&rsquo;estratto conto dall&rsquo;app o dal sito della banca (CSV, Excel, CAMT, MT940, OFX) e importalo: Quadra riconosce le colonne e propone le categorie.
              <div><button className="btn small" onClick={() => go('importa')}>Importa un file</button></div>
            </li>
            <li>
              <b>Hai una partita IVA?</b> Agricola o no, imposta l&rsquo;impresa per tenere separati i soldi e avere IVA, tasse e scadenze. Se non ce l&rsquo;hai, salta: la parte Impresa resta nascosta.
              <div><button className="btn small" onClick={() => go('altro', { moreView: 'impresa' })}>Imposta l&rsquo;impresa</button></div>
            </li>
          </ol>
        </div>
      </section>
    );
  }

  if (view === 'stat') {
    return (
      <section className="page">
        <ViewSwitch view={view} onChange={setView} />
        <Suspense fallback={<p className="muted center">Caricamento…</p>}><StatsPage /></Suspense>
      </section>
    );
  }

  return (
    <section className="page">
      <ViewSwitch view={view} onChange={setView} />
      {backupOld && (
        <button className="banner" onClick={() => go('altro', { moreView: 'backup' })}>
          {d.lastBackupDays == null ? 'Non hai ancora fatto un backup.' : `Ultimo backup ${d.lastBackupDays} giorni fa.`} Salvalo ora →
        </button>
      )}
      <ScopeMonthCard />
      {al.length > 0 && (
        <div className="card alerts">
          <h2>Avvisi</h2>
          <ul className="list">
            {al.map((a, i) => (
              <li key={i}>
                <button className={`row alert ${a.level}`} onClick={() => go(a.target)}>
                  <span className={`lamp small ${a.level === 'info' ? 'verde' : a.level}`} aria-hidden="true" />
                  <div><div className="row-title wrap">{a.text}</div></div>›
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="networth card">
        <span className="kpi-label">Patrimonio netto{sc ? (sc === 'casa' ? ' · Casa' : ' · Impresa') : ''}</span>
        <span className="nw-value"><Money cents={nw.net_cents} /></span>
        <span className="row-sub">
          Liquidità {formatCents(nw.liquidity_cents)} + investimenti {formatCents(nw.investments_cents)}{nw.vouchers_cents ? ` + buoni e welfare ${formatCents(nw.vouchers_cents)}` : ''}{nw.pension_cents ? ` + fondo pensione ${formatCents(nw.pension_cents)} (vincolato)` : ''}{nw.credits_cents ? ` + crediti verso persone ${formatCents(nw.credits_cents)}` : ''} − debiti {formatCents(nw.debts_cents)}
          {nw.goals_cents ? ` · nei salvadanai ${formatCents(nw.goals_cents)}` : ''}
        </span>
      </div>

      <div className="kpis">
        <div className="kpi">
          <span className="kpi-label">Liquidità</span>
          <span className="kpi-value"><Money cents={d.liquidity_cents} /></span>
        </div>
        <div className="kpi">
          <span className="kpi-label">Investimenti</span>
          <span className="kpi-value"><Money cents={d.investments_cents} /></span>
        </div>
        <div className="kpi">
          <span className="kpi-label">Entrate {formatMonth(cur.month)}</span>
          <span className="kpi-value"><Money cents={cur.income_cents} /></span>
          {cur.ext_in_cents > 0 && <span className="kpi-sub">+ {formatCents(cur.ext_in_cents)} ricariche dai tuoi conti</span>}
        </div>
        <div className="kpi">
          <span className="kpi-label">Uscite {formatMonth(cur.month)}</span>
          <span className="kpi-value"><Money cents={-cur.expense_cents} /></span>
          {cur.ext_out_cents > 0 && <span className="kpi-sub">+ {formatCents(cur.ext_out_cents)} verso i tuoi conti</span>}
        </div>
      </div>

      <OutlookKpis onOpenPlan={() => go('piano')} />

      {d.uncategorized > 0 && (
        <button className="banner soft" onClick={() => go('movimenti', { uncategorized: true })}>
          {d.uncategorized} movimenti da categorizzare →
        </button>
      )}

      <div className="desk-cols">
        <LiquidityCard />
        <NetWorthHistory />
      </div>

      <div className="desk-cols">
        <PaceCard />
        <div className="card">
          <h2>Entrate e uscite, ultimi 6 mesi</h2>
          <FlowChart months={d.months} />
        </div>
      </div>

      <div className="desk-cols">
        <div className="card">
          <h2>Dove vanno i soldi in {formatMonth(d.currentMonth)}</h2>
          {d.topCategories.length ? <SpendBars items={d.topCategories} /> : <Empty>Nessuna spesa questo mese.</Empty>}
        </div>
      <div className="card">
        <h2>Conti</h2>
        <ul className="list">
          {d.accounts.map((a) => (
            <li key={a.id} className="row">
              <div>
                <div className="row-title"><AccountDot color={a.color} />{a.name}</div>
                <div className="row-sub">{a.note || a.institution || a.kind}{a.last_date ? ` · ultimo movimento ${a.last_date.split('-').reverse().join('/')}` : ''}</div>
              </div>
              <Money cents={a.balance_cents} currency={a.currency} />
            </li>
          ))}
        </ul>
      </div>
      </div>
    </section>
  );
}

function FlowChart({ months }: { months: MonthFlow[] }) {
  const max = Math.max(1, ...months.flatMap((m) => [m.income_cents + m.ext_in_cents, m.expense_cents + m.ext_out_cents]));
  const hasExt = months.some((m) => m.ext_in_cents || m.ext_out_cents);
  const W = 340, H = 160, base = 130, colW = W / months.length, bw = Math.min(18, colW / 3);
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Entrate e uscite per mese">
        <line x1="0" x2={W} y1={base} y2={base} className="axis" />
        {months.map((m, i) => {
          const cx = colW * i + colW / 2;
          const hi = (m.income_cents / max) * 110;
          const he = (m.expense_cents / max) * 110;
          const hxi = (m.ext_in_cents / max) * 110;
          const hxo = (m.ext_out_cents / max) * 110;
          return (
            <g key={m.month}>
              {hxi > 0 && (
                <rect x={cx - bw - 1} y={base - hi - hxi} width={bw} height={hxi} rx="3" className="bar-in ext">
                  <title>{`Ricariche dai tuoi conti ${formatMonth(m.month)}: ${formatCents(m.ext_in_cents)}`}</title>
                </rect>
              )}
              {hxo > 0 && (
                <rect x={cx + 1} y={base - he - hxo} width={bw} height={hxo} rx="3" className="bar-out ext">
                  <title>{`Verso i tuoi conti ${formatMonth(m.month)}: ${formatCents(m.ext_out_cents)}`}</title>
                </rect>
              )}
              <rect x={cx - bw - 1} y={base - hi} width={bw} height={hi} rx="3" className="bar-in">
                <title>{`Entrate ${formatMonth(m.month)}: ${formatCents(m.income_cents)}`}</title>
              </rect>
              <rect x={cx + 1} y={base - he} width={bw} height={he} rx="3" className="bar-out">
                <title>{`Uscite ${formatMonth(m.month)}: ${formatCents(m.expense_cents)}`}</title>
              </rect>
              <text x={cx} y={base + 18} textAnchor="middle" className="tick">{formatMonth(m.month)}</text>
            </g>
          );
        })}
      </svg>
      <figcaption className="legend">
        <span><i className="dot in" /> Entrate</span>
        <span><i className="dot out" /> Uscite</span>
        {hasExt ? <span><i className="dot ext" /> Da/verso tuoi conti fuori dall&rsquo;app</span> : <span className="muted">Giroconti esclusi</span>}
      </figcaption>
    </figure>
  );
}

function SpendBars({ items }: { items: CategorySpend[] }) {
  const max = Math.max(...items.map((i) => i.cents));
  return (
    <ul className="hbars">
      {items.slice(0, 8).map((i) => (
        <li key={i.category_id ?? 'none'}>
          <div className="hbar-top">
            <span className={i.category_id == null ? 'muted' : ''}>{i.label}</span>
            <Money cents={i.cents} />
          </div>
          <div className="hbar-track"><div className={`hbar ${i.category_id == null ? 'none' : ''}`} style={{ width: `${(i.cents / max) * 100}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}
