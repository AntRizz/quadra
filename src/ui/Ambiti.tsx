import { useState } from 'react';
import { Money, useQuery } from './common';
import { useScope } from './Business';
import * as amb from '../domain/ambiti';
import { hasBusinessAccounts } from '../domain/business';
import { addMonths, formatMonth, todayIso } from '../domain/dates';
import { formatCents } from '../domain/money';

/** Cruscotto: in Insieme la quadratura Casa + Impresa; in Casa o Impresa il risultato del mese di quell'ambito. */
export function ScopeMonthCard() {
  const [scope] = useScope();
  const has = useQuery((d) => hasBusinessAccounts(d));
  const [month, setMonth] = useState(todayIso().slice(0, 7));
  const from = `${month}-01`;
  const to = `${month}-31`;
  const q = useQuery((d) => (has ? amb.quadratura(d, from, to) : null), [from, to, has]);
  if (!q) return null;
  const nav = (
    <div className="cal-head">
      <button className="btn small" onClick={() => setMonth(addMonths(from, -1).slice(0, 7))} aria-label="Mese prima">‹</button>
      <h2>{scope === 'tutto' ? 'Quadratura' : scope === 'casa' ? 'Casa' : 'Impresa'} · {formatMonth(month)}</h2>
      <button className="btn small" onClick={() => setMonth(addMonths(from, 1).slice(0, 7))} aria-label="Mese dopo">›</button>
    </div>
  );
  if (scope !== 'tutto') {
    const s = scope === 'casa' ? q.casa : q.impresa;
    return (
      <div className="card summary">
        {nav}
        <table className="mini-table quad-table">
          <tbody>
            <tr><td>Entrate</td><td className="num">{formatCents(s.income)}</td></tr>
            <tr><td>Uscite</td><td className="num">−{formatCents(s.expense)}</td></tr>
            <tr><td><b>{scope === 'casa' ? 'Risparmio' : 'Margine'}</b></td><td className="num"><Money cents={s.result} signed /></td></tr>
            <tr><td>{scope === 'casa' ? 'Soldi presi dall’impresa (netto)' : 'Prelievi del titolare (netto)'}</td><td className="num"><Money cents={scope === 'casa' ? s.from_other : -s.from_other} /></td></tr>
            <tr><td>Variazione dei conti</td><td className="num"><Money cents={s.account_change} signed /></td></tr>
          </tbody>
        </table>
      </div>
    );
  }
  const ok = q.ok_sum && q.ok_balance;
  return (
    <div className="card summary">
      {nav}
      <table className="mini-table quad-table">
        <thead><tr><td /><td className="num">🏠 Casa</td><td className="num">🚜 Impresa</td><td className="num">Insieme</td></tr></thead>
        <tbody>
          <tr><td>Entrate</td><td className="num">{formatCents(q.casa.income)}</td><td className="num">{formatCents(q.impresa.income)}</td><td className="num">{formatCents(q.insieme.income)}</td></tr>
          <tr><td>Uscite</td><td className="num">{formatCents(q.casa.expense)}</td><td className="num">{formatCents(q.impresa.expense)}</td><td className="num">{formatCents(q.insieme.expense)}</td></tr>
          <tr><td><b>Risultato</b></td><td className="num"><b>{formatCents(q.casa.result)}</b></td><td className="num"><b>{formatCents(q.impresa.result)}</b></td><td className="num"><b>{formatCents(q.insieme.result)}</b></td></tr>
          <tr><td>Dall’altro ambito</td><td className="num">{formatCents(q.casa.from_other)}</td><td className="num">{formatCents(q.impresa.from_other)}</td><td className="num">{formatCents(0)}</td></tr>
          <tr><td>Variazione dei conti</td><td className="num">{formatCents(q.casa.account_change)}</td><td className="num">{formatCents(q.impresa.account_change)}</td><td className="num">{formatCents(q.insieme.account_change)}</td></tr>
        </tbody>
      </table>
      <p className={ok ? 'quad-ok' : 'quad-ko'}>{ok ? 'Casa + Impresa = Insieme ✓' : 'Qualcosa non torna: controlla i giroconti senza coppia.'}</p>
      <p className="small">Conto del titolare: l&rsquo;impresa ha dato alla famiglia <b>{formatCents(q.owner_net)}</b> nel mese, al netto degli apporti.</p>
      {q.unmatched_transfers > 0 && <p className="small muted">{q.unmatched_transfers} giroconti con una sola gamba: soldi verso conti che non sono nell&rsquo;app.</p>}
    </div>
  );
}
