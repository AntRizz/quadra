import { useEffect, useMemo, useState } from 'react';
import { AccountSelect, Empty, Field, Help, Sheet, Toggle, centsToInput, inputToCents, useApp, useQuery } from './common';
import * as g from '../domain/grocery';
import { formatMonth, todayIso } from '../domain/dates';
import { formatCents } from './privacy';

/** Piano › Spesa: lista della spesa collegata ai movimenti, al budget e ai prezzi visti. */
export function GroceryView() {
  const { db, toast } = useApp();
  const today = todayIso();
  const data = useQuery((d) => g.loadGrocery(d));
  const sum = useQuery((d) => g.grocerySummary(d, today), [today]);
  const tips = useMemo(() => g.savingTips(sum, data), [sum, data]);
  const best = useMemo(() => g.bestPrices(data).slice(0, 8), [data]);
  const staples = useMemo(() => g.staples(data), [data]);
  const [text, setText] = useState('');
  const [closing, setClosing] = useState(false);

  // spese chiuse dalla lista ancora in attesa del pagamento: le abbino appena arriva il movimento
  useEffect(() => {
    if (g.matchPendingTrips(db) > 0) toast('Spesa abbinata al pagamento importato.');
  }, [db, toast]);

  function add() {
    // più prodotti in una volta: "latte, pane, uova"
    const names = text.split(/[,\n;]/).map((s) => s.trim()).filter(Boolean);
    let n = 0;
    for (const name of names) if (g.addItem(db, name)) n++;
    if (names.length && !n) toast('Già in lista.');
    setText('');
  }

  const open = data.list.filter((i) => !i.done);
  const done = data.list.filter((i) => i.done);
  const ref = sum.budget_cents ?? sum.avg3_cents;
  const p = ref > 0 ? sum.spent_cents / ref : 0;
  const delta = sum.avg3_cents > 0 ? Math.round((sum.projected_cents / sum.avg3_cents - 1) * 100) : null;
  const pending = data.trips.filter((t) => t.tx_id == null && t.total_cents > 0).length;

  return (
    <>
      <div className="card summary">
        <div className="row-title">Spesa di {formatMonth(sum.month)} <Help>Somma dei movimenti nella categoria Spesa (Alimentari › Spesa): i supermercati li riconosco da soli all&rsquo;import. La barra va verso il tuo tetto, o verso la media degli ultimi 3 mesi se non ne hai uno.</Help></div>
        <div className="summary-grid">
          <div className="sum-item"><span className="kpi-label">Speso</span><span className="sum-value">{formatCents(sum.spent_cents)}</span></div>
          <div className="sum-item"><span className="kpi-label">A fine mese</span><span className="sum-value">{formatCents(sum.projected_cents)}</span></div>
          <div className="sum-item"><span className="kpi-label">{sum.budget_cents != null ? 'Tetto' : 'Media 3 mesi'}</span><span className="sum-value">{formatCents(ref)}</span></div>
        </div>
        {ref > 0 && (
          <div className="meter">
            <div className="meter-proj" style={{ width: `${Math.min(100, (sum.projected_cents / ref) * 100)}%` }} />
            <div className={`meter-fill ${p >= 1 ? 'm-over' : sum.projected_cents > ref * 1.05 ? 'm-warn' : ''}`} style={{ width: `${Math.min(100, p * 100)}%` }} />
          </div>
        )}
        <p className="summary-foot">
          {sum.visits_month} {sum.visits_month === 1 ? 'spesa' : 'spese'} questo mese
          {sum.avg_ticket_cents > 0 && ` · scontrino medio ${formatCents(sum.avg_ticket_cents)}`}
          {delta != null && sum.visits_month > 0 && ` · ${delta >= 0 ? '+' : ''}${delta}% sulla media`}
        </p>
        {!sum.has_category && <p className="muted small">Manca la categoria Spesa: aggiungila in Altro › Categorie.</p>}
      </div>

      <h3>Lista</h3>
      <div className="card">
        <form className="grocery-add" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Aggiungi: latte, pane, uova…" aria-label="Prodotto da aggiungere" enterKeyHint="done" />
          <button className="btn primary" type="submit" disabled={!text.trim()}>+</button>
        </form>
        {staples.length > 0 && (
          <button className="btn small grocery-staples" onClick={() => { const n = g.addStaples(db); toast(`${n} abituali in lista.`); }}>
            + Abituali ({staples.length}) <Help>Prodotti che hai comprato almeno 3 volte dalla lista.</Help>
          </button>
        )}
        {!data.list.length ? (
          <p className="muted small">Lista vuota. Spunta i prodotti mentre li metti nel carrello, poi premi &ldquo;Spesa fatta&rdquo;.</p>
        ) : (
          <ul className="list grocery-list">
            {[...open, ...done].map((i) => (
              <li key={i.id} className={`grocery-item ${i.done ? 'done' : ''}`}>
                <button className="grocery-check" role="checkbox" aria-checked={i.done} onClick={() => g.toggleItem(db, i.id)}>
                  <span className="tick" aria-hidden="true">{i.done ? '✓' : ''}</span>
                  <span className="grocery-name">{i.name}{i.qty ? <small> · {i.qty}</small> : null}</span>
                  {data.bought[g.itemKey(i.name)] && <PriceHint data={data} name={i.name} />}
                </button>
                <button className="icon-btn small" aria-label={`Togli ${i.name}`} onClick={() => g.removeItem(db, i.id)}>×</button>
              </li>
            ))}
          </ul>
        )}
        <div className="actions left">
          <button className="btn primary" disabled={!done.length} onClick={() => setClosing(true)}>Spesa fatta{done.length ? ` (${done.length})` : ''}</button>
          {pending > 0 && <span className="muted small">{pending} in attesa del pagamento <Help>Quando importi l&rsquo;estratto conto, abbino da sola la spesa al pagamento dello stesso importo nei giorni successivi.</Help></span>}
        </div>
      </div>

      {tips.length > 0 && (
        <>
          <h3>Per risparmiare</h3>
          <ul className="list card">
            {tips.map((t, k) => (
              <li key={k} className="row grocery-tip">
                <span className={`lamp small ${t.level === 'info' ? 'verde' : t.level}`} aria-hidden="true" />
                <div>
                  <div className="row-sub">{t.text}</div>
                  {t.action === 'budget' && (
                    <button className="btn small" onClick={() => { if (g.applySuggestedBudget(db, sum)) toast(`Tetto spesa: ${formatCents(g.suggestedBudget(sum))} al mese.`); }}>
                      Imposta {formatCents(g.suggestedBudget(sum))}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {best.length > 0 && (
        <>
          <h3>Dove conviene <Help>Ultimo prezzo che hai segnato in ogni negozio, per i prodotti visti in almeno due negozi.</Help></h3>
          <ul className="list card">
            {best.map((b) => (
              <li key={`${b.key}|${b.unit}`} className="row">
                <div>
                  <div className="row-title">{b.name}</div>
                  <div className="row-sub">{b.best_store} {formatCents(b.best_cents)}/{b.unit} · {b.worst_store} {formatCents(b.worst_cents)}</div>
                </div>
                <span className="chip">−{b.saving_pct}%</span>
              </li>
            ))}
          </ul>
        </>
      )}

      {sum.stores.length > 0 && (
        <>
          <h3>Negozi, ultimi 3 mesi</h3>
          <ul className="list card">
            {sum.stores.slice(0, 6).map((s) => (
              <li key={s.store} className="row">
                <div>
                  <div className="row-title">{s.store}</div>
                  <div className="row-sub">{s.visits} {s.visits === 1 ? 'spesa' : 'spese'} · media {formatCents(s.avg_cents)}</div>
                </div>
                <span className="sub-month">{formatCents(s.total_cents)}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      {!sum.stores.length && !data.list.length && (
        <Empty>Importa i movimenti della carta o del conto: le spese al supermercato finiscono qui da sole, con media, negozi e consigli.</Empty>
      )}

      {closing && <CloseTripSheet data={data} sum={sum} onClose={() => setClosing(false)} />}
    </>
  );
}

function PriceHint({ data, name }: { data: g.GroceryData; name: string }) {
  const k = g.itemKey(name);
  const last = [...data.prices].reverse().find((p) => p.key === k);
  if (!last) return null;
  return <small className="muted grocery-price">{formatCents(last.cents)} {last.store}</small>;
}

function CloseTripSheet({ data, sum, onClose }: { data: g.GroceryData; sum: g.GrocerySummary; onClose: () => void }) {
  const { db, toast } = useApp();
  const stores = g.knownStores(sum, data);
  const done = data.list.filter((i) => i.done);
  const [store, setStore] = useState(stores[0] ?? '');
  const [date, setDate] = useState(todayIso());
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [units, setUnits] = useState<Record<string, g.Unit>>({});
  const [totalText, setTotalText] = useState('');
  const [create, setCreate] = useState(false);
  const [account, setAccount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const itemsSum = done.reduce((s, i) => s + (inputToCents(prices[i.id] ?? '') ?? 0), 0);
  const total = totalText.trim() ? inputToCents(totalText) : itemsSum || null;

  function confirm() {
    if (!store.trim()) return setError('Scegli o scrivi il negozio.');
    if (total == null || total < 0) return setError('Scrivi il totale dello scontrino.');
    if (create && !account) return setError('Scegli il conto con cui hai pagato.');
    const pr: Record<string, { cents: number; unit: g.Unit }> = {};
    for (const i of done) {
      const c = inputToCents(prices[i.id] ?? '');
      if (c && c > 0) pr[i.id] = { cents: c, unit: units[i.id] ?? 'pz' };
    }
    const r = g.closeTrip(db, { store, date, total_cents: total, prices: pr, account_id: create ? account : null });
    toast(r.linked ? 'Spesa abbinata al pagamento già importato.' : r.created ? 'Spesa registrata come movimento.' : total ? 'Spesa salvata: la abbino al pagamento al prossimo import.' : 'Spesa salvata.');
    onClose();
  }

  return (
    <Sheet title="Spesa fatta" onClose={onClose}>
      <Field label="Negozio" group>
        {stores.length > 0 && (
          <div className="chip-row">
            {stores.map((s) => <button key={s} type="button" className={`chip-opt ${store === s ? 'on' : ''}`} onClick={() => setStore(s)}>{s}</button>)}
          </div>
        )}
        <input value={store} onChange={(e) => setStore(e.target.value)} placeholder="Nome del negozio" aria-label="Negozio" />
      </Field>
      <Field label="Data"><input type="date" value={date} max={todayIso()} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
      <Field label="Prezzi (facoltativi)" hint="Il prezzo di un pezzo, o al kg/litro. Servono per dirti dove conviene e per avvisarti dei rincari." group>
        <ul className="list grocery-prices">
          {done.map((i) => (
            <li key={i.id} className="row">
              <span className="grocery-name">{i.name}</span>
              <input className="grocery-price-in" inputMode="decimal" placeholder="€" aria-label={`Prezzo ${i.name}`} value={prices[i.id] ?? ''} onChange={(e) => setPrices({ ...prices, [i.id]: e.target.value })} />
              <div className="segmented mini" role="radiogroup" aria-label="Unità">
                {(['pz', 'kg', 'l'] as g.Unit[]).map((u) => (
                  <button key={u} type="button" role="radio" aria-checked={(units[i.id] ?? 'pz') === u} className={(units[i.id] ?? 'pz') === u ? 'on' : ''} onClick={() => setUnits({ ...units, [i.id]: u })}>{u}</button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      </Field>
      <Field label="Totale scontrino">
        <input inputMode="decimal" value={totalText} placeholder={itemsSum ? centsToInput(itemsSum) : '0,00'} onChange={(e) => setTotalText(e.target.value)} />
      </Field>
      <Toggle label="Registra il pagamento ora" sub="Se è spento lo abbino all'estratto conto quando lo importi" checked={create} onChange={setCreate} />
      {create && <Field label="Pagato con"><AccountSelect value={account} onChange={setAccount} /></Field>}
      {error && <p className="error">{error}</p>}
      <div className="actions">
        <button className="btn" onClick={onClose}>Annulla</button>
        <button className="btn primary" onClick={confirm}>Chiudi la spesa</button>
      </div>
    </Sheet>
  );
}
