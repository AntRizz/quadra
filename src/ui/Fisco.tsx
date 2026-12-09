import { useState } from 'react';
import { Empty, Field, Money, Segmented, Sheet, centsToInput, inputToCents, useApp, useQuery } from './common';
import * as fisco from '../domain/fisco';
import * as tax from '../domain/tax';
import { businessProfile } from '../domain/business';
import { formatDate, formatMonth, todayIso } from '../domain/dates';
import { formatCents } from './privacy';
import type { Scope } from '../domain/types';

// ---------- Acconto IVA di dicembre ----------

export function AccontoIvaCard({ year }: { year: number }) {
  const a = useQuery((d) => tax.accontoIva(d, year), [year]);
  if (!a) return null;
  const past = a.due < todayIso();
  return (
    <div className="card">
      <h3>Acconto IVA di dicembre {year}</h3>
      <table className="mini-table">
        <tbody>
          <tr><td>Storico: 88% dell&rsquo;IVA dell&rsquo;ultimo periodo {year - 1}</td><td className="num">{a.storico == null ? 'dati mancanti' : formatCents(a.storico)}</td></tr>
          <tr><td>Analitico: IVA dal {formatDate(a.analitico_from)} al 20 dicembre</td><td className="num">{formatCents(a.analitico)}</td></tr>
          <tr><th>{a.amount ? `Da versare entro il ${formatDate(a.due)} (metodo ${a.method})` : 'Non dovuto'}</th><th className="num"><Money cents={a.amount} /></th></tr>
        </tbody>
      </table>
      {a.amount > 0 && <p className="small muted">{past ? 'Già scaduto: se non l’hai versato si può rimediare col ravvedimento.' : 'Si scala dalla liquidazione dell’ultimo periodo, qui sotto.'}</p>}
      {a.notes.map((n) => <p key={n} className="small muted">{n}</p>)}
    </div>
  );
}

// ---------- Corrispettivi ----------

export function ReceiptsSection({ year }: { year: number }) {
  const list = useQuery((d) => fisco.listReceipts(d, `${year}-01-01`, `${year}-12-31`), [year]);
  const [editing, setEditing] = useState<fisco.Receipt | 'new' | null>(null);
  const byMonth = new Map<string, { gross: number; vat: number; days: number }>();
  for (const r of list) {
    const m = r.date.slice(0, 7);
    const cur = byMonth.get(m) ?? { gross: 0, vat: 0, days: 0 };
    byMonth.set(m, { gross: cur.gross + r.gross_cents, vat: cur.vat + fisco.scorporo(r.gross_cents, r.vat_rate).vat, days: cur.days + 1 });
  }
  return (
    <>
      <div className="page-head"><h3>Corrispettivi</h3><button className="btn small" onClick={() => setEditing('new')}>+ Incasso</button></div>
      {!list.length ? (
        <Empty>Vendite senza fattura (al banco, al mercato, in azienda) registrate col registratore telematico: segna l&rsquo;incasso del giorno e l&rsquo;app scorpora l&rsquo;IVA e la mette nella liquidazione.</Empty>
      ) : (
        <ul className="list card">
          {[...byMonth.entries()].map(([m, t]) => (
            <li key={m} className="row">
              <div>
                <div className="row-title">{formatMonth(m)}</div>
                <div className="row-sub">{t.days} {t.days === 1 ? 'incasso' : 'incassi'} · IVA {formatCents(t.vat)}</div>
              </div>
              <Money cents={t.gross} />
            </li>
          ))}
          {list.slice(0, 8).map((r) => (
            <li key={r.id}>
              <button className="row agenda-main" onClick={() => setEditing(r)}>
                <div className="row-sub" style={{ flex: 1 }}>{formatDate(r.date)} · IVA {r.vat_rate}%{r.notes ? ` · ${r.notes}` : ''}</div>
                <span className="small">{formatCents(r.gross_cents)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {editing && <ReceiptEditor r={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function ReceiptEditor({ r, onClose }: { r: fisco.Receipt | null; onClose: () => void }) {
  const { db } = useApp();
  const [date, setDate] = useState(r?.date ?? todayIso());
  const [gross, setGross] = useState(r ? centsToInput(r.gross_cents) : '');
  const [rate, setRate] = useState<number>(r?.vat_rate ?? 10);
  const [notes, setNotes] = useState(r?.notes ?? '');
  const [error, setError] = useState<string | null>(null);
  const cents = inputToCents(gross);
  function save() {
    if (!cents) return setError('Serve l’incasso del giorno.');
    fisco.saveReceipt(db, { id: r?.id, date, gross_cents: cents, vat_rate: rate, notes: notes || null });
    onClose();
  }
  return (
    <Sheet title={r ? 'Modifica incasso' : 'Incasso del giorno'} onClose={onClose}>
      <Field label="Data"><input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
      <Field label="Incassato, IVA compresa (€)" hint="Il totale della chiusura giornaliera per questa aliquota."><input inputMode="decimal" value={gross} onChange={(e) => setGross(e.target.value)} autoFocus /></Field>
      <Field label="Aliquota IVA" group>
        <Segmented label="Aliquota IVA" value={rate} onChange={setRate} options={fisco.RECEIPT_RATES.map((x) => ({ value: x, label: `${x}%` }))} />
      </Field>
      {cents ? <p className="small muted">Imponibile {formatCents(fisco.scorporo(cents, rate).taxable)} · IVA {formatCents(fisco.scorporo(cents, rate).vat)}</p> : null}
      <Field label="Note"><input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="es. mercato del sabato" /></Field>
      {error && <p className="error">{error}</p>}
      <div className="actions">
        {r && <button className="btn danger" onClick={() => { fisco.deleteReceipt(db, r.id); onClose(); }}>Elimina</button>}
        <button className="btn primary" onClick={save}>Salva</button>
      </div>
    </Sheet>
  );
}

// ---------- Immobili e IMU ----------

export function PropertiesSection({ scope }: { scope?: Scope }) {
  const all = useQuery((d) => fisco.listProperties(d));
  const list = scope ? all.filter((p) => p.scope === scope) : all;
  const [editing, setEditing] = useState<fisco.Property | 'new' | null>(null);
  const y = Number(todayIso().slice(0, 4));
  const total = list.reduce((s, p) => s + p.imu.yearly, 0);
  return (
    <>
      <div className="page-head"><h3>Immobili e IMU</h3><button className="btn small" onClick={() => setEditing('new')}>+ Immobile</button></div>
      {!list.length ? (
        <Empty>Case, magazzini, fabbricati rurali e terreni: inserisci i dati della visura e l&rsquo;app calcola l&rsquo;IMU e mette in agenda acconto (16 giugno) e saldo (16 dicembre).</Empty>
      ) : (
        <ul className="list card">
          {list.map((p) => (
            <li key={p.id}>
              <button className="row agenda-main" onClick={() => setEditing(p)}>
                <div style={{ flex: 1 }}>
                  <div className="row-title">{p.name}{!scope && p.scope === 'impresa' ? ' · impresa' : ''}</div>
                  <div className="row-sub">
                    {fisco.PROPERTY_KINDS.find((k) => k.value === p.kind)?.label}{p.cat_class ? ` ${p.cat_class}` : ''}
                    {p.share_pct !== 100 ? ` · quota ${p.share_pct.toLocaleString('it-IT')}%` : ''}
                    {p.imu.reason ? ' · esente' : ` · base ${formatCents(p.imu.base)} · ${p.rate_permille.toLocaleString('it-IT')}‰`}
                  </div>
                </div>
                <Money cents={-p.imu.yearly} signed />
              </button>
            </li>
          ))}
          <li className="row"><span>IMU {y}: acconto 16/6 e saldo 16/12</span><b><Money cents={total} /></b></li>
        </ul>
      )}
      {editing && <PropertyEditor p={editing === 'new' ? null : editing} defaultScope={scope} onClose={() => setEditing(null)} />}
    </>
  );
}

function PropertyEditor({ p, onClose, defaultScope }: { p: fisco.Property | null; onClose: () => void; defaultScope?: Scope }) {
  const { db } = useApp();
  const prof = useQuery((d) => businessProfile(d));
  const [name, setName] = useState(p?.name ?? '');
  const [kind, setKind] = useState<fisco.PropertyKind>(p?.kind ?? 'fabbricato');
  const [cls, setCls] = useState(p?.cat_class ?? '');
  const [value, setValue] = useState(p ? centsToInput(p.value_cents) : '');
  const [rate, setRate] = useState(p ? String(p.rate_permille).replace('.', ',') : '8,6');
  const [share, setShare] = useState(p ? String(p.share_pct).replace('.', ',') : '100');
  const [months, setMonths] = useState(p ? String(p.months) : '12');
  const [exempt, setExempt] = useState<'si' | 'no'>(p ? (p.exempt ? 'si' : 'no') : 'no');
  const [scope, setScope] = useState<Scope>(p?.scope ?? defaultScope ?? 'casa');
  const [error, setError] = useState<string | null>(null);
  const k = fisco.PROPERTY_KINDS.find((x) => x.value === kind)!;
  const num = (s: string) => Number(s.replace(',', '.'));
  const draft = { kind, cat_class: cls || null, value_cents: inputToCents(value) ?? 0, rate_permille: num(rate) || 0, share_pct: num(share) || 100, months: Number(months) || 12, exempt: exempt === 'si' ? 1 : 0 };
  const calc = fisco.imuOf(draft);
  function pickKind(v: fisco.PropertyKind) {
    setKind(v);
    setRate(String(fisco.PROPERTY_KINDS.find((x) => x.value === v)!.rate).replace('.', ','));
    if (v === 'terreno' || v === 'rurale_strumentale') setScope('impresa');
    if (v === 'terreno') setExempt(prof?.inps === 'cd_iap' ? 'si' : 'no');
    if (v === 'rurale_strumentale' && !cls) setCls('D/10');
  }
  function save() {
    if (!name.trim() || !draft.value_cents) return setError(`Servono un nome e ${k.value_label.toLowerCase().replace(' (€)', '')}.`);
    fisco.saveProperty(db, { id: p?.id, name, ...draft, scope, notes: null });
    onClose();
  }
  const hasClass = kind !== 'terreno' && kind !== 'area_edificabile';
  return (
    <Sheet title={p ? 'Modifica immobile' : 'Nuovo immobile'} onClose={onClose}>
      <Field label="Nome"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="es. Casa al mare, Vigneto Colle" /></Field>
      <Field label="Tipo" group>
        <div className="kind-opts">
          {fisco.PROPERTY_KINDS.map((x) => (
            <button key={x.value} type="button" className={`btn small ${kind === x.value ? 'primary' : ''}`} onClick={() => pickKind(x.value)}>{x.label}</button>
          ))}
        </div>
      </Field>
      <div className="grid2">
        {hasClass && <Field label="Categoria catastale" hint="Dalla visura, es. A/2, C/2, D/10."><input value={cls} onChange={(e) => setCls(e.target.value.toUpperCase())} placeholder="A/2" /></Field>}
        <Field label={k.value_label} hint={kind === 'area_edificabile' ? undefined : 'Quello della visura, non rivalutato.'}><input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} /></Field>
      </div>
      <div className="grid2">
        <Field label="Aliquota (per mille)" hint="Quella deliberata dal tuo comune."><input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} /></Field>
        <Field label="Quota di possesso (%)"><input inputMode="decimal" value={share} onChange={(e) => setShare(e.target.value)} /></Field>
      </div>
      <Field label="Mesi di possesso nell'anno" hint="Conta il mese se lo possiedi per più di metà dei giorni."><input inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value.replace(/\D/g, '').slice(0, 2))} /></Field>
      {kind === 'terreno' && (
        <Field label="Lo conduci come coltivatore diretto o IAP?" group hint="Esente se posseduto e condotto da CD o IAP iscritti alla previdenza agricola, o se è in un comune montano.">
          <Segmented label="Esente" value={exempt} onChange={setExempt} options={[{ value: 'si', label: 'Sì, esente' }, { value: 'no', label: 'No' }]} />
        </Field>
      )}
      {prof && (
        <Field label="Di chi è" group>
          <Segmented label="Di chi è" value={scope} onChange={setScope} options={[{ value: 'casa', label: 'Casa' }, { value: 'impresa', label: 'Impresa' }]} />
        </Field>
      )}
      <p className="small muted">{calc.reason ?? `Base imponibile ${formatCents(calc.base)} · IMU annua ${formatCents(calc.yearly)}: acconto ${formatCents(calc.acconto)}, saldo ${formatCents(calc.saldo)}.`}</p>
      {error && <p className="error">{error}</p>}
      <div className="actions">
        {p && <button className="btn danger" onClick={() => { fisco.deleteProperty(db, p.id); onClose(); }}>Elimina</button>}
        <button className="btn primary" onClick={save}>Salva</button>
      </div>
    </Sheet>
  );
}
