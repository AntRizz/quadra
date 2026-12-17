import { Ic } from './icons';
import { Landmark, TrendingUp } from 'lucide-react';
import { isValued } from '../domain/types';
import { useState } from 'react';
import { PensionPanel } from './Pension';
import { FuturePanel } from './Future';
import { HoldingsPanel, PortfolioCard } from './Holdings';
import { Empty, Field, Money, Segmented, Sheet, centsToInput, inputToCents, useApp, useQuery, Help } from './common';
import * as repo from '../domain/repo';
import * as inv from '../domain/investRepo';
import { formatDate, todayIso } from '../domain/dates';
import { formatCents } from './privacy';

const pct = (x: number | null) => (x == null ? '—' : `${x >= 0 ? '+' : ''}${(x * 100).toLocaleString('it-IT', { maximumFractionDigits: 1, minimumFractionDigits: 1 })}%`);

export function InvestmentsSection() {
  const rows = useQuery((d) => repo.listAccounts(d).filter((a) => isValued(a.kind)).map((a) => ({ a, s: inv.investmentStatus(d, a) })));
  const [open, setOpen] = useState<number | null>(null);
  if (!rows.length) return null;
  const sel = rows.find((r) => r.a.id === open);
  return (
    <>
      <div className="page-head">
        <h2>Investimenti</h2>
      </div>
      <ul className="list card">
        {rows.map(({ a, s }) => (
          <li key={a.id}>
            <button className="row" onClick={() => setOpen(a.id)}>
              <div>
                <div className="row-title"><Ic i={a.kind === 'previdenza' ? Landmark : TrendingUp} /> {a.name}</div>
                <div className="row-sub">
                  {s.valued_at
                    ? <>versati {formatCents(s.contributed_cents)} · {s.gain_cents >= 0 ? 'guadagno' : 'perdita'} <span className={s.gain_cents >= 0 ? 'pos' : 'neg'}>{formatCents(s.gain_cents)} ({pct(s.gain_pct)})</span>{s.annual_return != null ? ` · ${pct(s.annual_return)} annuo` : ''}</>
                    : 'Tocca per inserire il valore attuale'}
                </div>
              </div>
              <Money cents={s.value_cents} />
            </button>
          </li>
        ))}
      </ul>
      <PortfolioCard />
      {sel && <InvestmentDetail account={sel.a} status={sel.s} onClose={() => setOpen(null)} />}
    </>
  );
}

function InvestmentDetail({ account, status: s, onClose }: { account: repo.AccountWithBalance; status: inv.InvestmentStatus; onClose: () => void }) {
  const { db, toast } = useApp();
  const vals = useQuery((d) => inv.listValuations(d, account.id), [account.id]);
  const [value, setValue] = useState('');
  const [date, setDate] = useState(todayIso());
  const [paid, setPaid] = useState('');
  const [error, setError] = useState<string | null>(null);
  const pension = account.kind === 'previdenza';
  const [tab, setTab] = useState<'valore' | 'titoli' | 'fondo' | 'futuro'>(pension ? 'fondo' : 'valore');
  function save() {
    const c = inputToCents(value);
    if (c == null || c < 0) return setError('Valore non valido (es. 12.345,67).');
    const p = paid.trim() ? inputToCents(paid) : null;
    if (paid.trim() && (p == null || p < 0)) return setError('Versato non valido (es. 6.387,74).');
    // il fondo pensione si alimenta in busta paga: il versato si copia dal rendiconto, non dai movimenti
    if (p != null) repo.setBalanceOn(db, account.id, date, p);
    inv.setValuation(db, account.id, date, c);
    setValue('');
    setPaid('');
    setError(null);
    toast('Valore aggiornato.');
  }
  return (
    <Sheet title={account.name} onClose={onClose}>
      <Segmented label="Sezione" value={tab} onChange={setTab} options={pension ? [{ value: 'fondo', label: 'Il fondo' }, { value: 'valore', label: 'Valore' }] : [{ value: 'valore', label: 'Valore' }, { value: 'titoli', label: 'Titoli' }, { value: 'futuro', label: 'Scenari' }]} />
      <div className="spacer" />
      {tab === 'fondo' ? <PensionPanel accountId={account.id} /> : tab === 'futuro' ? <FuturePanel accountId={account.id} value={s.value_cents} /> : tab === 'titoli' ? <HoldingsPanel accountId={account.id} /> : <>
      <div className="kpis">
        <div className="kpi"><span className="kpi-label">Valore</span><span className="kpi-value">{formatCents(s.value_cents)}</span></div>
        <div className="kpi"><span className="kpi-label">{pension ? 'Versato' : 'Versato netto'}</span><span className="kpi-value">{formatCents(s.contributed_cents)}</span></div>
        <div className="kpi"><span className="kpi-label">{s.gain_cents >= 0 ? 'Guadagno' : 'Perdita'}</span><span className={`kpi-value ${s.gain_cents >= 0 ? 'pos' : 'neg'}`}>{formatCents(s.gain_cents)}<small> {pct(s.gain_pct)}</small></span></div>
        <div className="kpi"><span className="kpi-label">Rendimento annuo</span><span className="kpi-value">{pct(s.annual_return)}</span></div>
      </div>
      {pension ? (
        <div className="help-inline"><Help>Il fondo pensione è vincolato: conta nel patrimonio ma non nella liquidità. I versamenti (tuoi, dell&rsquo;azienda e il TFR) passano dalla busta paga,
          di solito ogni tre mesi, quindi qui non servono movimenti: dopo ogni rendiconto copia dall&rsquo;area riservata del fondo il valore della posizione e il totale versato.
          Il rendimento è al lordo delle tasse sulla prestazione (dal 15% al 9% dopo 15 anni di adesione).</Help></div>
      ) : <p className="muted small">
        Il rendimento annuo è il tasso interno (XIRR): tiene conto di quando hai versato, come fanno i broker per il &ldquo;rendimento ponderato per il denaro&rdquo;.
        {s.annual_return == null && s.valued_at ? ' Compare dopo almeno 3 mesi di storia.' : ''} Valori lordi, prima di tasse (26% sulle plusvalenze, 12,5% sui titoli di Stato) e bollo (0,2% annuo).
      </p>}
      <h3>Aggiorna il valore</h3>
      <div className="grid2">
        <Field label={pension ? 'Valore della posizione (€)' : 'Valore totale (€)'}><input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder={centsToInput(s.value_cents)} /></Field>
        <Field label="Alla data"><input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
      </div>
      {pension && <Field label="Totale versato (€)" hint="Facoltativo: tuo + azienda + TFR, come nel rendiconto."><input inputMode="decimal" value={paid} onChange={(e) => setPaid(e.target.value)} placeholder={centsToInput(s.contributed_cents)} /></Field>}
      {error && <p className="error">{error}</p>}
      <button className="btn primary wide" onClick={save}>Salva valore</button>
      {!pension && <div className="help-inline"><Help>Copialo dall&rsquo;app del broker (es. Scalable: valore del portafoglio, liquidità compresa). Nel conto registra solo i soldi che entrano ed escono
        (bonifici dalla banca, prelievi), non i singoli acquisti di titoli: così &ldquo;versato netto&rdquo; resta giusto.</Help></div>}
      {vals.length > 0 && (
        <>
          <h3>Storico valori</h3>
          <ul className="list">
            {vals.slice(0, 24).map((v) => (
              <li key={v.id} className="row">
                <div><div className="row-title">{formatCents(v.value_cents)}</div><div className="row-sub">{formatDate(v.date)}</div></div>
                <button className="btn small" aria-label={`Elimina valore del ${formatDate(v.date)}`} onClick={() => inv.deleteValuation(db, v.id)}>✕</button>
              </li>
            ))}
          </ul>
        </>
      )}
      {!vals.length && <Empty>Nessun valore inserito: per ora vale quanto hai versato.</Empty>}
      </>}
      <div className="actions">
        <button className="btn danger" onClick={() => {
          if (!window.confirm(`Eliminare "${account.name}" con titoli, valori e movimenti? Non si può annullare.`)) return;
          repo.deleteAccount(db, account.id);
          toast(`${account.name} eliminato.`);
          onClose();
        }}>Elimina questo conto</button>
      </div>
    </Sheet>
  );
}
