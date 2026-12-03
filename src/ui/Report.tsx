import { useEffect } from 'react';
import { printPage } from '../platform/native';
import { createPortal } from 'react-dom';
import { useQuery } from './common';
import * as st from '../domain/stats';
import { listAccounts } from '../domain/repo';
import { netWorth } from '../domain/planRepo';
import { detectSubscriptions, subscriptionTotals, cadenceLabel } from '../domain/subscriptions';
import { formatDate, todayIso } from '../domain/dates';
import { formatCents } from '../domain/money'; // resoconto da stampare: sempre le cifre vere
import { Donut, topWithOther, shortDate } from './charts';
import { quadratura } from '../domain/ambiti';
import { hasBusinessAccounts } from '../domain/business';

const pct = (x: number | null) => (x == null ? '—' : `${x >= 0 ? '+' : '−'}${Math.abs(Math.round(x * 100))}%`);

/** Report del periodo, pensato per la stampa: dal telefono "Stampa → Salva come PDF". */
export function ReportOverlay({ range, onClose }: { range: st.Range; onClose: () => void }) {
  const today = todayIso();
  const data = useQuery((db) => {
    const prev = st.previousRange(range);
    const months = st.flowSeries(db, range, 'month');
    return {
      tot: st.totals(db, range),
      totPrev: st.totals(db, prev),
      out: st.breakdown(db, range, 'uscite'),
      inc: st.breakdown(db, range, 'entrate'),
      months,
      merchants: st.topMerchants(db, range, 10),
      big: st.largestExpenses(db, range, 10),
      nw: netWorth(db),
      accounts: listAccounts(db).filter((a) => (a.balance_cents !== 0 || a.tx_count > 0) && (!range.scope || range.scope === 'tutto' || (a.scope ?? 'casa') === range.scope)),
      subs: detectSubscriptions(db, today).filter((s) => s.active && s.kind === 'abbonamento'),
      quad: (!range.scope || range.scope === 'tutto') && hasBusinessAccounts(db) ? {
        q: quadratura(db, range.from, range.to),
        casa: st.breakdown(db, { ...range, scope: 'casa' }, 'uscite').slice(0, 8),
        impresa: st.breakdown(db, { ...range, scope: 'impresa' }, 'uscite').slice(0, 8),
        impresaIn: st.breakdown(db, { ...range, scope: 'impresa' }, 'entrate').slice(0, 5),
      } : null,
    };
  }, [range.from, range.to, range.scope, today]);
  const { tot, totPrev } = data;
  const subTot = subscriptionTotals(data.subs);

  useEffect(() => {
    document.body.classList.add('has-report');
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.classList.remove('has-report');
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const outSum = data.out.reduce((s, r) => s + r.cents, 0) || 1;
  const incSum = data.inc.reduce((s, r) => s + r.cents, 0) || 1;
  const perMonth = (c: number) => Math.round((c / Math.max(1, tot.days)) * 30.44);

  return createPortal(
    <div className="report-overlay" role="dialog" aria-modal="true" aria-label="Report del periodo">
      <div className="report-toolbar">
        <button className="btn" onClick={onClose}>‹ Indietro</button>
        <button className="btn primary" onClick={() => printPage()}>🖨 Stampa o salva PDF</button>
      </div>
      <p className="report-hint muted small">Nella finestra di stampa scegli &ldquo;Salva come PDF&rdquo; come stampante.</p>
      <article className="print-report">
        <header className="rep-head">
          <div>
            <div className="rep-brand">Quadra</div>
            <h1>Report{range.scope === 'impresa' ? ' impresa' : range.scope === 'casa' ? ' casa' : ''} {formatDate(range.from)} – {formatDate(range.to)}</h1>
          </div>
          <div className="rep-date">creato il {formatDate(today)}</div>
        </header>

        <section className="rep-kpis">
          <RepKpi label="Entrate" value={tot.income_cents} before={totPrev.income_cents} />
          <RepKpi label="Uscite" value={tot.expense_cents} before={totPrev.expense_cents} />
          <RepKpi label="Risparmio" value={tot.net_cents} before={totPrev.net_cents} extra={tot.savings_rate == null ? undefined : `${Math.round(tot.savings_rate * 100)}% delle entrate`} />
          <RepKpi label="Patrimonio netto oggi" value={data.nw.net_cents} />
        </section>
        <p className="rep-note">
          Confronto con i {tot.days} giorni prima. Spesa media {formatCents(tot.avg_month_expense_cents)} al mese. Giroconti esclusi
          {tot.ext_in_cents || tot.ext_out_cents ? `; ricariche dai tuoi conti fuori dall'app +${formatCents(tot.ext_in_cents)} / −${formatCents(tot.ext_out_cents)}` : ''}.
        </p>

        {data.quad && <ThreeColumns d={data.quad} />}

        <section className="rep-block rep-split">
          <div>
            <h2>Dove vanno i soldi</h2>
            {data.out.length ? <Donut items={topWithOther(data.out)} center={formatCents(tot.expense_cents).replace(/,\d\d/, '')} sub="uscite" /> : <p>Nessuna spesa.</p>}
          </div>
          <table>
            <thead><tr><th>Gruppo</th><th>Totale</th><th>%</th><th>€/mese</th></tr></thead>
            <tbody>
              {data.out.map((r) => (
                <tr key={r.id ?? 'none'}><td>{r.label}</td><td>{formatCents(r.cents)}</td><td>{Math.round((r.cents / outSum) * 100)}%</td><td>{formatCents(perMonth(r.cents))}</td></tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="rep-block">
          <h2>Da dove arrivano</h2>
          <table>
            <thead><tr><th>Gruppo</th><th>Totale</th><th>%</th><th>€/mese</th></tr></thead>
            <tbody>
              {data.inc.map((r) => (
                <tr key={r.id ?? 'none'}><td>{r.label}</td><td>{formatCents(r.cents)}</td><td>{Math.round((r.cents / incSum) * 100)}%</td><td>{formatCents(perMonth(r.cents))}</td></tr>
              ))}
              {!data.inc.length && <tr><td colSpan={4}>Nessuna entrata.</td></tr>}
            </tbody>
          </table>
        </section>

        <section className="rep-block">
          <h2>Mese per mese</h2>
          <table>
            <thead><tr><th>Mese</th><th>Entrate</th><th>Uscite</th><th>Risparmio</th></tr></thead>
            <tbody>
              {data.months.map((m) => (
                <tr key={m.key}><td>{shortDate(m.key)}</td><td>{formatCents(m.income_cents)}</td><td>{formatCents(m.expense_cents)}</td><td className={m.income_cents - m.expense_cents < 0 ? 'neg' : ''}>{formatCents(m.income_cents - m.expense_cents)}</td></tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="rep-block rep-two">
          <div>
            <h2>Dove spendi di più</h2>
            <table>
              <tbody>
                {data.merchants.map((m, i) => <tr key={i}><td>{i + 1}. {m.name} <small>({m.count}×)</small></td><td>{formatCents(m.cents)}</td></tr>)}
              </tbody>
            </table>
          </div>
          <div>
            <h2>Spese più grandi</h2>
            <table>
              <tbody>
                {data.big.map((b) => <tr key={b.id}><td>{formatDate(b.date)} · {b.description}</td><td>{formatCents(b.cents)}</td></tr>)}
              </tbody>
            </table>
          </div>
        </section>

        {data.subs.length > 0 && (
          <section className="rep-block">
            <h2>Abbonamenti attivi · {formatCents(subTot.monthly_cents)} al mese, {formatCents(subTot.yearly_cents)} all&rsquo;anno</h2>
            <table>
              <tbody>
                {data.subs.map((s) => <tr key={s.key}><td>{s.name}</td><td>{formatCents(s.amount_cents)} {cadenceLabel(s.cadence)}</td><td>{formatCents(s.monthly_cents)}/mese</td></tr>)}
              </tbody>
            </table>
          </section>
        )}

        <section className="rep-block">
          <h2>Conti e patrimonio oggi</h2>
          <table>
            <tbody>
              {data.accounts.map((a) => <tr key={a.id}><td>{a.name}{a.institution ? ` · ${a.institution}` : ''}</td><td>{formatCents(a.balance_cents)}{a.currency !== 'EUR' ? ` ${a.currency}` : ''}</td></tr>)}
              <tr className="rep-sum"><td>Liquidità</td><td>{formatCents(data.nw.liquidity_cents)}</td></tr>
              <tr className="rep-sum"><td>Investimenti (valore di mercato)</td><td>{formatCents(data.nw.investments_cents)}</td></tr>
              {data.nw.credits_cents > 0 && <tr className="rep-sum"><td>Crediti verso persone</td><td>{formatCents(data.nw.credits_cents)}</td></tr>}
              <tr className="rep-sum"><td>Debiti</td><td>−{formatCents(data.nw.debts_cents)}</td></tr>
              <tr className="rep-total"><td>Patrimonio netto</td><td>{formatCents(data.nw.net_cents)}</td></tr>
            </tbody>
          </table>
        </section>
        <footer className="rep-foot">Dati elaborati sul telefono con Quadra. Importi in euro.</footer>
      </article>
    </div>,
    document.body,
  );
}

function RepKpi({ label, value, before, extra }: { label: string; value: number; before?: number; extra?: string }) {
  return (
    <div className="rep-kpi">
      <span className="rep-label">{label}</span>
      <strong className={value < 0 ? 'neg' : ''}>{formatCents(value)}</strong>
      {before != null && <span className="rep-delta">{pct(st.delta(value, before))} sul periodo prima</span>}
      {extra && <span className="rep-delta">{extra}</span>}
    </div>
  );
}

type Quad = { q: ReturnType<typeof quadratura>; casa: st.Slice[]; impresa: st.Slice[]; impresaIn: st.Slice[] };

/** Casa, Impresa e Insieme affiancati: la quadratura del periodo e le voci principali di ciascun ambito. */
function ThreeColumns({ d }: { d: Quad }) {
  const { q } = d;
  const row = (label: string, f: (s: typeof q.casa) => number, bold = false) => (
    <tr className={bold ? 'rep-total' : ''}><td>{label}</td><td>{formatCents(f(q.casa))}</td><td>{formatCents(f(q.impresa))}</td><td>{formatCents(f(q.insieme))}</td></tr>
  );
  const ok = q.ok_sum && q.ok_balance;
  return (
    <section className="rep-block">
      <h2>Casa, Impresa e Insieme</h2>
      <table>
        <thead><tr><th>Voce</th><th>🏠 Casa</th><th>🚜 Impresa</th><th>Insieme</th></tr></thead>
        <tbody>
          {row('Entrate', (s) => s.income)}
          {row('Uscite', (s) => s.expense)}
          {row('Risultato (risparmio / margine)', (s) => s.result, true)}
          <tr><td>Passaggi con l&rsquo;altro ambito</td><td>{formatCents(q.casa.from_other)}</td><td>{formatCents(q.impresa.from_other)}</td><td>—</td></tr>
          {row('Variazione dei conti', (s) => s.account_change)}
        </tbody>
      </table>
      <p className="rep-note">{ok ? 'Casa + Impresa = Insieme: i conti tornano.' : 'Attenzione: la somma non torna, controlla i giroconti senza coppia.'} Conto del titolare: l&rsquo;impresa ha dato alla famiglia {formatCents(q.owner_net)} al netto degli apporti.</p>
      <div className="rep-two">
        <div>
          <h2>🏠 Spese di casa</h2>
          <table><tbody>{d.casa.map((r) => <tr key={r.id ?? 'n'}><td>{r.label}</td><td>{formatCents(r.cents)}</td></tr>)}{!d.casa.length && <tr><td>Nessuna spesa.</td><td /></tr>}</tbody></table>
        </div>
        <div>
          <h2>🚜 Costi e ricavi dell&rsquo;impresa</h2>
          <table><tbody>
            {d.impresaIn.map((r) => <tr key={'i' + (r.id ?? 'n')}><td>+ {r.label}</td><td>{formatCents(r.cents)}</td></tr>)}
            {d.impresa.map((r) => <tr key={r.id ?? 'n'}><td>− {r.label}</td><td>{formatCents(r.cents)}</td></tr>)}
            {!d.impresa.length && !d.impresaIn.length && <tr><td>Nessun movimento.</td><td /></tr>}
          </tbody></table>
        </div>
      </div>
    </section>
  );
}
