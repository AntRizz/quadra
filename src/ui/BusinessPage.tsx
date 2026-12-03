import { useRef, useState } from 'react';
import { FileText, PiggyBank, Settings2, Upload } from 'lucide-react';
import { Empty, Field, Money, Picker, Segmented, Sheet, centsToInput, inputToCents, useApp, useQuery, Help } from './common';
import { WorkPage } from './Work';
import { FinanceView } from './Finance';
import { AccountantSheet } from './Accountant';
import { CampaignView } from './Campaign';
import { AccontoIvaCard, PropertiesSection, ReceiptsSection } from './Fisco';
import { BusinessProfileForm } from './Business';
import * as fpa from '../domain/fatturapa';
import * as inv from '../domain/invoices';
import * as tax from '../domain/tax';
import * as work from '../domain/work';
import { businessProfile, saveBusinessProfile, REGIMES } from '../domain/business';
import { formatDate, todayIso } from '../domain/dates';
import { formatCents } from '../domain/money';
import { pickerAccept } from '../platform/ios';

type View = 'fatture' | 'iva' | 'tasse' | 'finanza' | 'campo' | 'lavoro';
const VKEY = 'quadra-biz-view';

export function BusinessPage() {
  const [view, setViewS] = useState<View>(() => {
    try { return (localStorage.getItem(VKEY) as View) || 'fatture'; } catch { return 'fatture'; }
  });
  const setView = (v: View) => { setViewS(v); try { localStorage.setItem(VKEY, v); } catch { /* comodità */ } };
  const [profile, setProfile] = useState(false);
  const [pack, setPack] = useState(false);
  const p = useQuery((d) => businessProfile(d));
  const agri = !!p && (p.regime.startsWith('agri') || p.inps === 'cd_iap');
  return (
    <section className="page">
      <div className="page-head">
        <h1>{p?.name || 'Impresa'}</h1>
        <div className="head-actions">
          <button className="btn small" onClick={() => setPack(true)}><FileText size={15} strokeWidth={1.7} aria-hidden="true" /> Commercialista</button>
          <button className="btn small" onClick={() => setProfile(true)}><Settings2 size={15} strokeWidth={1.7} aria-hidden="true" /> Profilo</button>
        </div>
      </div>
      <div className="plan-tabs">
        <Segmented<View> label="Sezione" value={view} onChange={setView} options={[{ value: 'fatture', label: 'Fatture' }, { value: 'iva', label: 'IVA' }, { value: 'tasse', label: 'Tasse' }, { value: 'finanza', label: 'Finanza' }, ...(agri ? [{ value: 'campo' as View, label: 'Campo' }] : []), { value: 'lavoro', label: 'Lavoro' }]} />
      </div>
      <div className="spacer" />
      {view === 'fatture' && <Invoices />}
      {view === 'iva' && <Vat />}
      {view === 'tasse' && <Taxes openProfile={() => setProfile(true)} />}
      {view === 'finanza' && <FinanceView />}
      {view === 'campo' && <CampaignView />}
      {view === 'lavoro' && <WorkPage embedded />}
      {pack && <AccountantSheet onClose={() => setPack(false)} />}
      {profile && (
        <Sheet title="Profilo dell'impresa" onClose={() => setProfile(false)}>
          <BusinessProfileForm onSaved={() => setProfile(false)} />
        </Sheet>
      )}
    </section>
  );
}

// ---------- Fatture ----------

type InvFilter = 'aperte' | 'emessa' | 'ricevuta';

function Invoices() {
  const { db, toast } = useApp();
  const today = todayIso();
  const [filter, setFilter] = useState<InvFilter>('aperte');
  const open = useQuery((d) => inv.openItems(d, today), [today]);
  const list = useQuery((d) => (filter === 'aperte' ? [] : inv.listInvoices(d, { direction: filter })), [filter]);
  const count = useQuery((d) => d.get<{ n: number }>('SELECT COUNT(*) AS n FROM invoices')?.n ?? 0);
  const totals = inv.openTotals(open);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [unknown, setUnknown] = useState<fpa.ParsedInvoice[] | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    try {
      const results: fpa.FileResult[] = [];
      for (const f of Array.from(files)) results.push(...(await fpa.readInvoiceFile(f.name, new Uint8Array(await f.arrayBuffer()))));
      const parsed = results.flatMap((r) => r.invoices);
      setErrors(results.filter((r) => r.error).map((r) => `${r.file}: ${r.error}`));
      const p = businessProfile(db);
      if (p && !p.vat_number) {
        const guess = inv.guessMyVat(parsed);
        if (guess) saveBusinessProfile(db, { ...p, vat_number: guess });
      }
      const out = inv.importInvoices(db, parsed);
      const parts = [`${out.added} ${out.added === 1 ? 'fattura importata' : 'fatture importate'}`];
      if (out.duplicates) parts.push(`${out.duplicates} già presenti`);
      if (out.matched) parts.push(`${out.matched} collegate a un pagamento`);
      toast(parts.join(', ') + '.');
      if (out.unknown.length) setUnknown(out.unknown);
      if (out.added) setFilter('aperte');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  function forceImport(dir: inv.InvDirection) {
    if (!unknown) return;
    const out = inv.importInvoices(db, unknown, dir);
    toast(`${out.added} ${dir === 'emessa' ? 'emesse' : 'ricevute'} importate.`);
    setUnknown(null);
  }

  return (
    <>
      <div className="kpis">
        <div className="kpi"><span className="kpi-label">Da incassare</span><span className="kpi-value"><Money cents={totals.receivable} /></span>{totals.overdueReceivable > 0 && <span className="small neg">scadute {formatCents(totals.overdueReceivable)}</span>}</div>
        <div className="kpi"><span className="kpi-label">Da pagare</span><span className="kpi-value"><Money cents={totals.payable} /></span>{totals.overduePayable > 0 && <span className="small neg">scadute {formatCents(totals.overduePayable)}</span>}</div>
      </div>
      <div className="card">
        <input ref={fileRef} type="file" multiple accept={pickerAccept('.xml,.p7m,.zip,application/zip,text/xml')} hidden onChange={(e) => onFiles(e.target.files)} aria-label="File delle fatture" />
        <div className="actions left"><button className="btn primary" disabled={busy} onClick={() => fileRef.current?.click()}>{busy ? 'Lettura…' : <><Upload size={15} strokeWidth={1.7} aria-hidden="true" /> Carica fatture</>}</button><Help text="Fatture elettroniche dal cassetto fiscale (Fatture e Corrispettivi), dal programma di fatturazione o arrivate via PEC: file .xml, .p7m firmati o uno .zip con tutto dentro." /></div>
        {errors.length > 0 && (
          <ul className="small neg">{errors.slice(0, 5).map((e) => <li key={e}>{e}</li>)}{errors.length > 5 && <li>e altri {errors.length - 5} file</li>}</ul>
        )}
      </div>
      {count > 0 && (
        <div className="plan-tabs">
          <Segmented<InvFilter> label="Quali fatture" value={filter} onChange={setFilter} options={[{ value: 'aperte', label: `Aperte (${open.length})` }, { value: 'emessa', label: 'Emesse' }, { value: 'ricevuta', label: 'Ricevute' }]} />
        </div>
      )}
      {count === 0 && <Empty>Ancora nessuna fattura. Quando le carichi, l&rsquo;app le collega da sola ai bonifici con lo stesso importo e ti avvisa di quelle scadute.</Empty>}
      {filter === 'aperte' && count > 0 && !open.length && <Empty>Tutto incassato e pagato.</Empty>}
      <ul className="list">
        {filter === 'aperte'
          ? open.map((o) => (
              <li key={o.invoice.id} className={`row agenda ${o.days < 0 ? 'late' : o.days <= 7 ? 'soon' : ''}`}>
                <button className="agenda-main" onClick={() => setSelected(o.invoice.id)}>
                  <div className="row-title">{o.invoice.counterpart}</div>
                  <div className="row-sub">{o.invoice.doc_type === 'TD04' ? (o.invoice.direction === 'emessa' ? 'Nota di credito emessa' : 'Nota di credito ricevuta') : o.amount_cents > 0 ? 'Da incassare' : 'Da pagare'} · n. {o.invoice.number} · {o.days < 0 ? `scaduta da ${-o.days} gg` : o.days === 0 ? 'scade oggi' : `scade il ${formatDate(o.due)}`}</div>
                </button>
                <Money cents={o.amount_cents} signed />
              </li>
            ))
          : list.map((i) => (
              <li key={i.id} className="row">
                <button className="agenda-main" onClick={() => setSelected(i.id)}>
                  <div className="row-title">{i.counterpart}</div>
                  <div className="row-sub">n. {i.number} · {formatDate(i.date)} · {i.paid_date ? (i.direction === 'emessa' ? `incassata il ${formatDate(i.paid_date)}` : `pagata il ${formatDate(i.paid_date)}`) : 'aperta'}{i.doc_type !== 'TD01' ? ` · ${fpa.DOC_TYPES[i.doc_type] ?? i.doc_type}` : ''}</div>
                </button>
                <Money cents={i.total_cents} />
              </li>
            ))}
      </ul>
      {unknown && (
        <Sheet title="Di chi sono queste fatture?" onClose={() => setUnknown(null)}>
          <p>Non trovo la tua partita IVA in {unknown.length === 1 ? 'questa fattura' : `queste ${unknown.length} fatture`}. Aggiungila nel profilo, oppure dimmi tu:</p>
          <ul className="small">{unknown.slice(0, 4).map((u, k) => <li key={k}>{u.seller.name} → {u.buyer.name}, n. {u.number}</li>)}</ul>
          <div className="actions">
            <button className="btn" onClick={() => forceImport('ricevuta')}>Le ho ricevute</button>
            <button className="btn primary" onClick={() => forceImport('emessa')}>Le ho emesse io</button>
          </div>
        </Sheet>
      )}
      {selected != null && <InvoiceSheet id={selected} onClose={() => setSelected(null)} />}
    </>
  );
}

function InvoiceSheet({ id, onClose }: { id: number; onClose: () => void }) {
  const { db, toast } = useApp();
  const i = useQuery((d) => d.get<inv.Invoice>('SELECT * FROM invoices WHERE id = ?', [id]), [id]);
  const lines = useQuery((d) => inv.invoiceVat(d, id), [id]);
  const p = useQuery((d) => businessProfile(d));
  const jobs = useQuery((d) => work.listJobs(d));
  const candidates = useQuery((d) => (i && !i.paid_date ? inv.paymentCandidates(d, i, 100) : []), [i?.id, i?.paid_date]);
  const paidTx = useQuery((d) => (i?.paid_tx_id ? d.get<{ date: string; description: string }>('SELECT date, description FROM transactions WHERE id = ?', [i.paid_tx_id]) : undefined), [i?.paid_tx_id]);
  if (!i) return null;
  const emessa = i.direction === 'emessa';
  const cash = inv.cashAmount(i);
  return (
    <Sheet title={`${fpa.DOC_TYPES[i.doc_type] ?? 'Fattura'} n. ${i.number}`} onClose={onClose}>
      <p className="muted small">{emessa ? 'Emessa a' : 'Ricevuta da'} <b>{i.counterpart}</b>{i.counterpart_vat ? ` · P.IVA ${i.counterpart_vat}` : ''} · {formatDate(i.date)}</p>
      {i.description && <p className="small">{i.description}</p>}
      <table className="mini-table">
        <tbody>
          {lines.map((l, k) => (
            <tr key={k}><td>{l.nature ? `Senza IVA (${l.nature})` : `IVA ${l.rate.toLocaleString('it-IT')}%`}{l.esigibilita === 'S' ? ' · split payment' : ''}</td><td className="num">{formatCents(l.taxable_cents)}</td><td className="num">{formatCents(l.vat_cents)}</td></tr>
          ))}
          <tr><td><b>Totale</b></td><td /><td className="num"><b>{formatCents(i.total_cents)}</b></td></tr>
          {i.withholding_cents > 0 && <tr><td>Ritenuta d&rsquo;acconto</td><td /><td className="num">−{formatCents(i.withholding_cents)}</td></tr>}
        </tbody>
      </table>
      <div className="card">
        {i.paid_date ? (
          <>
            <p>{emessa ? 'Incassata' : 'Pagata'} il {formatDate(i.paid_date)}{paidTx ? ` · movimento “${paidTx.description}”` : inv.NO_CASH_TYPES.has(i.doc_type) ? ' · documento senza pagamento' : ' · segnata a mano'}</p>
            {!inv.NO_CASH_TYPES.has(i.doc_type) && <button className="btn small" onClick={() => inv.setPaid(db, i.id, null)}>Segna come aperta</button>}
          </>
        ) : (
          <>
            <p>{emessa ? 'Da incassare' : 'Da pagare'}: <b>{formatCents(cash)}</b>{i.due_date ? ` entro il ${formatDate(i.due_date)}` : ''}</p>
            {candidates.length > 0 && <p className="small muted">Movimenti che potrebbero essere il {emessa ? 'bonifico ricevuto' : 'pagamento'}:</p>}
            <ul className="list">
              {candidates.slice(0, 4).map((c) => (
                <li key={c.id} className="row">
                  <div><div className="row-title">{c.description}</div><div className="row-sub">{formatDate(c.date)} · {c.account}</div></div>
                  <div className="row-actions"><Money cents={c.amount_cents} signed /><button className="btn small" onClick={() => { inv.setPaid(db, i.id, { tx_id: c.id, date: c.date }); toast('Collegata.'); }}>È questo</button></div>
                </li>
              ))}
            </ul>
            <button className="btn small" onClick={() => inv.setPaid(db, i.id, { tx_id: null, date: todayIso() })}>Segna {emessa ? 'incassata' : 'pagata'} oggi</button>
          </>
        )}
      </div>
      {emessa && p?.regime === 'agri_art34' && (
        <Field label="Percentuale di compensazione (%)" hint="Per la detrazione forfettaria dell'IVA agricola.">
          <input inputMode="decimal" defaultValue={i.comp_rate != null ? String(i.comp_rate).replace('.', ',') : ''} onBlur={(e) => inv.updateInvoice(db, i.id, { comp_rate: e.target.value.trim() ? Number(e.target.value.replace(',', '.')) : null })} />
        </Field>
      )}
      {!emessa && p && tax.vatMode(p) === 'ordinaria' && (
        <Field label="IVA detraibile?" group>
          <Segmented label="IVA detraibile" value={i.vat_deductible ? 'si' : 'no'} onChange={(v) => inv.updateInvoice(db, i.id, { vat_deductible: v === 'si' ? 1 : 0 })} options={[{ value: 'si', label: 'Sì' }, { value: 'no', label: 'No' }]} />
        </Field>
      )}
      {jobs.length > 0 && (
        <Field label="Lavoro (appezzamento o commessa)">
          <Picker value={i.job_id} onChange={(v) => inv.updateInvoice(db, i.id, { job_id: v })} title="Lavoro" placeholder="Nessuno" options={[{ value: null, label: 'Nessuno' }, ...jobs.map((j) => ({ value: j.id as number | null, label: j.name }))]} />
        </Field>
      )}
      <div className="actions">
        <button className="btn danger" onClick={() => { inv.deleteInvoice(db, i.id); onClose(); }}>Elimina</button>
      </div>
    </Sheet>
  );
}

// ---------- IVA ----------

function YearNav({ year, setYear }: { year: number; setYear: (y: number) => void }) {
  return (
    <div className="cal-head card">
      <button className="btn small" onClick={() => setYear(year - 1)} aria-label="Anno prima">‹</button>
      <h2>{year}</h2>
      <button className="btn small" onClick={() => setYear(year + 1)} aria-label="Anno dopo">›</button>
    </div>
  );
}

function Thresholds() {
  const items = useQuery((d) => tax.thresholds(d));
  if (!items.length) return null;
  return (
    <ul className="list">
      {items.map((t) => <li key={t.text} className={`row alert ${t.level}`}><span>{t.text}</span></li>)}
    </ul>
  );
}

function Vat() {
  const today = todayIso();
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const p = useQuery((d) => businessProfile(d));
  const rows = useQuery((d) => tax.vatLiquidation(d, year), [year]);
  const flows = useQuery((d) => tax.yearFlows(d, year, today), [year, today]);
  const mode = tax.vatMode(p);
  if (mode === 'nessuna') {
    const esonero = p?.regime === 'agri_esonero';
    const R = tax.rulesFor(year).rules;
    const limit = esonero ? R.esoneroAgricolo : R.forfettario.soglia;
    const value = esonero ? flows.volume : flows.revenue;
    const pct = Math.min(100, Math.round((value / limit) * 100));
    return (
      <>
        <Thresholds />
        <div className="card">
          <p>{esonero ? 'Nel regime di esonero agricolo non liquidi l’IVA: le autofatture le emettono i tuoi clienti.' : 'Nel forfettario non applichi l’IVA e non la detrai: quella che paghi sugli acquisti è un costo.'}</p>
          <p className="small muted">{esonero ? 'Volume d’affari' : 'Ricavi incassati'} {year}: <b>{formatCents(value)}</b> su {formatCents(limit)}</p>
          <div className="meter"><div className={`meter-fill ${pct >= 100 ? 'm-over' : pct >= 80 ? 'm-warn' : 'good'}`} style={{ width: `${pct}%` }} /></div>
        </div>
      </>
    );
  }
  const due = rows?.reduce((s, r) => s + r.pay, 0) ?? 0;
  const lastCarry = rows?.at(-1)?.carry_out ?? 0;
  return (
    <>
      <Thresholds />
      <YearNav year={year} setYear={setYear} />
      <div className="kpis">
        <div className="kpi"><span className="kpi-label">IVA da versare nell&rsquo;anno</span><span className="kpi-value"><Money cents={due} /></span></div>
        <div className="kpi"><span className="kpi-label">Credito a fine anno</span><span className="kpi-value"><Money cents={Math.max(0, lastCarry)} /></span></div>
      </div>
      <ul className="list">
        {rows?.map((r) => (
          <li key={r.key} className={`row ${r.to < today && r.pay > 0 && r.due < today ? '' : ''}`}>
            <div>
              <div className="row-title">{r.label}</div>
              <div className="row-sub">
                vendite {formatCents(r.sales_vat)} · {mode === 'agricola' ? 'detrazione forfettaria' : 'acquisti'} {formatCents(r.purchase_vat)}
                {r.receipts ? ` · ${r.receipts} giorni di corrispettivi` : ''}{r.acconto ? ` · meno acconto ${formatCents(r.acconto)}` : ''}
                {r.carry_in > 0 ? ` · credito precedente ${formatCents(r.carry_in)}` : ''}{r.interest ? ` · interessi 1% ${formatCents(r.interest)}` : ''}
                {r.pay ? ` · F24 entro il ${formatDate(r.due)}` : r.carry_out > 0 ? ' · a credito' : r.carry_out < 0 ? ' · sotto 25,82 €, si somma al periodo dopo' : ''}
              </div>
            </div>
            <Money cents={r.pay ? -r.pay : r.carry_out > 0 ? r.carry_out : 0} signed />
          </li>
        ))}
      </ul>
      <AccontoIvaCard year={year} />
      <ReceiptsSection year={year} />
      <div className="help-inline"><Help>
        Calcolo dalle fatture caricate (per data della fattura) e dai corrispettivi. {mode === 'agricola' ? 'Regime speciale agricolo: l’IVA detraibile è forfettaria, pari all’imponibile venduto per la percentuale di compensazione; l’IVA sugli acquisti non si detrae.' : 'Tutta l’IVA sugli acquisti è considerata detraibile, salvo le fatture segnate come non detraibili.'} L&rsquo;acconto di dicembre è calcolato col metodo più conveniente tra storico e analitico: verificalo col consulente.
      </Help></div>
    </>
  );
}

// ---------- Tasse ----------

function Taxes({ openProfile }: { openProfile: () => void }) {
  const today = todayIso();
  const thisYear = Number(today.slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const [basis, setBasis] = useState<'proiezione' | 'finora'>('proiezione');
  const current = year === thisYear;
  const p = useQuery((d) => businessProfile(d));
  const est = useQuery((d) => tax.estimateYear(d, year, today, current && basis === 'proiezione'), [year, basis, today]);
  const flows = useQuery((d) => tax.yearFlows(d, year, today), [year, today]);
  const f24 = useQuery((d) => tax.f24Schedule(d, year, today), [year, today]);
  if (!p || !est) return null;
  const regime = REGIMES.find((r) => r.value === p.regime)?.label;
  return (
    <>
      <div className="notice small">
        Stime indicative con le regole fiscali {tax.rulesFor(year).year}{tax.rulesFor(year).status === 'provvisorie' ? ' (provvisorie)' : ''}, controllate il {new Date(tax.RULES_UPDATED).toLocaleDateString('it-IT')}: servono a mettere da parte i soldi giusti, non sono consulenza fiscale e non sostituiscono il commercialista.
      </div>
      <ReserveCard />
      <YearNav year={year} setYear={setYear} />
      {current && flows.days < 366 && est.kind !== 'agricolo' && (
        <div className="plan-tabs">
          <Segmented label="Base della stima" value={basis} onChange={setBasis} options={[{ value: 'proiezione', label: 'Proiezione a fine anno' }, { value: 'finora', label: 'Solo finora' }]} />
        </div>
      )}
      <div className="card summary">
        <p className="small muted">{regime} · {est.rate_label}</p>
        <table className="mini-table">
          <tbody>
            {est.kind !== 'agricolo' && <tr><td>Ricavi incassati</td><td className="num">{formatCents(est.revenue)}</td></tr>}
            {est.kind === 'irpef' && <tr><td>Costi pagati</td><td className="num">−{formatCents(est.costs)}</td></tr>}
            <tr><td>{est.kind === 'forfettario' ? 'Reddito (ricavi × coefficiente)' : est.kind === 'agricolo' ? 'Reddito agrario e dominicale rivalutati' : 'Reddito'}</td><td className="num">{formatCents(est.income)}</td></tr>
            <tr><td>Contributi</td><td className="num">{formatCents(est.contributions.total)}</td></tr>
            <tr><td>Imponibile</td><td className="num">{formatCents(est.taxable)}</td></tr>
            <tr><td>{est.kind === 'forfettario' ? 'Imposta sostitutiva' : 'IRPEF dovuta per l’impresa'}</td><td className="num">{formatCents(est.tax)}</td></tr>
            {est.surtax > 0 && <tr><td>Addizionali</td><td className="num">{formatCents(est.surtax)}</td></tr>}
            <tr><td><b>Totale tasse e contributi</b></td><td className="num"><b>{formatCents(est.total)}</b></td></tr>
          </tbody>
        </table>
        {/* non "da mettere da parte": la cifra mensile vera, legata alle date degli F24, è nel salvadanaio sopra */}
        <p className="reserve">In media fanno <b>{formatCents(tax.monthlyReserve(est))}</b> al mese sull&rsquo;anno</p>
      </div>
      {est.notes.length > 0 && (
        <ul className="small muted notes">{est.notes.map((n) => <li key={n}>{n}</li>)}</ul>
      )}
      <h3>Versamenti F24 del {year}</h3>
      {!f24.length ? <Empty>Nessun versamento stimato per quest&rsquo;anno.</Empty> : (
        <ul className="list">
          {f24.map((f) => (
            <li key={f.date + f.title} className={`row ${f.date < today ? 'past' : ''}`}>
              <div>
                <div className="row-title">{f.title}</div>
                <div className="row-sub">{formatDate(f.date)}{f.estimated ? ' · stima' : ''}</div>
              </div>
              <Money cents={-f.cents} />
            </li>
          ))}
        </ul>
      )}
      <PropertiesSection scope="impresa" />
      <div className="help-inline"><button className="link" onClick={openProfile}>Completa il profilo ›</button><Help>
        Stime con le regole 2026 per capire quanto accantonare, non sostituiscono la dichiarazione. Gli acconti seguono il metodo storico; il saldo dell&rsquo;anno prima è l&rsquo;imposta meno gli acconti già versati (inseriscili nel profilo). L&rsquo;IMU degli immobili di casa è in Conti. Le scadenze compaiono anche in Piano › Scadenze.
      </Help></div>
    </>
  );
}

// ---------- Salvadanaio delle tasse ----------

function ReserveCard() {
  const { db, toast } = useApp();
  const today = todayIso();
  const st = useQuery((d) => tax.reserveStatus(d, today), [today]);
  const [move, setMove] = useState<'in' | 'out' | null>(null);
  const [amount, setAmount] = useState('');
  if (!st) return null;
  const pct = st.needed_12m ? Math.min(100, Math.round((st.balance / st.needed_12m) * 100)) : 100;
  function saveMove() {
    const c = inputToCents(amount);
    if (!c || c <= 0) return;
    tax.addReserveMove(db, move === 'in' ? c : -c, today, move === 'in' ? 'accantonamento' : 'F24 pagato');
    toast(move === 'in' ? 'Messo da parte.' : 'Tolto dal salvadanaio.');
    setMove(null);
  }
  return (
    <div className={`card reserve-card ${st.level}`}>
      <h3><PiggyBank size={15} strokeWidth={1.7} aria-hidden="true" /> Salvadanaio delle tasse</h3>
      <div className="kpi-value"><Money cents={st.balance} /></div>
      <p className="small muted">Impegnati per le tasse sul conto dell&rsquo;impresa · servono {formatCents(st.needed_12m)} nei prossimi 12 mesi</p>
      <div className="meter"><div className={`meter-fill ${st.level === 'scoperto' ? 'm-over' : st.level === 'indietro' ? 'm-warn' : 'good'}`} style={{ width: `${pct}%` }} /></div>
      {st.monthly > 0 ? (
        <p className="reserve">Metti da parte <b>{formatCents(st.monthly)}</b> al mese{st.binding ? ` per avere i soldi per: ${st.binding.title} (${formatDate(st.binding.date)})` : ''}.</p>
      ) : (
        <p className="reserve">Ci sono già i soldi per tutti gli F24 dei prossimi 12 mesi.</p>
      )}
      {st.next && (
        <p className={`small ${st.shortfall_next > 0 && st.level === 'scoperto' ? 'neg' : ''}`}>
          Prossimo: {st.next.title}, {formatDate(st.next.date)}{st.shortfall_next > 0 ? ` · mancano ${formatCents(st.shortfall_next)}` : ''}
        </p>
      )}
      <p className="small">Saldo dei conti dell&rsquo;impresa {formatCents(st.business_liquid)} · liberi davvero <b className={st.free < 0 ? 'neg' : ''}>{formatCents(st.free)}</b></p>
      <div className="actions left">
        <button className="btn primary" onClick={() => { setAmount(centsToInput(st.monthly || 10000)); setMove('in'); }}>+ Metti da parte</button>
        <button className="btn" onClick={() => { setAmount(st.next ? centsToInput(st.next.cents) : ''); setMove('out'); }}>Pagato un F24</button>
      </div>
      {move && (
        <Sheet title={move === 'in' ? 'Metti da parte' : 'Pagato un F24'} onClose={() => setMove(null)}>
          <Field label="Importo (€)"><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus /></Field>
          <p className="muted small">{move === 'in' ? 'I soldi restano sul conto: l’app li considera impegnati per le tasse.' : 'L’importo esce dalla quota messa da parte.'}</p>
          <div className="actions"><button className="btn primary" onClick={saveMove}>Salva</button></div>
        </Sheet>
      )}
    </div>
  );
}
