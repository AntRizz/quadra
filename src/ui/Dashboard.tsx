import { useState } from 'react';
import { AccountDot, Money, useApp, useQuery } from './common';
import { OutlookKpis } from './Outlook';
import { PieCard } from './PieCard';
import { buildDashboard } from '../domain/reports';
import { formatCents, maskText } from './privacy';
import type { GoOpts, Tab } from './App';
import { alerts, netWorth } from '../domain/planRepo';
import { AccountStrip, useSelectedAccounts } from './Selection';
import { Help, Sheet, Toggle } from './common';
import { GoalsMini } from './Goals';
import { AvailableCard } from './Available';
import { Onboarding } from './Onboarding';
import { useEffect } from 'react';
import { applyGoalPlans } from '../domain/month';
import { todayIso } from '../domain/dates';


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
  const { session } = useApp();
  // nei dati di esempio non c'è niente da salvare
  const backupOld = !session.ephemeral && (d.lastBackupDays == null || d.lastBackupDays >= 7);
  const recoveryAck = useQuery((db) => db.getMeta('recovery_ack'));

  const anyAccount = useQuery((db) => (db.get<{ n: number }>('SELECT COUNT(*) AS n FROM accounts')?.n ?? 0) > 0);
  if (!anyAccount) return <Onboarding go={go} />;

  return (
    <section className="page">
      <AccountStrip />
      {backupOld && (
        <button className="banner" onClick={() => go('altro', { moreView: 'backup' })}>
          {d.lastBackupDays == null ? 'Non hai ancora fatto un backup.' : `Ultimo backup ${d.lastBackupDays} giorni fa.`} Salvalo ora →
        </button>
      )}
      {!session.ephemeral && !recoveryAck && (
        <button className="banner" onClick={() => go('altro', { moreView: 'backup' })}>Salva il codice di recupero della password →</button>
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
      case 'previsioni':
        return <OutlookKpis onOpenPlan={() => go('piano')} />;
      case 'obiettivi':
        return <GoalsMini onOpen={() => go('piano')} />;
      case 'torta':
        return <PieCard accounts={sel} />;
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

// 12/12 (Anto): un solo cruscotto con la torta; tolti i riquadri con gli altri grafici
// (liquidità prevista, patrimonio nel tempo, ritmo di spesa, flussi per mese, barre delle categorie)
// e quello con entrate/uscite del mese, che ora sono nella torta.
type CardId = 'restano' | 'avvisi' | 'torta' | 'patrimonio' | 'previsioni' | 'obiettivi' | 'conti';
interface Card { id: CardId; on: boolean }
const CARD_LABEL: Record<CardId, string> = {
  restano: 'Liquidità di oggi (libera e impegnata)',
  avvisi: 'Avvisi',
  patrimonio: 'Patrimonio netto',
  torta: 'Entrate e spese (torta)',
  previsioni: 'Uscite in arrivo',
  obiettivi: 'Obiettivi',
  conti: 'Elenco dei conti',
};
const DEFAULT_LAYOUT: Card[] = (['restano', 'torta', 'avvisi', 'patrimonio', 'obiettivi', 'previsioni', 'conti'] as CardId[]).map((id) => ({ id, on: true }));

function loadLayout(db: import('../db/database').Db): Card[] {
  try {
    const saved = JSON.parse(db.getMeta('dash_layout') ?? '[]') as Card[];
    const known = saved.filter((c) => c.id in CARD_LABEL);
    // riquadri nuovi (arrivati con un aggiornamento) accesi, al loro posto: dopo quello che li precede di solito
    const out = [...known];
    DEFAULT_LAYOUT.forEach((c, i) => {
      if (out.some((k) => k.id === c.id)) return;
      const before = DEFAULT_LAYOUT.slice(0, i).map((x) => x.id);
      const at = Math.max(-1, ...before.map((id) => out.findIndex((k) => k.id === id)));
      out.splice(at + 1, 0, c);
    });
    return out;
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
