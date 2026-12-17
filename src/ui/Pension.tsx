import { useState } from 'react';
import { Empty, Field, Help, Money, Segmented, centsToInput, inputToCents, useApp, useQuery } from './common';
import { Columns, Donut, LineChart } from './charts';
import { deletePensionStatement, netContributions, pensionStatements, positionTotal, savePensionStatement, type PensionStatement } from '../domain/pension';
import { listValuations } from '../domain/investRepo';
import { formatDate, todayIso } from '../domain/dates';
import { formatCents } from './privacy';

type Tab = 'posizione' | 'ripartizione' | 'versamenti' | 'tempo';

/** Fondo pensione come nell'app del fondo: posizione per fonte, ripartizione, versamenti e andamento. */
export function PensionPanel({ accountId }: { accountId: number }) {
  const list = useQuery((d) => pensionStatements(d, accountId), [accountId]);
  const vals = useQuery((d) => listValuations(d, accountId).slice().reverse(), [accountId]);
  const [tab, setTab] = useState<Tab>('posizione');
  const [editing, setEditing] = useState<PensionStatement | 'new' | null>(list.length ? null : 'new');
  const last = list.at(-1);
  if (editing) return <PensionForm accountId={accountId} start={editing === 'new' ? last ?? null : editing} onDone={() => setEditing(null)} />;
  if (!last) return <Empty>Nessun riepilogo inserito.</Empty>;
  const total = positionTotal(last);
  const net = netContributions(last);
  return (
    <>
      <div className="pension-head">
        <span className="kpi-label">Posizione individuale</span>
        <span className="nw-value"><Money cents={total} /></span>
        <span className="row-sub">Riepilogo al {formatDate(last.date)}</span>
      </div>
      <Segmented label="Vista" value={tab} onChange={setTab} options={[{ value: 'posizione', label: 'Posizione' }, { value: 'ripartizione', label: 'Ripartizione' }, { value: 'versamenti', label: 'Versamenti' }, { value: 'tempo', label: 'Nel tempo' }]} />
      <div className="spacer" />
      {tab === 'posizione' && (
        <>
          <Columns label="Da dove viene la posizione" items={[
            { label: 'Aderente', cents: last.aderente_cents, colorIndex: 7 },
            { label: 'Azienda', cents: last.azienda_cents, colorIndex: 3 },
            { label: 'TFR', cents: last.tfr_cents, colorIndex: 0 },
            { label: 'Rendimento', cents: last.rendimento_cents, colorIndex: 5 },
          ]} />
          <ul className="list pension-list">
            {([
              ['Aderente', last.aderente_cents, 7], ['Azienda', last.azienda_cents, 3], ['TFR', last.tfr_cents, 0], ['Rendimento', last.rendimento_cents, 5],
              ['Trasferimenti', last.trasferimenti_cents, -1], ['Anticipi erogati', last.anticipi_cents, -1], ['Riscatti', last.riscatti_cents, -1], ['Rate RITA', last.rita_cents, -1],
            ] as const).map(([l, c, ci]) => (
              <li key={l} className="row"><span className="row-title">{ci >= 0 && <i className="dot-s" style={{ background: `var(--s${ci + 1})` }} />}{l}</span><Money cents={c} /></li>
            ))}
            <li className="row total"><span className="row-title">Totale</span><b><Money cents={total} /></b></li>
          </ul>
        </>
      )}
      {tab === 'ripartizione' && (last.azioni_pct != null ? (
        <div className="donut-wrap">
          <Donut items={[{ key: 'a', label: 'Azioni (capitale)', cents: Math.round(last.azioni_pct * 100), colorIndex: 3 }, { key: 'o', label: 'Obbligazioni (debito)', cents: Math.round((100 - last.azioni_pct) * 100), colorIndex: 0 }]} center={`${last.azioni_pct.toLocaleString('it-IT', { maximumFractionDigits: 2 })}%`} sub="in azioni" />
          <ul className="list pension-list">
            <li className="row"><span className="row-title"><i className="dot-s" style={{ background: 'var(--s4)' }} />Capitale (azioni)</span><b>{last.azioni_pct.toLocaleString('it-IT', { maximumFractionDigits: 2 })}%</b></li>
            <li className="row"><span className="row-title"><i className="dot-s" style={{ background: 'var(--s1)' }} />Debito (obbligazioni)</span><b>{(100 - last.azioni_pct).toLocaleString('it-IT', { maximumFractionDigits: 2 })}%</b></li>
          </ul>
        </div>
      ) : <Empty>Aggiungi la percentuale in azioni dal rendiconto.</Empty>)}
      {tab === 'versamenti' && (
        <ul className="list pension-list">
          <li className="row"><span className="row-title">Lordo versamenti<Help text="Tutto quello che è entrato nel fondo: tuoi contributi, quelli dell'azienda e il TFR." /></span><Money cents={last.lordo_versamenti_cents ?? 0} /></li>
          <li className="row"><span className="row-title">Spese<Help text="Costi del fondo trattenuti sui versamenti (quota associativa e simili)." /></span><span className="neg">−{formatCents(last.spese_cents ?? 0)}</span></li>
          <li className="row total"><span className="row-title">Netto versamenti</span><b>{net != null ? formatCents(net) : '—'}</b></li>
          {net != null && <li className="row"><span className="row-title">Guadagno sul netto versato</span><Money cents={total - net} signed /></li>}
        </ul>
      )}
      {tab === 'tempo' && (vals.length > 1 ? (
        <LineChart
          points={vals.map((v) => ({ x: v.date, y: v.value_cents }))}
          label="Valore del fondo nel tempo"
          extras={{ plan: vals.map((v) => { const s = list.find((x) => x.date === v.date); return s ? (s.lordo_versamenti_cents ?? null) : null; }), planLabel: 'versato' }}
          render={(p, first, lastP) => (<><span className="line-value"><Money cents={(p ?? lastP).y} /></span><span className="muted small"> {p ? formatDate(p.x) : `dal ${formatDate(first.x)}`}</span></>)}
        />
      ) : <Empty>Servono almeno due riepiloghi per vedere l&rsquo;andamento.</Empty>)}
      <div className="actions">
        <button className="btn" onClick={() => setEditing(last)}>Correggi</button>
        <button className="btn primary" onClick={() => setEditing('new')}>Nuovo riepilogo</button>
      </div>
    </>
  );
}

function PensionForm({ accountId, start, onDone }: { accountId: number; start: PensionStatement | null; onDone: () => void }) {
  const { db, toast } = useApp();
  const c = (v: number | null | undefined) => (v ? centsToInput(v) : '');
  const [date, setDate] = useState(start?.date ?? todayIso());
  const [f, setF] = useState({
    aderente: c(start?.aderente_cents), azienda: c(start?.azienda_cents), tfr: c(start?.tfr_cents), rendimento: c(start?.rendimento_cents),
    trasferimenti: c(start?.trasferimenti_cents), anticipi: c(start?.anticipi_cents), riscatti: c(start?.riscatti_cents), rita: c(start?.rita_cents),
    lordo: c(start?.lordo_versamenti_cents), spese: c(start?.spese_cents), azioni: start?.azioni_pct != null ? String(start.azioni_pct).replace('.', ',') : '',
  });
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const cents = (s: string) => (s.trim() ? inputToCents(s) : 0);
  function save() {
    const nums = { aderente: cents(f.aderente), azienda: cents(f.azienda), tfr: cents(f.tfr), rendimento: cents(f.rendimento), trasferimenti: cents(f.trasferimenti), anticipi: cents(f.anticipi), riscatti: cents(f.riscatti), rita: cents(f.rita) };
    if (Object.values(nums).some((v) => v == null)) return setError('Controlla gli importi (es. 1.222,47).');
    const az = f.azioni.trim() ? Number(f.azioni.replace(',', '.')) : null;
    if (az != null && (!Number.isFinite(az) || az < 0 || az > 100)) return setError('La quota in azioni va da 0 a 100.');
    const s: PensionStatement = {
      date,
      aderente_cents: nums.aderente!, azienda_cents: nums.azienda!, tfr_cents: nums.tfr!, rendimento_cents: nums.rendimento!,
      trasferimenti_cents: nums.trasferimenti!, anticipi_cents: nums.anticipi!, riscatti_cents: nums.riscatti!, rita_cents: nums.rita!,
      lordo_versamenti_cents: f.lordo.trim() ? inputToCents(f.lordo) : null,
      spese_cents: f.spese.trim() ? Math.abs(inputToCents(f.spese) ?? 0) : null,
      azioni_pct: az,
    };
    if (positionTotal(s) <= 0) return setError('Scrivi almeno una voce della posizione.');
    savePensionStatement(db, accountId, s);
    toast('Riepilogo salvato: valore e versato aggiornati.');
    onDone();
  }
  return (
    <>
      <h3>Riepilogo dal rendiconto<Help text="Copia le voci dall'area riservata del fondo (sezione Posizione). Il totale diventa il valore del fondo; il lordo versamenti diventa il versato." /></h3>
      <Field label="Riepilogo al"><input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
      <div className="grid2">
        <Field label="Aderente (€)"><input inputMode="decimal" value={f.aderente} onChange={set('aderente')} /></Field>
        <Field label="Azienda (€)"><input inputMode="decimal" value={f.azienda} onChange={set('azienda')} /></Field>
        <Field label="TFR (€)"><input inputMode="decimal" value={f.tfr} onChange={set('tfr')} /></Field>
        <Field label="Rendimento (€)"><input inputMode="decimal" value={f.rendimento} onChange={set('rendimento')} /></Field>
        <Field label="Lordo versamenti (€)"><input inputMode="decimal" value={f.lordo} onChange={set('lordo')} /></Field>
        <Field label="Spese (€)"><input inputMode="decimal" value={f.spese} onChange={set('spese')} /></Field>
        <Field label="Quota in azioni (%)"><input inputMode="decimal" value={f.azioni} onChange={set('azioni')} placeholder="es. 60" /></Field>
      </div>
      <details className="more-fields">
        <summary>Trasferimenti, anticipi, riscatti, RITA</summary>
        <div className="grid2">
          <Field label="Trasferimenti (€)"><input inputMode="decimal" value={f.trasferimenti} onChange={set('trasferimenti')} /></Field>
          <Field label="Anticipi erogati (€)"><input inputMode="decimal" value={f.anticipi} onChange={set('anticipi')} /></Field>
          <Field label="Riscatti (€)"><input inputMode="decimal" value={f.riscatti} onChange={set('riscatti')} /></Field>
          <Field label="Rate RITA (€)"><input inputMode="decimal" value={f.rita} onChange={set('rita')} /></Field>
        </div>
      </details>
      {error && <p className="error">{error}</p>}
      <div className="actions">
        {start && pensionStatements(db, accountId).some((x) => x.date === start.date) && <button className="btn danger" onClick={() => { deletePensionStatement(db, accountId, start.date); onDone(); }}>Elimina</button>}
        <button className="btn" onClick={onDone}>Annulla</button>
        <button className="btn primary" onClick={save}>Salva</button>
      </div>
    </>
  );
}
