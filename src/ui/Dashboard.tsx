import { Suspense, lazy, useState } from 'react';
import { AccountDot, Empty, Money, Segmented, useApp, useQuery } from './common';
import { PaceCard } from './Pace';
import { LiquidityCard, NetWorthHistory, OutlookKpis } from './Outlook';
// statistiche e grafici: caricati alla prima apertura
const StatsPage = lazy(() => import('./Stats').then((m) => ({ default: m.StatsPage })));
import { buildDashboard, type MonthFlow, type CategorySpend } from '../domain/reports';
import { formatMonth } from '../domain/dates';
import { formatCents, maskText } from './privacy';
import { compactEuro } from './charts';
import type { GoOpts, Tab } from './App';
import { alerts, netWorth } from '../domain/planRepo';
import { AccountStrip, useSelectedAccounts } from './Selection';
import { Help, Sheet, Toggle } from './common';
import { CatIcon } from './icons';
import { GoalsMini } from './Goals';
import { AvailableCard } from './Available';
import { Onboarding } from './Onboarding';
import { useEffect } from 'react';
import { applyGoalPlans } from '../domain/month';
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
  const sel = useSelectedAccounts();
  const selKey = sel?.join() ?? '';
  const d = useQuery((db) => buildDashboard(db, todayIso(), null, sel), [selKey]);
  const nw = useQuery((db) => netWorth(db, todayIso(), null, sel), [selKey]);
  const { db } = useApp();
  // quote mensili degli obiettivi maturate: si accantonano all'apertura
  useEffect(() => { applyGoalPlans(db); }, [db]);
  const [layout, setLayout] = useState<Card[]>(() => loadLayout(db));
  const [custom, setCustom] = useState(false);
  const al = useQuery((db) => alerts(db));
  const cur = d.months.at(-1)!;
  const { session } = useApp();
  // nei dati di esempio non c'è niente da salvare
  const backupOld = !session.ephemeral && (d.lastBackupDays == null || d.lastBackupDays >= 7);
  const [view, setView] = useState<View>(loadView);
  // nelle Statistiche il + in basso coprirebbe i grafici: lì non serve
  useEffect(() => {
    document.documentElement.classList.toggle('no-fab', view === 'stat');
    return () => document.documentElement.classList.remove('no-fab');
  }, [view]);
  const recoveryAck = useQuery((db) => db.getMeta('recovery_ack'));

  const anyAccount = useQuery((db) => (db.get<{ n: number }>('SELECT COUNT(*) AS n FROM accounts')?.n ?? 0) > 0);
  if (!anyAccount) return <Onboarding go={go} />;

  if (view === 'stat') {
    return (
      <section className="page">
        <ViewSwitch view={view} onChange={setView} />
        <AccountStrip />
        <Suspense fallback={<p className="muted center">Caricamento…</p>}><StatsPage /></Suspense>
      </section>
    );
  }

  return (
    <section className="page">
      <ViewSwitch view={view} onChange={setView} />
      <AccountStrip />
      {backupOld && (
        <button className="banner" onClick={() => go('altro', { moreView: 'backup' })}>
          {d.lastBackupDays == null ? 'Non hai ancora fatto un backup.' : `Ultimo backup ${d.lastBackupDays} giorni fa.`} Salvalo ora →
        </button>
      )}
      {!session.ephemeral && !recoveryAck && (
        <button className="banner" onClick={() => go('altro', { moreView: 'backup' })}>Salva il codice di recupero del PIN →</button>
      )}
      {d.uncategorized > 0 && !sel && (
        <button className="banner soft" onClick={() => go('movimenti', { uncategorized: true })}>
          {d.uncategorized} movimenti da categorizzare →
        </button>
      )}
      {layout.filter((c) => c.on).map((c) => <div key={c.id} className="dash-slot">{renderCard(c.id)}</div>)}
      <div className="center"><button className="btn small ghost" onClick={() => setCustom(true)}>Personalizza la panoramica</button></div>
      {custom && <LayoutSheet layout={layout} onChange={(l) => { setLayout(l); saveLayout(db, l); }} onClose={() => setCustom(false)} />}
    </section>
  );

  function renderCard(id: CardId) {
    switch (id) {
      case 'restano':
        return <AvailableCard accounts={sel} onSubs={() => go('piano', { planView: 'abbonamenti' })} />;
      case 'avvisi':
        return al.length > 0 ? (
          <div className="card alerts">
            <h2>Avvisi</h2>
            <ul className="list">
              {al.map((a, i) => (
                <li key={i}>
                  <button className={`row alert ${a.level}`} onClick={() => go(a.target)}>
                    <span className={`lamp small ${a.level === 'info' ? 'verde' : a.level}`} aria-hidden="true" />
                    <div><div className="row-title wrap">{maskText(a.text)}</div></div>›
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null;
      case 'patrimonio':
        return (
          <div className="networth card">
            <span className="kpi-label">Patrimonio netto{sel ? ' · conti scelti' : ''}
              <Help text={`Liquidità ${formatCents(nw.liquidity_cents)}${nw.savings_cents ? ` + conti deposito ${formatCents(nw.savings_cents)}` : ''} + investimenti ${formatCents(nw.investments_cents)}${nw.vouchers_cents ? ` + buoni e welfare ${formatCents(nw.vouchers_cents)}` : ''}${nw.pension_cents ? ` + fondo pensione ${formatCents(nw.pension_cents)} (vincolato)` : ''}${nw.credits_cents ? ` + crediti verso persone ${formatCents(nw.credits_cents)}` : ''} − debiti ${formatCents(nw.debts_cents)}${nw.goals_cents ? `. Nei salvadanai: ${formatCents(nw.goals_cents)}.` : '.'}${sel ? ' Con dei conti scelti contano solo quei conti e i finanziamenti collegati.' : ''}`} />
            </span>
            <span className="nw-value"><Money cents={nw.net_cents} /></span>
            <NetWorthBar nw={nw} />
          </div>
        );
      case 'kpi':
        return (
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
              {cur.ext_in_cents > 0 && <span className="kpi-sub">+ {formatCents(cur.ext_in_cents)} da altri tuoi conti</span>}
            </div>
            <div className="kpi">
              <span className="kpi-label">Uscite {formatMonth(cur.month)}</span>
              <span className="kpi-value"><Money cents={-cur.expense_cents} /></span>
              {cur.ext_out_cents > 0 && <span className="kpi-sub">+ {formatCents(cur.ext_out_cents)} verso altri tuoi conti</span>}
            </div>
          </div>
        );
      case 'previsioni':
        return <OutlookKpis onOpenPlan={() => go('piano')} />;
      case 'obiettivi':
        return <GoalsMini onOpen={() => go('piano')} />;
      case 'liquidita':
        return <LiquidityCard />;
      case 'storico':
        return <NetWorthHistory />;
      case 'ritmo':
        return <PaceCard />;
      case 'flussi':
        return (
          <div className="card">
            <h2>Entrate e uscite, ultimi 6 mesi</h2>
            <FlowChart months={d.months} />
          </div>
        );
      case 'categorie':
        return (
          <div className="card">
            <h2>Dove vanno i soldi in {formatMonth(d.currentMonth)}</h2>
            {d.topCategories.length ? <SpendBars items={d.topCategories} /> : <Empty>Nessuna spesa questo mese.</Empty>}
          </div>
        );
      case 'conti':
        return (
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
        );
    }
  }
}

// ---------- Panoramica a riquadri: accendi, spegni, riordina ----------

type CardId = 'restano' | 'avvisi' | 'patrimonio' | 'kpi' | 'previsioni' | 'obiettivi' | 'liquidita' | 'storico' | 'ritmo' | 'flussi' | 'categorie' | 'conti';
interface Card { id: CardId; on: boolean }
const CARD_LABEL: Record<CardId, string> = {
  restano: 'Liquidità di oggi (libera e impegnata)',
  avvisi: 'Avvisi',
  patrimonio: 'Patrimonio netto',
  kpi: 'Liquidità, investimenti, entrate e uscite',
  previsioni: 'Uscite in arrivo',
  obiettivi: 'Obiettivi',
  liquidita: 'Liquidità prevista',
  storico: 'Patrimonio nel tempo',
  ritmo: 'Ritmo di spesa del mese',
  flussi: 'Entrate e uscite per mese',
  categorie: 'Dove vanno i soldi',
  conti: 'Elenco dei conti',
};
const DEFAULT_LAYOUT: Card[] = (['restano', 'avvisi', 'patrimonio', 'kpi', 'obiettivi', 'previsioni', 'liquidita', 'storico', 'ritmo', 'flussi', 'categorie', 'conti'] as CardId[]).map((id) => ({ id, on: true }));

function loadLayout(db: import('../db/database').Db): Card[] {
  try {
    const saved = JSON.parse(db.getMeta('dash_layout') ?? '[]') as Card[];
    const known = saved.filter((c) => c.id in CARD_LABEL);
    // riquadri nuovi (arrivati con un aggiornamento) in fondo, accesi
    return [...known, ...DEFAULT_LAYOUT.filter((c) => !known.some((k) => k.id === c.id))];
  } catch {
    return DEFAULT_LAYOUT;
  }
}
function saveLayout(db: import('../db/database').Db, l: Card[]) {
  db.setMeta('dash_layout', JSON.stringify(l));
}

function LayoutSheet({ layout, onChange, onClose }: { layout: Card[]; onChange: (l: Card[]) => void; onClose: () => void }) {
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= layout.length) return;
    const l = [...layout];
    [l[i], l[j]] = [l[j], l[i]];
    onChange(l);
  };
  return (
    <Sheet title="Panoramica" onClose={onClose}>
      <ul className="layout-list">
        {layout.map((c, i) => (
          <li key={c.id}>
            <Toggle label={CARD_LABEL[c.id]} checked={c.on} onChange={(on) => onChange(layout.map((x) => (x.id === c.id ? { ...x, on } : x)))} />
            <span className="layout-move">
              <button className="icon-btn" aria-label="Su" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
              <button className="icon-btn" aria-label="Giù" disabled={i === layout.length - 1} onClick={() => move(i, 1)}>↓</button>
            </span>
          </li>
        ))}
      </ul>
      <div className="actions"><button className="btn" onClick={() => onChange(DEFAULT_LAYOUT)}>Ripristina</button><button className="btn primary" onClick={onClose}>Fatto</button></div>
    </Sheet>
  );
}

/** Barra del patrimonio: di cosa è fatto, a colpo d'occhio (una barra, etichette dirette). */
function NetWorthBar({ nw }: { nw: ReturnType<typeof netWorth> }) {
  const parts = [
    { k: 'Liquidità', v: nw.liquidity_cents, c: 'var(--s1)' },
    { k: 'Conti deposito', v: nw.savings_cents, c: 'var(--s2)' },
    { k: 'Investimenti', v: nw.investments_cents, c: 'var(--s3)' },
    { k: 'Fondo pensione', v: nw.pension_cents, c: 'var(--s5)' },
    { k: 'Buoni', v: nw.vouchers_cents, c: 'var(--s4)' },
    { k: 'Crediti', v: nw.credits_cents, c: 'var(--s6)' },
  ].filter((p) => p.v > 0);
  const tot = parts.reduce((s, p) => s + p.v, 0);
  if (!tot) return null;
  return (
    <div className="nw-bar-wrap">
      <div className="nw-bar">
        {parts.map((p) => <span key={p.k} style={{ width: `${(p.v / tot) * 100}%`, background: p.c }} title={`${p.k}: ${formatCents(p.v)}`} />)}
      </div>
      <div className="nw-bar-legend">
        {parts.map((p) => <span key={p.k}><i style={{ background: p.c }} />{p.k} {Math.round((p.v / tot) * 100)}%</span>)}
        {nw.debts_cents > 0 && <span className="neg">− debiti {formatCents(nw.debts_cents)}</span>}
      </div>
    </div>
  );
}

function FlowChart({ months }: { months: MonthFlow[] }) {
  const max = Math.max(1, ...months.flatMap((m) => [m.income_cents + m.ext_in_cents, m.expense_cents + m.ext_out_cents]));
  const hasExt = months.some((m) => m.ext_in_cents || m.ext_out_cents);
  const W = 340, H = 170, base = 140, colW = W / months.length, bw = Math.min(18, colW / 3);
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
            <g key={m.month} className={i === months.length - 1 ? 'flow-now' : 'flow-past'}>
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
              <text x={cx} y={base + 18} textAnchor="middle" className={`tick ${i === months.length - 1 ? 'mark-text' : ''}`}>{formatMonth(m.month)}</text>
              {(m.income_cents || m.expense_cents) ? (
                <text x={cx} y={Math.max(10, base - Math.max(hi + hxi, he + hxo) - 5)} textAnchor="middle" className={`tick mark-text ${m.income_cents - m.expense_cents >= 0 ? 'pos' : 'neg'}`}>
                  {m.income_cents - m.expense_cents >= 0 ? '+' : '−'}{compactEuro(Math.abs(m.income_cents - m.expense_cents))}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      <figcaption className="legend">
        <span><i className="dot in" /> Entrate</span>
        <span><i className="dot out" /> Uscite</span>
        {hasExt ? <span><i className="dot ext" /> Da/verso altri tuoi conti</span> : null}
        <span className="muted">sopra: risparmio del mese</span>
      </figcaption>
    </figure>
  );
}

function SpendBars({ items }: { items: CategorySpend[] }) {
  const max = Math.max(...items.map((i) => i.cents));
  const tot = items.reduce((s, i) => s + i.cents, 0);
  // la voce più grande in evidenza, le altre più tenui (stile "mostra il punto")
  return (
    <ul className="hbars focus">
      {items.slice(0, 8).map((i, k) => (
        <li key={i.category_id ?? 'none'} className={k === 0 ? 'top' : ''}>
          <div className="hbar-top">
            <span className={i.category_id == null ? 'muted' : ''}><CatIcon name={i.label} size={15} />{i.label}</span>
            <span><span className="hbar-pct">{Math.round((i.cents / tot) * 100)}%</span> <Money cents={i.cents} /></span>
          </div>
          <div className="hbar-track"><div className={`hbar ${i.category_id == null ? 'none' : ''}`} style={{ width: `${(i.cents / max) * 100}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}
