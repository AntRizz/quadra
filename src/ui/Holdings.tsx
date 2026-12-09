// Titoli di un conto di investimento: posizioni con prezzo medio di carico (PMA), plusvalenze, dividendi,
// ripartizione per tipo di strumento. Le operazioni non muovono soldi nel conto: lì restano versamenti e prelievi.
import { useState } from 'react';
import { Empty, Field, Money, Picker, Segmented, Sheet, inputToCents, useApp, useQuery, Help } from './common';
import * as h from '../domain/holdings';
import * as inv from '../domain/investRepo';
import { formatDate, todayIso } from '../domain/dates';
import { formatCents } from './privacy';

const eur = (x: number | null) => (x == null ? '—' : x.toLocaleString('it-IT', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 4 }));
const pct = (x: number | null) => (x == null ? '—' : `${x >= 0 ? '+' : ''}${(x * 100).toLocaleString('it-IT', { maximumFractionDigits: 1, minimumFractionDigits: 1 })}%`);
const COLORS = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)', 'var(--s7)', 'var(--s8)'];

/** Numero con virgola o punto (quote e prezzi possono avere più di due decimali). */
function toNumber(s: string): number | null {
  const t = s.trim().replace(/\s/g, '');
  if (!t) return null;
  const norm = /,\d+$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  const n = Number(norm);
  return Number.isFinite(n) ? n : null;
}

export function Allocation({ items }: { items: h.PortfolioSummary['allocation'] }) {
  if (!items.length) return null;
  return (
    <>
      <div className="alloc" role="img" aria-label={items.map((a) => `${a.label} ${Math.round(a.share * 100)}%`).join(', ')}>
        {items.map((a, i) => <span key={a.asset_class} style={{ width: `${a.share * 100}%`, background: COLORS[i % COLORS.length] }} />)}
      </div>
      <div className="alloc-legend">
        {items.map((a, i) => (
          <span key={a.asset_class}><i style={{ background: COLORS[i % COLORS.length] }} />{a.label} {Math.round(a.share * 100)}% · {formatCents(a.value_cents)}</span>
        ))}
      </div>
    </>
  );
}

export function HoldingsPanel({ accountId }: { accountId: number }) {
  const { db, toast } = useApp();
  const pos = useQuery((d) => h.positions(d, accountId), [accountId]);
  const sum = useQuery((d) => h.portfolioSummary(d, accountId), [accountId]);
  const ops = useQuery((d) => h.listOps(d, accountId), [accountId]);
  const [adding, setAdding] = useState(false);
  const [pricing, setPricing] = useState(false);
  const [showOps, setShowOps] = useState(false);

  function useAsValue() {
    inv.setValuation(db, accountId, todayIso(), sum.value_cents);
    toast('Valore del conto aggiornato con il valore dei titoli.');
  }

  return (
    <>
      <div className="actions left">
        <button className="btn primary small" onClick={() => setAdding(true)}>+ Operazione</button>
        {pos.length > 0 && <button className="btn small" onClick={() => setPricing(true)}>Aggiorna prezzi</button>}
        {pos.length > 0 && <button className="btn small" onClick={useAsValue}>Usa come valore del conto</button>}
      </div>
      {!ops.length && <Empty>Registra acquisti, vendite e dividendi per avere quote, prezzo medio di carico e plusvalenze titolo per titolo.</Empty>}
      {ops.length > 0 && (
        <>
          <div className="kpis">
            <div className="kpi"><span className="kpi-label">Valore titoli</span><span className="kpi-value">{formatCents(sum.value_cents)}</span></div>
            <div className="kpi"><span className="kpi-label">Costo di carico</span><span className="kpi-value">{formatCents(sum.cost_cents)}</span></div>
            <div className="kpi"><span className="kpi-label">Plus/minus latente</span><span className={`kpi-value ${sum.unrealized_cents >= 0 ? 'pos' : 'neg'}`}>{formatCents(sum.unrealized_cents)}</span></div>
            <div className="kpi"><span className="kpi-label">Realizzato + dividendi</span><span className="kpi-value">{formatCents(sum.realized_cents + sum.dividends_cents)}</span></div>
          </div>
          <Allocation items={sum.allocation} />
          <div className="grid-wrap" style={{ marginTop: 10 }}>
            <table className="grid">
              <thead>
                <tr><th>Titolo</th><th>Tipo</th><th className="num">Quote</th><th className="num">PMA</th><th className="num">Prezzo</th><th className="num">Valore</th><th className="num">Risultato</th><th /></tr>
              </thead>
              <tbody>
                {pos.map((p) => (
                  <tr key={p.symbol}>
                    <td><b>{p.symbol}</b>{p.name ? <div className="small muted">{p.name}</div> : null}</td>
                    <td>{h.classLabel(p.asset_class)}</td>
                    <td className="num">{h.fmtQty(p.quantity)}</td>
                    <td className="num">{eur(p.pma)}</td>
                    <td className="num">{eur(p.price)}{p.price_date ? <div className="small muted">{formatDate(p.price_date)}</div> : null}</td>
                    <td className="num">{formatCents(p.value_cents)}</td>
                    <td className={`num ${p.unrealized_cents >= 0 ? 'in' : ''}`}><Money cents={p.unrealized_cents} signed /><div className="small muted">{pct(p.unrealized_pct)}</div></td>
                    <td>
                      <button
                        className="btn small"
                        aria-label={`Elimina ${p.symbol}`}
                        onClick={() => {
                          if (!window.confirm(`Togliere ${p.symbol} e tutte le sue operazioni da questo conto? Non si può annullare.`)) return;
                          h.deleteSymbol(db, accountId, p.symbol);
                          toast(`${p.symbol} eliminato.`);
                        }}
                      >✕</button>
                    </td>
                  </tr>
                ))}
                {!pos.length && <tr><td colSpan={8} className="muted">Nessun titolo in portafoglio: hai venduto tutto.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="help-inline"><Help>PMA con il costo medio ponderato, commissioni d&rsquo;acquisto comprese. Valori lordi: sulle plusvalenze si paga il 26% (12,5% sui titoli di Stato).</Help></div>
          <button className="link" onClick={() => setShowOps((v) => !v)}>{showOps ? 'Nascondi' : 'Mostra'} le {ops.length} operazioni</button>
          {showOps && <OpsList ops={ops} />}
        </>
      )}
      {adding && <OpEditor accountId={accountId} onClose={() => setAdding(false)} />}
      {pricing && <PriceEditor symbols={pos.map((p) => p.symbol)} onClose={() => setPricing(false)} />}
    </>
  );
}

function OpsList({ ops }: { ops: h.HoldingOp[] }) {
  const { db, toast } = useApp();
  const all = h.positionsFromOps(ops);
  return (
    <div className="grid-wrap">
      <table className="grid">
        <thead><tr><th>Data</th><th>Tipo</th><th>Titolo</th><th className="num">Quote</th><th className="num">Prezzo</th><th className="num">Importo</th><th /></tr></thead>
        <tbody>
          {ops.map((o) => (
            <tr key={o.id}>
              <td>{formatDate(o.date)}</td>
              <td>{o.kind}</td>
              <td>{o.symbol}</td>
              <td className="num">{o.kind === 'dividendo' ? '' : h.fmtQty(o.quantity)}</td>
              <td className="num">{o.kind === 'dividendo' ? '' : eur(o.price)}</td>
              <td className="num">{o.kind === 'dividendo' ? formatCents(o.amount_cents ?? 0) : formatCents(Math.round(o.quantity * o.price * 100) + (o.kind === 'acquisto' ? o.fees_cents : -o.fees_cents))}</td>
              <td>
                <button
                  className="btn small"
                  aria-label={`Elimina operazione del ${formatDate(o.date)}`}
                  onClick={() => {
                    try {
                      h.deleteOp(db, o.id);
                    } catch (e) {
                      toast(e instanceof Error ? e.message : String(e));
                    }
                  }}
                >✕</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {all.some((p) => p.realized_cents) && (
        <p className="small" style={{ padding: '6px 10px' }}>
          Plus/minus realizzate: {all.filter((p) => p.realized_cents).map((p) => `${p.symbol} ${formatCents(p.realized_cents)}`).join(' · ')}
        </p>
      )}
    </div>
  );
}

function OpEditor({ accountId, onClose }: { accountId: number; onClose: () => void }) {
  const { db, toast } = useApp();
  const known = useQuery((d) => h.listSecurities(d));
  const [kind, setKind] = useState<h.OpKind>('acquisto');
  const [symbol, setSymbol] = useState('');
  const [name, setName] = useState('');
  const [cls, setCls] = useState<h.AssetClass>('etf');
  const [date, setDate] = useState(todayIso());
  const [qty, setQty] = useState('');
  const [price, setPrice] = useState('');
  const [fees, setFees] = useState('');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const existing = known.find((s) => s.symbol.toLowerCase() === symbol.trim().toLowerCase());

  function save() {
    try {
      h.addOp(db, {
        account_id: accountId,
        date,
        kind,
        symbol,
        name: name || null,
        asset_class: existing && !name ? existing.asset_class : cls,
        quantity: toNumber(qty) ?? 0,
        price: toNumber(price) ?? 0,
        fees_cents: fees ? inputToCents(fees) ?? -1 : 0,
        amount_cents: kind === 'dividendo' ? inputToCents(amount) : null,
      });
      toast('Operazione registrata.');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <Sheet title="Nuova operazione" onClose={onClose}>
      <Segmented<h.OpKind> label="Tipo" value={kind} onChange={setKind} options={[{ value: 'acquisto', label: 'Acquisto' }, { value: 'vendita', label: 'Vendita' }, { value: 'dividendo', label: 'Dividendo / cedola' }]} />
      <div className="grid2">
        <Field label="Simbolo o ISIN" hint={existing ? existing.name ?? undefined : 'es. VWCE o IE00BK5BQT80'}>
          <input list="known-securities" value={symbol} onChange={(e) => setSymbol(e.target.value)} autoCapitalize="characters" />
          <datalist id="known-securities">{known.map((s) => <option key={s.symbol} value={s.symbol}>{s.name}</option>)}</datalist>
        </Field>
        <Field label="Data"><input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
      </div>
      {!existing && (
        <div className="grid2">
          <Field label="Nome (facoltativo)"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="es. Vanguard FTSE All-World" /></Field>
          <Field label="Tipo di strumento">
            <Picker value={cls} onChange={setCls} title="Tipo di titolo" options={h.ASSET_CLASSES.map((c) => ({ value: c.value, label: c.label }))} />
          </Field>
        </div>
      )}
      {kind === 'dividendo' ? (
        <Field label="Importo incassato (€)"><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
      ) : (
        <div className="grid2">
          <Field label="Quote"><input inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
          <Field label="Prezzo per quota (€)"><input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
          <Field label="Commissioni (€)"><input inputMode="decimal" value={fees} onChange={(e) => setFees(e.target.value)} placeholder="0,00" /></Field>
        </div>
      )}
      {error && <p className="error">{error}</p>}
      <button className="btn primary wide" onClick={save}>Registra</button>
    </Sheet>
  );
}

function PriceEditor({ symbols, onClose }: { symbols: string[]; onClose: () => void }) {
  const { db, toast } = useApp();
  const sec = useQuery((d) => h.listSecurities(d).filter((s) => symbols.includes(s.symbol)));
  const [vals, setVals] = useState<Record<string, string>>({});
  const [date, setDate] = useState(todayIso());
  const [error, setError] = useState<string | null>(null);
  function save() {
    try {
      let n = 0;
      for (const s of sec) {
        const v = vals[s.symbol];
        if (!v) continue;
        const p = toNumber(v);
        if (p == null) throw new h.HoldingError(`Prezzo di ${s.symbol} non valido.`);
        h.setPrice(db, s.symbol, p, date);
        n++;
      }
      toast(n ? `${n} prezzi aggiornati.` : 'Nessun prezzo cambiato.');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <Sheet title="Prezzi di oggi" onClose={onClose}>
      <div className="help-inline"><Help>Copiali dall&rsquo;app del broker. Quadra non si collega a internet: i prezzi li scrivi tu.</Help></div>
      <Field label="Alla data"><input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
      {sec.map((s) => (
        <Field key={s.symbol} label={`${s.symbol}${s.name ? ` · ${s.name}` : ''}`} hint={s.price != null ? `ultimo: ${eur(s.price)} del ${formatDate(s.price_date!)}` : undefined}>
          <input inputMode="decimal" value={vals[s.symbol] ?? ''} onChange={(e) => setVals({ ...vals, [s.symbol]: e.target.value })} />
        </Field>
      ))}
      {error && <p className="error">{error}</p>}
      <button className="btn primary wide" onClick={save}>Salva prezzi</button>
    </Sheet>
  );
}

/** Riepilogo di tutti i titoli, in tutti i conti: ripartizione e numeri chiave. */
export function PortfolioCard() {
  const sum = useQuery((d) => h.portfolioSummary(d));
  const count = useQuery((d) => h.positions(d).length);
  if (!count) return null;
  return (
    <div className="card">
      <h2>Portafoglio titoli</h2>
      <div className="bigline"><span>Valore a prezzi aggiornati</span><b>{formatCents(sum.value_cents)}</b></div>
      <div className="bigline"><span>Plus/minus latente</span><Money cents={sum.unrealized_cents} signed /></div>
      <div className="bigline"><span>Realizzato con le vendite</span><Money cents={sum.realized_cents} signed /></div>
      <div className="bigline"><span>Dividendi e cedole</span><Money cents={sum.dividends_cents} signed /></div>
      <h3>Ripartizione</h3>
      <Allocation items={sum.allocation} />
    </div>
  );
}
