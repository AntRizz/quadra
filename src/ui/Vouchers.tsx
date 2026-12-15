// Conti a buoni (1.14): situazione in buoni, carico e spesa a buoni interi, welfare a voucher,
// e passaggio a buoni di un conto già esistente. Si apre dalla scheda del conto.
import { useState } from 'react';
import { Field, Money, Segmented, centsToInput, inputToCents, useApp, useQuery } from './common';
import { formatCents } from './privacy';
import { todayIso } from '../domain/dates';
import * as v from '../domain/vouchers';
import type { VoucherMode } from '../domain/types';
import type { AccountWithBalance } from '../domain/repo';

const row = { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } as const;

/** Numero intero con − e + (i buoni non si dividono). */
function Stepper({ value, onChange, min = 1, max, label }: { value: number; onChange: (n: number) => void; min?: number; max?: number; label: string }) {
  const clamp = (n: number) => Math.max(min, max == null ? n : Math.min(max, n));
  return (
    <span style={row} role="group" aria-label={label}>
      <button type="button" className="btn small" aria-label="Uno in meno" disabled={value <= min} onClick={() => onChange(clamp(value - 1))}>−</button>
      <input
        inputMode="numeric"
        style={{ width: '4.5em', textAlign: 'center' }}
        value={String(value)}
        aria-label={label}
        onChange={(e) => {
          const n = Number(e.target.value.replace(/\D/g, '') || 0);
          onChange(clamp(n));
        }}
      />
      <button type="button" className="btn small" aria-label="Uno in più" disabled={max != null && value >= max} onClick={() => onChange(clamp(value + 1))}>+</button>
    </span>
  );
}

/** Pannello nella scheda del conto: se il conto è a buoni mostra i buoni, altrimenti propone di passarci. */
export function VoucherPanel({ account, onDone }: { account: AccountWithBalance; onDone: () => void }) {
  const st = useQuery((d) => v.voucherStock(d, account.id), [account.id]);
  if (!st) return <VoucherConvert account={account} onDone={onDone} />;
  return st.mode === 'pasto' ? <MealPanel account={account} st={st} onDone={onDone} /> : <WelfarePanel account={account} st={st} onDone={onDone} />;
}

function MealPanel({ account, st, onDone }: { account: AccountWithBalance; st: v.VoucherStock; onDone: () => void }) {
  const { db, toast } = useApp();
  const [mode, setMode] = useState<'carico' | 'spesa' | 'valore' | null>(null);
  const [unit, setUnit] = useState(st.unit_cents ? centsToInput(st.unit_cents) : '');
  const [error, setError] = useState<string | null>(null);

  function saveValue() {
    setError(null);
    try {
      const c = inputToCents(unit);
      v.setUnitValue(db, account.id, c ?? 0);
      toast(`Da ora un buono vale ${formatCents(c ?? 0)}. Quelli che hai già tengono il loro valore.`);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <div className="card soft voucher-panel">
      <div className="bigline">
        <span>Buoni pasto</span>
        <b>{v.buoni(st.count)} · <Money cents={st.balance_cents} /></b>
      </div>
      {st.lines.length > 1 && <p className="small muted">{v.describeLines(st.lines)}</p>}
      <p className="small muted">Valore di un buono: {st.unit_cents ? formatCents(st.unit_cents) : 'da scrivere'}</p>
      {st.loose_cents !== 0 && (
        <p className="small">
          <Money cents={st.loose_cents} /> del saldo non sono buoni (un movimento scritto in euro o cambiato a mano). Per rimettere a posto usa &ldquo;Ricontali&rdquo;.
        </p>
      )}
      <div style={row}>
        <button type="button" className={`btn small ${mode === 'carico' ? 'primary' : ''}`} disabled={!st.unit_cents} onClick={() => setMode('carico')}>+ Carica buoni</button>
        <button type="button" className={`btn small ${mode === 'spesa' ? 'primary' : ''}`} disabled={!st.count} onClick={() => setMode('spesa')}>− Spendi buoni</button>
        <button type="button" className={`btn small ${mode === 'valore' ? 'primary' : ''}`} onClick={() => setMode('valore')}>Cambia valore</button>
      </div>
      {(mode === 'carico' || mode === 'spesa') && <VoucherMoveForm key={mode} accountId={account.id} direction={mode} onDone={onDone} />}
      {mode === 'valore' && (
        <>
          <Field label="Nuovo valore di un buono" hint="Vale per i buoni che arriveranno. Quelli che hai già tengono il valore che avevano.">
            <input inputMode="decimal" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="es. 8,00" />
          </Field>
          {error && <p className="error">{error}</p>}
          <button type="button" className="btn primary" onClick={saveValue}>Salva</button>
        </>
      )}
      <VoucherConvert account={account} onDone={onDone} again />
    </div>
  );
}

function WelfarePanel({ account, st, onDone }: { account: AccountWithBalance; st: v.VoucherStock; onDone: () => void }) {
  const [mode, setMode] = useState<'carico' | 'spesa' | null>(null);
  return (
    <div className="card soft voucher-panel">
      <div className="bigline">
        <span>Credito welfare</span>
        <b><Money cents={st.balance_cents} /></b>
      </div>
      <div style={row}>
        <button type="button" className={`btn small ${mode === 'carico' ? 'primary' : ''}`} onClick={() => setMode('carico')}>+ Credito ricevuto</button>
        <button type="button" className={`btn small ${mode === 'spesa' ? 'primary' : ''}`} disabled={st.balance_cents <= 0} onClick={() => setMode('spesa')}>− Usa voucher</button>
      </div>
      {mode && <VoucherMoveForm key={mode} accountId={account.id} direction={mode} onDone={onDone} />}
      <VoucherConvert account={account} onDone={onDone} again />
    </div>
  );
}

/**
 * Carico o spesa su un conto a buoni: dalla scheda del conto e dal pulsante + (nuovo movimento).
 * Buoni pasto: quanti (interi). Welfare: entrata in €, spesa a righe quantità × taglio con nota.
 */
export function VoucherMoveForm({ accountId, direction, onDone, defaultDate }: { accountId: number; direction: 'carico' | 'spesa'; onDone: () => void; defaultDate?: string | null }) {
  const { db, toast } = useApp();
  const st = useQuery((d) => v.voucherStock(d, accountId), [accountId]);
  const [count, setCount] = useState(1);
  const [date, setDate] = useState(defaultDate ?? todayIso());
  const [what, setWhat] = useState('');
  const [amount, setAmount] = useState('');
  const [lines, setLines] = useState<{ v: string; n: number }[]>([{ v: '', n: 1 }]);
  const [error, setError] = useState<string | null>(null);
  if (!st) return null;
  const out = direction === 'spesa';
  const spend = out && st.mode === 'pasto' ? v.pickToSpend(st, count) : [];
  const parsed = lines.map((l) => ({ v: inputToCents(l.v) ?? 0, n: l.n })).filter((l) => l.v > 0 && l.n > 0);
  const total = v.linesTotal(parsed);
  const setLine = (i: number, p: Partial<{ v: string; n: number }>) => setLines((cur) => cur.map((l, k) => (k === i ? { ...l, ...p } : l)));

  function save() {
    if (!st) return;
    setError(null);
    try {
      if (st.mode === 'pasto') {
        if (out) {
          v.addVoucherMove(db, { account_id: accountId, date, lines: spend, direction, description: what.trim() || undefined });
          toast(`Spesi ${v.buoni(count)}.`);
        } else {
          v.addVoucherMove(db, { account_id: accountId, date, count, direction });
          toast(`Aggiunti ${v.buoni(count)} da ${formatCents(st.unit_cents ?? 0)}.`);
        }
      } else if (!out) {
        const c = inputToCents(amount);
        v.addVoucherMove(db, { account_id: accountId, date, amount_cents: c ?? 0, direction });
        toast(`Credito welfare aggiunto: ${formatCents(c ?? 0)}.`);
      } else {
        if (lines.some((l) => l.v.trim() && !((inputToCents(l.v) ?? 0) > 0))) throw new Error('Controlla i tagli dei voucher (es. 25 oppure 50).');
        v.addVoucherMove(db, { account_id: accountId, date, lines: parsed, direction, notes: what });
        toast(`Voucher usati: ${v.describeLines(v.mergeLines(parsed))}.`);
      }
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const dateField = (
    <Field label="Data">
      <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
    </Field>
  );

  return (
    <div className="voucher-move">
      {st.mode === 'pasto' ? (
        <>
          <div className="grid2">
            <Field label={out ? 'Quanti buoni hai usato' : 'Quanti buoni ti sono arrivati'} group>
              <Stepper value={count} onChange={setCount} max={out ? Math.max(1, st.count) : undefined} label="Numero di buoni" />
            </Field>
            {dateField}
          </div>
          {!out && <p className="small muted">{v.buoni(count)} × {formatCents(st.unit_cents ?? 0)} = <b>{formatCents(count * (st.unit_cents ?? 0))}</b></p>}
          {out && (
            <>
              <p className="small muted">
                {st.count ? <>{v.describeLines(spend)} = <b>{formatCents(v.linesTotal(spend))}</b>{st.lines.length > 1 ? ' (prima i buoni con il valore vecchio)' : ''}. Ne hai {st.count}.</> : 'Non hai buoni da spendere.'}
              </p>
              <Field label="Dove" hint="Facoltativo, es. Supermercato, Bar sotto l'ufficio.">
                <input value={what} onChange={(e) => setWhat(e.target.value)} />
              </Field>
            </>
          )}
        </>
      ) : !out ? (
        <div className="grid2">
          <Field label="Quanto ti è arrivato in welfare">
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="es. 500,00" />
          </Field>
          {dateField}
        </div>
      ) : (
        <>
          {dateField}
          {lines.map((l, i) => (
            <div key={i} style={row}>
              <Stepper value={l.n} onChange={(n) => setLine(i, { n })} label={`Quanti voucher, riga ${i + 1}`} />
              <span className="muted small">da</span>
              <input inputMode="decimal" style={{ width: '6em' }} value={l.v} onChange={(e) => setLine(i, { v: e.target.value })} placeholder="€" aria-label={`Taglio del voucher, riga ${i + 1}`} />
              {lines.length > 1 && <button type="button" className="btn small" aria-label="Togli la riga" onClick={() => setLines((cur) => cur.filter((_, k) => k !== i))}>✕</button>}
            </div>
          ))}
          {st.used_values.length > 0 && (
            <div style={row}>
              <span className="small muted">Tagli già usati:</span>
              {st.used_values.slice(0, 6).map((c) => (
                <button key={c} type="button" className="chip tag" onClick={() => setLines((cur) => {
                  const empty = cur.findIndex((l) => !l.v.trim());
                  return empty >= 0 ? cur.map((l, k) => (k === empty ? { ...l, v: centsToInput(c) } : l)) : [...cur, { v: centsToInput(c), n: 1 }];
                })}>{formatCents(c)}</button>
              ))}
            </div>
          )}
          <button type="button" className="link" onClick={() => setLines((cur) => [...cur, { v: '', n: 1 }])}>+ Altro taglio</button>
          <Field label="Cosa hai preso" hint="Facoltativo, es. Buono Amazon, Carburante, Palestra.">
            <input value={what} onChange={(e) => setWhat(e.target.value)} />
          </Field>
          <p className="small muted">Totale <b>{formatCents(total)}</b> di <Money cents={st.balance_cents} /></p>
        </>
      )}
      <p className="small muted">Categoria {st.mode === 'pasto' ? (out ? 'Spese con buoni › Buoni pasto' : 'Entrate da lavoro › Buoni pasto') : out ? 'Spese con buoni › Welfare' : 'Entrate da lavoro › Welfare aziendale'} ed etichetta {v.VOUCHER_TAG[st.mode]}: si mettono da sole.</p>
      {error && <p className="error">{error}</p>}
      <button type="button" className="btn primary" onClick={save}>Salva</button>
    </div>
  );
}

/** Nel dettaglio di un movimento a buoni: cosa c'è dentro. */
export function voucherSummary(raw: string | null | undefined): string | null {
  const l = v.parseLines(raw).map((x) => ({ v: x.v, n: Math.abs(x.n) }));
  return l.length ? v.describeLines(l) : null;
}

/**
 * Passa a buoni un conto già esistente (o rifà il conto dei buoni). Per i buoni pasto propone saldo ÷ valore;
 * se il numero scritto non torna con il saldo, il conto si allinea come "Allinea al saldo della banca".
 */
function VoucherConvert({ account, onDone, again }: { account: AccountWithBalance; onDone: () => void; again?: boolean }) {
  const { db, toast } = useApp();
  const st = useQuery((d) => v.voucherStock(d, account.id), [account.id]);
  const [mode, setMode] = useState<VoucherMode>(st?.mode ?? (/welfare/i.test(account.name) ? 'welfare' : 'pasto'));
  const [unit, setUnit] = useState(st?.unit_cents ? centsToInput(st.unit_cents) : '');
  const unitCents = inputToCents(unit) ?? 0;
  const sug = unitCents > 0 ? v.suggestCount(account.balance_cents, unitCents) : null;
  const [count, setCount] = useState<number | null>(null);
  const shown = count ?? sug?.count ?? 0;
  const [error, setError] = useState<string | null>(null);
  const diff = unitCents > 0 ? shown * unitCents - account.balance_cents : 0;

  function apply() {
    setError(null);
    try {
      const adj = v.setupVoucherAccount(db, account.id, { mode, unit_cents: unitCents, count: shown });
      toast(mode === 'welfare' ? 'Il conto ora è un conto welfare.' : `Il conto ora conta ${v.buoni(shown)}${adj ? `; saldo corretto di ${centsToInput(adj)} €` : ''}.`);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  function back() {
    v.clearVoucherAccount(db, account.id);
    toast('Il conto torna in euro.');
    onDone();
  }

  return (
    <details className={again ? '' : 'card soft'}>
      <summary>{again ? (mode === 'welfare' ? 'Torna in euro' : 'Ricontali o torna in euro') : 'Gestisci a buoni'}</summary>
      {!again && <p className="small muted">Buoni pasto: il saldo si conta in buoni interi, li carichi per quantità e li spendi uno alla volta. Welfare: il credito resta in euro e lo spendi a voucher. Categoria ed etichetta si mettono da sole. I movimenti che hai già restano come sono.</p>}
      {!again && (
        <Field label="Che buoni sono" group>
          <Segmented label="Che buoni sono" value={mode} onChange={setMode} options={[{ value: 'pasto', label: 'Buoni pasto' }, { value: 'welfare', label: 'Welfare' }]} />
        </Field>
      )}
      {mode === 'pasto' && (
        <>
          <div className="grid2">
            <Field label="Valore di un buono">
              <input inputMode="decimal" value={unit} onChange={(e) => { setUnit(e.target.value); setCount(null); }} placeholder="es. 8,00" />
            </Field>
            <Field label="Quanti buoni hai oggi" group>
              <Stepper value={shown} min={0} onChange={setCount} label="Quanti buoni hai oggi" />
            </Field>
          </div>
          {unitCents > 0 && (
            <p className="small muted">
              {v.buoni(shown)} × {formatCents(unitCents)} = <b>{formatCents(shown * unitCents)}</b>. Saldo di oggi <Money cents={account.balance_cents} />.
              {diff !== 0 && <> Il saldo verrà corretto di <b>{formatCents(diff)}</b> (non è una spesa né un&rsquo;entrata).</>}
            </p>
          )}
        </>
      )}
      {error && <p className="error">{error}</p>}
      <div style={row}>
        {!(again && mode === 'welfare') && <button type="button" className="btn" disabled={mode === 'pasto' && !(unitCents > 0)} onClick={apply}>{again ? 'Ricontali' : 'Passa a buoni'}</button>}
        {again && <button type="button" className="btn" onClick={back}>Torna in euro</button>}
      </div>
    </details>
  );
}

/** Il conto può passare a buoni? Sempre per il tipo buoni; per prepagate e app se il nome lo fa pensare. */
export const canBeVouchers = (a: { kind: string; name: string }) =>
  a.kind === 'buoni' || ((a.kind === 'prepagata' || a.kind === 'pagamenti') && /buon|ticket|welfare|edenred|pluxee|sodexo|day|up\b/i.test(a.name));
