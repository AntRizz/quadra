// Immobili e IMU (in Conti): calcolo dell'IMU dai dati della visura e scadenze in agenda.
import { useState } from 'react';
import { Empty, Field, Money, Segmented, Sheet, centsToInput, inputToCents, useApp, useQuery, AddButton } from './common';
import * as fisco from '../domain/fisco';
import { todayIso } from '../domain/dates';
import { formatCents } from './privacy';
import type { Scope } from '../domain/types';

// ---------- Immobili e IMU ----------

export function PropertiesSection({ scope }: { scope?: Scope }) {
  const all = useQuery((d) => fisco.listProperties(d));
  const list = scope ? all.filter((p) => p.scope === scope) : all;
  const [editing, setEditing] = useState<fisco.Property | 'new' | null>(null);
  const y = Number(todayIso().slice(0, 4));
  const total = list.reduce((s, p) => s + p.imu.yearly, 0);
  return (
    <>
      <div className="page-head"><h3>Immobili e IMU</h3><AddButton label="Aggiungi un immobile" text="Immobile" onClick={() => setEditing('new')} /></div>
      {!list.length ? (
        <Empty>Case, magazzini, fabbricati rurali e terreni: inserisci i dati della visura e l&rsquo;app calcola l&rsquo;IMU e mette in agenda acconto (16 giugno) e saldo (16 dicembre).</Empty>
      ) : (
        <ul className="list card">
          {list.map((p) => (
            <li key={p.id}>
              <button className="row agenda-main" onClick={() => setEditing(p)}>
                <div style={{ flex: 1 }}>
                  <div className="row-title">{p.name}</div>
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
  const [name, setName] = useState(p?.name ?? '');
  const [kind, setKind] = useState<fisco.PropertyKind>(p?.kind ?? 'fabbricato');
  const [cls, setCls] = useState(p?.cat_class ?? '');
  const [value, setValue] = useState(p ? centsToInput(p.value_cents) : '');
  const [rate, setRate] = useState(p ? String(p.rate_permille).replace('.', ',') : '8,6');
  const [share, setShare] = useState(p ? String(p.share_pct).replace('.', ',') : '100');
  const [months, setMonths] = useState(p ? String(p.months) : '12');
  const [exempt, setExempt] = useState<'si' | 'no'>(p ? (p.exempt ? 'si' : 'no') : 'no');
  const scope: Scope = p?.scope ?? defaultScope ?? 'casa';
  const [error, setError] = useState<string | null>(null);
  const k = fisco.PROPERTY_KINDS.find((x) => x.value === kind)!;
  const num = (s: string) => Number(s.replace(',', '.'));
  const draft = { kind, cat_class: cls || null, value_cents: inputToCents(value) ?? 0, rate_permille: num(rate) || 0, share_pct: num(share) || 100, months: Number(months) || 12, exempt: exempt === 'si' ? 1 : 0 };
  const calc = fisco.imuOf(draft);
  function pickKind(v: fisco.PropertyKind) {
    setKind(v);
    setRate(String(fisco.PROPERTY_KINDS.find((x) => x.value === v)!.rate).replace('.', ','));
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
      <p className="small muted">{calc.reason ?? `Base imponibile ${formatCents(calc.base)} · IMU annua ${formatCents(calc.yearly)}: acconto ${formatCents(calc.acconto)}, saldo ${formatCents(calc.saldo)}.`}</p>
      {error && <p className="error">{error}</p>}
      <div className="actions">
        {p && <button className="btn danger" onClick={() => { fisco.deleteProperty(db, p.id); onClose(); }}>Elimina</button>}
        <button className="btn primary" onClick={save}>Salva</button>
      </div>
    </Sheet>
  );
}
