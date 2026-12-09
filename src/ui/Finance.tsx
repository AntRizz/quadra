import { useState } from 'react';
import { AccountSelect, Empty, Field, Money, Picker, Segmented, Sheet, centsToInput, inputToCents, useApp, useQuery, Help } from './common';
import { LoanEditor } from './Wealth';
import { AidsSection } from './Aids';
import * as fin from '../domain/finance';
import * as plan from '../domain/planRepo';
import { formatDate, formatMonth, todayIso } from '../domain/dates';
import { formatCents } from './privacy';

/** Sezione Finanza dell'impresa: indicatori, cash flow, fidi, finanziamenti, beni e ammortamenti. */
export function FinanceView() {
  return (
    <>
      <Indicators />
      <CashFlow />
      <AidsSection />
      <CreditLines />
      <BusinessLoans />
      <Assets />
      <div className="help-inline"><Help>Valori gestionali per cassa, calcolati dai movimenti e dai dati che inserisci. Bilancio, ammortamenti fiscali e Centrale Rischi restano da verificare col consulente e con la banca.</Help></div>
    </>
  );
}

function Indicators() {
  const ind = useQuery((d) => fin.indicators(d));
  return (
    <div className="card">
      <h3>Come sta l&rsquo;impresa</h3>
      <ul className="list ind-list">
        {ind.map((i) => (
          <li key={i.key} className={`row ind ${i.level}`}>
            <div>
              <div className="row-title"><span className={`lamp small ${i.level === 'ok' ? 'verde' : i.level === 'critico' ? 'rosso' : i.level === 'attenzione' ? 'arancio' : 'verde'}`} aria-hidden="true" /> {i.label}</div>
              <div className="row-sub">{i.hint}</div>
            </div>
            <b className="ind-value">{i.value}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

function CashFlow() {
  const [sc, setSc] = useState<fin.ScenarioKey>('previsto');
  const f = useQuery((d) => fin.cashForecast(d, 12, undefined, fin.scenarioOf(d, sc)), [sc]);
  const mins = useQuery((d) => (['peggiore', 'previsto', 'migliore'] as fin.ScenarioKey[]).map((k) => ({ k, min: fin.cashForecast(d, 12, undefined, fin.scenarioOf(d, k)).min })));
  const set = useQuery((d) => fin.scenarios(d));
  const [editSc, setEditSc] = useState(false);
  const [open, setOpen] = useState<fin.CashMonth | null>(null);
  const max = Math.max(1, ...f.months.map((m) => Math.abs(m.end)), Math.abs(f.start));
  return (
    <div className="card">
      <h3>Cash flow dei prossimi 12 mesi</h3>
      <Segmented<fin.ScenarioKey> label="Scenario" value={sc} onChange={setSc} options={[{ value: 'peggiore', label: 'Peggiore' }, { value: 'previsto', label: 'Previsto' }, { value: 'migliore', label: 'Migliore' }]} />
      <table className="mini-table scen-table">
        <tbody>
          {mins.map(({ k, min }) => (
            <tr key={k} className={k === sc ? 'sel' : ''}>
              <td>{k === 'peggiore' ? `Peggiore (incassi ${set.peggiore.in_pct}%, spese +${set.peggiore.out_pct}%, clienti +${set.peggiore.delay_days} gg)` : k === 'migliore' ? `Migliore (incassi +${set.migliore.in_pct}%, spese ${set.migliore.out_pct}%)` : 'Previsto'}</td>
              <td className="num">{min ? <>min <Money cents={min.end} /> a {formatMonth(min.month).split(' ')[0]}</> : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="link small" onClick={() => setEditSc(true)}>Cambia le ipotesi degli scenari ›</button>
      <p className="small muted">
        Oggi sui conti dell&rsquo;impresa {formatCents(f.start)}{f.credit_available ? ` · fidi disponibili ${formatCents(f.credit_available)}` : ''}. Medie degli ultimi 3 mesi: incassi {formatCents(f.avg_in)}, spese {formatCents(f.avg_out)}, prelievi {formatCents(f.owner_draw)} al mese.
      </p>
      {f.min && (
        <p className={`reserve ${f.min.end < 0 ? (f.min.with_credit < 0 ? 'neg' : 'warn') : ''}`}>
          {f.min.end >= 0
            ? `Il punto più basso è a ${formatMonth(f.min.month)}: ${formatCents(f.min.end)}.`
            : f.min.with_credit >= 0
              ? `A ${formatMonth(f.min.month)} si va sotto di ${formatCents(-f.min.end)}: lo coprono i fidi.`
              : `A ${formatMonth(f.min.month)} mancano ${formatCents(-f.min.with_credit)} anche usando i fidi.`}
        </p>
      )}
      <div className="cf-bars" role="list">
        {f.months.map((m) => (
          <button key={m.month} role="listitem" className="cf-bar" onClick={() => setOpen(m)} aria-label={`${formatMonth(m.month)}: ${formatCents(m.end)}`}>
            <span className="cf-track"><span className={`cf-fill ${m.end < 0 ? 'neg' : ''}`} style={{ height: `${Math.round((Math.abs(m.end) / max) * 100)}%` }} /></span>
            <span className="cf-label">{formatMonth(m.month).split(' ')[0]}</span>
          </button>
        ))}
      </div>
      <p className="small muted">Tocca un mese per il dettaglio.</p>
      {editSc && <ScenarioEditor onClose={() => setEditSc(false)} />}
      {open && (
        <Sheet title={`Cash flow · ${formatMonth(open.month)}`} onClose={() => setOpen(null)}>
          <table className="mini-table">
            <tbody>
              <tr><td>Inizio mese</td><td className="num">{formatCents(open.start)}</td></tr>
              {open.detail.map((d) => <tr key={d.label}><td>{d.label}</td><td className="num"><Money cents={d.cents} signed /></td></tr>)}
              <tr><td><b>Fine mese</b></td><td className="num"><b>{formatCents(open.end)}</b></td></tr>
              <tr><td>Con i fidi disponibili</td><td className="num">{formatCents(open.with_credit)}</td></tr>
            </tbody>
          </table>
        </Sheet>
      )}
    </div>
  );
}

function CreditLines() {
  const lines = useQuery((d) => fin.listCredit(d));
  const [editing, setEditing] = useState<fin.CreditStatus | 'new' | null>(null);
  return (
    <>
      <div className="page-head"><h3>Fidi e linee di credito</h3><button className="btn small" onClick={() => setEditing('new')}>+ Fido</button></div>
      {!lines.length ? <Empty>Scoperto di conto, anticipo fatture, SBF: segna l&rsquo;accordato e l&rsquo;app ti dice quanto usi, quanto costa e quando scade.</Empty> : (
        <ul className="list card">
          {lines.map((c) => (
            <li key={c.id}>
              <button className="row agenda-main" onClick={() => setEditing(c)}>
                <div style={{ flex: 1 }}>
                  <div className="row-title">{c.name}{c.bank ? ` · ${c.bank}` : ''}</div>
                  <div className="meter"><div className={`meter-fill ${c.usage > 0.9 ? 'm-over' : c.usage > 0.7 ? 'm-warn' : 'good'}`} style={{ width: `${Math.min(100, Math.round(c.usage * 100))}%` }} /></div>
                  <div className="row-sub">
                    usati {formatCents(c.used)} di {formatCents(c.limit_cents)} · costo circa {formatCents(c.yearly_cost)}/anno
                    {c.days_to_expiry != null ? (c.days_to_expiry < 0 ? ` · scaduto il ${formatDate(c.expiry!)}` : ` · scade il ${formatDate(c.expiry!)}`) : ''}
                  </div>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
      {editing && <CreditEditor line={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function CreditEditor({ line, onClose }: { line: fin.CreditStatus | null; onClose: () => void }) {
  const { db } = useApp();
  const [name, setName] = useState(line?.name ?? '');
  const [kind, setKind] = useState<fin.CreditKind>(line?.kind ?? 'scoperto');
  const [bank, setBank] = useState(line?.bank ?? '');
  const [account, setAccount] = useState<number | null>(line?.account_id ?? null);
  const [limit, setLimit] = useState(line ? centsToInput(line.limit_cents) : '');
  const [used, setUsed] = useState(line?.used_cents != null ? centsToInput(line.used_cents) : '');
  const [rate, setRate] = useState(line ? String(line.rate).replace('.', ',') : '');
  const [fee, setFee] = useState(line ? String(line.fee_rate).replace('.', ',') : '');
  const [expiry, setExpiry] = useState(line?.expiry ?? '');
  const [error, setError] = useState<string | null>(null);
  const num = (s: string) => Number(s.replace(',', '.')) || 0;
  function save() {
    const l = inputToCents(limit);
    if (!name.trim() || !l) return setError('Servono un nome e l’importo accordato.');
    fin.saveCredit(db, { name, kind, bank, account_id: account, limit_cents: l, used_cents: kind === 'scoperto' && account ? null : inputToCents(used), rate: num(rate), fee_rate: num(fee), expiry: expiry || null, notes: null }, line?.id);
    onClose();
  }
  return (
    <Sheet title={line ? 'Modifica fido' : 'Nuovo fido'} onClose={onClose}>
      <Field label="Nome"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="es. Fido di cassa" /></Field>
      <Field label="Tipo"><Picker value={kind} onChange={setKind} title="Tipo" options={fin.CREDIT_KINDS.map((k) => ({ value: k.value, label: k.label }))} /></Field>
      <Field label="Banca"><input value={bank} onChange={(e) => setBank(e.target.value)} /></Field>
      <Field label="Conto" hint={kind === 'scoperto' ? 'Lo scoperto usato si legge dal saldo negativo di questo conto.' : 'Facoltativo.'}><AccountSelect value={account} onChange={setAccount} placeholder="Nessuno" /></Field>
      <div className="grid2">
        <Field label="Accordato (€)"><input inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} /></Field>
        {!(kind === 'scoperto' && account) && <Field label="Utilizzato oggi (€)"><input inputMode="decimal" value={used} onChange={(e) => setUsed(e.target.value)} /></Field>}
      </div>
      <div className="grid2">
        <Field label="Tasso (TAN %)"><input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="es. 7,5" /></Field>
        <Field label="Commissione fondi (% annua)" hint="CDF sull’accordato, al massimo 2% l’anno."><input inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} placeholder="es. 2" /></Field>
      </div>
      <Field label="Scadenza o revisione"><input type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} /></Field>
      {error && <p className="error">{error}</p>}
      <div className="actions">
        {line && <button className="btn danger" onClick={() => { fin.deleteCredit(db, line.id); onClose(); }}>Elimina</button>}
        <button className="btn primary" onClick={save}>Salva</button>
      </div>
    </Sheet>
  );
}

function BusinessLoans() {
  const loans = useQuery((d) => fin.businessLoans(d));
  const all = useQuery((d) => plan.loansWithStatus(d));
  const [editing, setEditing] = useState<plan.LoanWithStatus | 'new' | null>(null);
  const residual = loans.reduce((s, l) => s + l.status.residual_cents, 0);
  return (
    <>
      <div className="page-head"><h3>Mutui e finanziamenti</h3><button className="btn small" onClick={() => setEditing('new')}>+ Finanziamento</button></div>
      {!loans.length ? <Empty>Mutui, prestiti agrari, chirografari e leasing dell&rsquo;impresa, con rate mensili, semestrali o annuali.</Empty> : (
        <ul className="list card">
          {loans.map(({ loan, status }) => (
            <li key={loan.id}>
              <button className="row agenda-main" onClick={() => setEditing(all.find((x) => x.id === loan.id) ?? null)}>
                <div style={{ flex: 1 }}>
                  <div className="row-title">{loan.name}{loan.lender ? ` · ${loan.lender}` : ''}</div>
                  <div className="meter"><div className="meter-fill good" style={{ width: `${Math.round(status.progress * 100)}%` }} /></div>
                  <div className="row-sub">residuo {formatCents(status.residual_cents)}{status.next ? ` · prossima rata ${formatCents(status.next.payment_cents)} il ${formatDate(status.next.date)}` : ' · estinto'}</div>
                </div>
              </button>
            </li>
          ))}
          <li className="row"><span>Debito residuo totale</span><b>{formatCents(residual)}</b></li>
        </ul>
      )}
      {editing && <LoanEditor loan={editing === 'new' ? null : editing} defaultScope="impresa" onClose={() => setEditing(null)} />}
    </>
  );
}

function Assets() {
  const year = Number(todayIso().slice(0, 4));
  const list = useQuery((d) => fin.listAssets(d, year), [year]);
  const [editing, setEditing] = useState<fin.Asset | 'new' | null>(null);
  const quota = list.reduce((s, a) => s + a.quota_year, 0);
  const residual = list.filter((a) => !a.asset.sold_date).reduce((s, a) => s + a.residual, 0);
  return (
    <>
      <div className="page-head"><h3>Beni e ammortamenti</h3><button className="btn small" onClick={() => setEditing('new')}>+ Bene</button></div>
      {!list.length ? <Empty>Trattori, impianti, attrezzature, vigneti: l&rsquo;app calcola la quota di ammortamento di ogni anno e il valore che resta.</Empty> : (
        <ul className="list card">
          {list.map(({ asset, quota_year, residual: r }) => (
            <li key={asset.id}>
              <button className="row agenda-main" onClick={() => setEditing(asset)}>
                <div>
                  <div className="row-title">{asset.name}</div>
                  <div className="row-sub">{fin.ASSET_CATEGORIES.find((c) => c.value === asset.category)?.label ?? asset.category} · {formatCents(asset.cost_cents)} del {formatDate(asset.purchase_date)} · {asset.rate.toLocaleString('it-IT')}%{asset.sold_date ? ` · venduto il ${formatDate(asset.sold_date)}` : ''}</div>
                </div>
                <div className="num-col"><div className="small muted">quota {year}</div><b>{formatCents(quota_year)}</b><div className="small muted">resta {formatCents(r)}</div></div>
              </button>
            </li>
          ))}
          <li className="row"><span>Ammortamenti {year}</span><b>{formatCents(quota)}</b></li>
          <li className="row"><span>Valore da ammortizzare</span><b>{formatCents(residual)}</b></li>
        </ul>
      )}
      {editing && <AssetEditor asset={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function AssetEditor({ asset, onClose }: { asset: fin.Asset | null; onClose: () => void }) {
  const { db } = useApp();
  const loans = useQuery((d) => fin.businessLoans(d));
  const [name, setName] = useState(asset?.name ?? '');
  const [category, setCategory] = useState(asset?.category ?? 'macchine_agricole');
  const [date, setDate] = useState(asset?.purchase_date ?? todayIso());
  const [cost, setCost] = useState(asset ? centsToInput(asset.cost_cents) : '');
  const [rate, setRate] = useState(asset ? String(asset.rate).replace('.', ',') : String(fin.ASSET_CATEGORIES[0].rate));
  const [loan, setLoan] = useState<number | null>(asset?.loan_id ?? null);
  const [sold, setSold] = useState(asset?.sold_date ?? '');
  const [sale, setSale] = useState(asset?.sale_cents != null ? centsToInput(asset.sale_cents) : '');
  const [error, setError] = useState<string | null>(null);
  const c = inputToCents(cost);
  const r = Number(rate.replace(',', '.'));
  const preview = c && r > 0 ? fin.depreciation({ cost_cents: c, rate: r, purchase_date: date, sold_date: sold || null }) : [];
  function save() {
    if (!name.trim() || !c || !(r > 0)) return setError('Servono nome, costo e aliquota.');
    fin.saveAsset(db, { name, category, purchase_date: date, cost_cents: c, rate: r, loan_id: loan, sold_date: sold || null, sale_cents: sold ? inputToCents(sale) : null, notes: null }, asset?.id);
    onClose();
  }
  return (
    <Sheet title={asset ? 'Modifica bene' : 'Nuovo bene strumentale'} onClose={onClose}>
      <Field label="Nome"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="es. Trattore 90 CV" /></Field>
      <Field label="Tipo">
        <Picker value={category} onChange={(v) => { setCategory(v); setRate(String(fin.ASSET_CATEGORIES.find((x) => x.value === v)?.rate ?? 10).replace('.', ',')); }} title="Tipo di bene" options={fin.ASSET_CATEGORIES.map((x) => ({ value: x.value, label: `${x.label} (${x.rate}%)` }))} />
      </Field>
      <div className="grid2">
        <Field label="Costo (€)" hint="Senza IVA se la detrai."><input inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} /></Field>
        <Field label="Aliquota (%)" hint="Indicativa: verificala col consulente."><input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} /></Field>
      </div>
      <Field label="Data di acquisto"><input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
      {loans.length > 0 && (
        <Field label="Pagato con un finanziamento">
          <Picker value={loan} onChange={setLoan} title="Finanziamento" placeholder="Nessuno" options={[{ value: null as number | null, label: 'Nessuno' }, ...loans.map((l) => ({ value: l.loan.id as number | null, label: l.loan.name }))]} />
        </Field>
      )}
      <div className="grid2">
        <Field label="Venduto il"><input type="date" value={sold} onChange={(e) => setSold(e.target.value)} /></Field>
        {sold && <Field label="Prezzo di vendita (€)"><input inputMode="decimal" value={sale} onChange={(e) => setSale(e.target.value)} /></Field>}
      </div>
      {preview.length > 0 && (
        <p className="card soft small">Primo anno {formatCents(preview[0].quota)} (metà aliquota), poi {formatCents(preview[1]?.quota ?? 0)} l&rsquo;anno · ammortizzato del tutto nel {preview.at(-1)!.year}.</p>
      )}
      {error && <p className="error">{error}</p>}
      <div className="actions">
        {asset && <button className="btn danger" onClick={() => { fin.deleteAsset(db, asset.id); onClose(); }}>Elimina</button>}
        <button className="btn primary" onClick={save}>Salva</button>
      </div>
    </Sheet>
  );
}

function ScenarioEditor({ onClose }: { onClose: () => void }) {
  const { db } = useApp();
  const cur = fin.scenarios(db);
  const [v, setV] = useState({
    pIn: String(cur.peggiore.in_pct), pOut: String(cur.peggiore.out_pct), pDel: String(cur.peggiore.delay_days),
    mIn: String(cur.migliore.in_pct), mOut: String(cur.migliore.out_pct),
  });
  const n = (s: string) => Number(s.replace(',', '.')) || 0;
  const f = (k: keyof typeof v, label: string, hint?: string) => (
    <Field label={label} hint={hint}><input inputMode="decimal" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></Field>
  );
  function save() {
    fin.saveScenario(db, 'peggiore', { in_pct: n(v.pIn), out_pct: n(v.pOut), delay_days: Math.max(0, Math.round(n(v.pDel))) });
    fin.saveScenario(db, 'migliore', { in_pct: n(v.mIn), out_pct: n(v.mOut), delay_days: 0 });
    onClose();
  }
  return (
    <Sheet title="Ipotesi degli scenari" onClose={onClose}>
      <h3>Peggiore</h3>
      <div className="grid2">{f('pIn', 'Incassi (%)', 'es. -20')}{f('pOut', 'Spese (%)', 'es. 10')}</div>
      {f('pDel', 'Ritardo dei clienti (giorni)')}
      <h3>Migliore</h3>
      <div className="grid2">{f('mIn', 'Incassi (%)', 'es. 10')}{f('mOut', 'Spese (%)', 'es. -5')}</div>
      <div className="help-inline"><Help>F24 e rate dei finanziamenti restano fissi in tutti gli scenari.</Help></div>
      <div className="actions">
        <button className="btn" onClick={() => { fin.saveScenario(db, 'peggiore', fin.DEFAULT_SCENARIOS.peggiore); fin.saveScenario(db, 'migliore', fin.DEFAULT_SCENARIOS.migliore); onClose(); }}>Valori di partenza</button>
        <button className="btn primary" onClick={save}>Salva</button>
      </div>
    </Sheet>
  );
}
