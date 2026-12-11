// Scheda d'apertura: liquidità di oggi e barra in proporzioni esatte tra parte libera (verde)
// e parte già impegnata dalle uscite pianificate fino all'orizzonte scelto (rosso).
import { useState } from 'react';
import { Help, Money, Segmented, useQuery } from './common';
import { available, HORIZONS, type Horizon } from '../domain/available';
import { formatDate, todayIso } from '../domain/dates';
import { formatCents, maskText } from './privacy';

const HKEY = 'quadra-free-horizon';
const H_LABEL: Record<Horizon, string> = { '1D': 'domani', '5D': '5 giorni', '1M': '1 mese', '3M': '3 mesi', '6M': '6 mesi', '1Y': '1 anno' };
function loadHorizon(): Horizon {
  try {
    const v = localStorage.getItem(HKEY) as Horizon | null;
    return v && HORIZONS.includes(v) ? v : '1M';
  } catch {
    return '1M';
  }
}

export function AvailableCard({ accounts, onSubs }: { accounts: number[] | null; onSubs?: () => void }) {
  const [h, setH] = useState<Horizon>(loadHorizon);
  const today = todayIso();
  const a = useQuery((db) => available(db, h, today, accounts), [h, today, accounts?.join()]);
  const [showList, setShowList] = useState(false);
  const liq = Math.max(0, a.liquidity_cents);
  const over = a.committed_cents >= liq && a.committed_cents > 0;
  // proporzioni esatte sulla liquidità; se gli impegni la superano la barra è tutta rossa
  const redPct = liq > 0 ? Math.min(100, (a.committed_cents / liq) * 100) : a.committed_cents > 0 ? 100 : 0;
  const greenPct = liq > 0 ? 100 - redPct : 0;
  const until = formatDate(a.end);
  return (
    <div className={`card free-card ${over ? 'over' : ''}`}>
      <span className="kpi-label">Liquidità di oggi{accounts?.length ? ' · conti scelti' : ''}
        <Help text="Somma dei conti segnati «Conta nella liquidità» (conti deposito, investimenti e fondi pensione restano fuori). Il rosso sono le uscite già pianificate da oggi alla data scelta: scadenze, rate, F24, abbonamenti e canoni di affitti e noleggi. Il verde è quello che resta libero. Le entrate future non sono contate." />
      </span>
      <div className="free-value"><Money cents={a.liquidity_cents} /></div>
      <div className="free-bar" role="img" aria-label={over ? `Impegni fino al ${until} oltre la liquidità` : `Libera ${Math.round(greenPct)}%, impegnata ${Math.round(redPct)}%`}>
        {greenPct > 0 && <span className="free" style={{ width: `${greenPct}%` }} />}
        {redPct > 0 && <span className="committed" style={{ width: `${redPct}%` }} />}
      </div>
      <div className="free-legend">
        <span><i className="free" />Libera <b>{formatCents(Math.max(0, a.free_cents))}</b></span>
        <span><i className="committed" />Impegnata fino al {until} <b>{formatCents(a.committed_cents)}</b></span>
      </div>
      {over && a.over_cents > 0 && (
        <p className="free-over">⚠︎ Le uscite pianificate fino al {until} superano la liquidità di <b>{formatCents(a.over_cents)}</b>.</p>
      )}
      <Segmented
        label="Uscite pianificate fino a"
        value={h}
        onChange={(v) => { setH(v); try { localStorage.setItem(HKEY, v); } catch { /* solo comodità */ } }}
        options={HORIZONS.map((x) => ({ value: x, label: x }))}
      />
      <p className="muted small free-note">
        Uscite pianificate da oggi a {H_LABEL[h]} ({until}).
        {a.unconfirmed > 0 && <> Ci sono {a.unconfirmed === 1 ? '1 addebito che si ripete' : `${a.unconfirmed} addebiti che si ripetono`} non ancora confermati: {onSubs ? <button className="link small" onClick={onSubs}>guardali negli Abbonamenti</button> : 'confermali in Piano › Abbonamenti'} per contarli.</>}
      </p>
      {a.items.length > 0 && (
        <>
          <button className="link small" onClick={() => setShowList(!showList)} aria-expanded={showList}>
            {showList ? 'Nascondi le uscite' : `Cosa c’è nel rosso (${a.items.length})`}
          </button>
          {showList && (
            <ul className="list free-list">
              {a.items.slice(0, 60).map((i, k) => (
                <li key={k} className="row">
                  <div>
                    <div className="row-title">{maskText(i.title)}</div>
                    <div className="row-sub">
                      {i.late ? 'scaduta, da pagare' : formatDate(i.date)} · {i.source === 'rata' ? 'rata' : i.source === 'fisco' ? 'F24' : i.source === 'abbonamento' ? 'abbonamento' : i.source === 'canone' ? 'affitto/noleggio' : 'scadenza'}
                    </div>
                  </div>
                  <span className="free-amt">{formatCents(i.cents)}</span>
                </li>
              ))}
              {a.items.length > 60 && <li className="row"><span className="muted small">…e altre {a.items.length - 60}</span></li>}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
