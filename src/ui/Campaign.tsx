import { useState } from 'react';
import { OpIcon } from './icons';
import { FlaskConical, NotebookPen } from 'lucide-react';
import { Empty, Field as F, Money, Picker, Sheet, centsToInput, inputToCents, useApp, useQuery, Help } from './common';
import { downloadBytes } from './session';
import * as cp from '../domain/campaign';
import * as uma from '../domain/uma';
import { formatDate, todayIso } from '../domain/dates';
import { formatCents } from './privacy';

const num = (s: string) => (s.trim() ? Number(s.replace(',', '.')) : null);
const str = (x: number | null | undefined) => (x == null ? '' : String(x).replace('.', ','));
const fmtQ = (q: number) => q.toLocaleString('it-IT', { maximumFractionDigits: 1 });

/** Quaderno di campagna: appezzamenti, operazioni, registro dei trattamenti. */
export function CampaignView() {
  const today = todayIso();
  const year = Number(today.slice(0, 4));
  const fields = useQuery((d) => cp.listFields(d));
  const season = useQuery((d) => cp.seasonSummary(d, year), [year]);
  const blocks = useQuery((d) => cp.harvestBlocks(d, today), [today]);
  const recent = useQuery((d) => cp.listOps(d, { from: `${year - 1}-01-01` }).slice(0, 15), [year]);
  const { db } = useApp();
  const [fieldEdit, setFieldEdit] = useState<cp.Field | 'new' | null>(null);
  const [opEdit, setOpEdit] = useState<{ op: cp.FieldOp | null; field?: number } | null>(null);
  const [open, setOpen] = useState<cp.Field | null>(null);
  const names = new Map(fields.map((f) => [f.id, f.name]));
  const incomplete = season.reduce((s, r) => s + r.incomplete, 0);
  const dl = (name: string, data: string) => downloadBytes(new TextEncoder().encode(data), name, 'text/csv;charset=utf-8');
  return (
    <>
      {blocks.map((b) => (
        <div key={b.field.id} className="notice warn small"><b>{b.field.name}</b>: tempo di carenza{b.product ? ` di ${b.product}` : ''} fino al {formatDate(b.until)} ({b.days_left} {b.days_left === 1 ? 'giorno' : 'giorni'}). Non raccogliere prima.</div>
      ))}
      <div className="page-head"><h3>Appezzamenti</h3><button className="btn small" onClick={() => setFieldEdit('new')}>+ Appezzamento</button></div>
      {!fields.length ? (
        <Empty>Aggiungi i tuoi appezzamenti (vigneto, oliveto, seminativo…) con coltura e superficie. Poi segna trattamenti, concimazioni, lavori e raccolte: l&rsquo;app tiene il registro dei trattamenti e calcola costo e resa per ettaro.</Empty>
      ) : (
        <ul className="list card">
          {season.filter((r) => !r.field.archived).map((r) => (
            <li key={r.field.id}>
              <button className="row agenda-main" onClick={() => setOpen(r.field)}>
                <div style={{ flex: 1 }}>
                  <div className="row-title">{r.field.name} · {r.field.crop}{r.field.variety ? ` ${r.field.variety}` : ''}</div>
                  <div className="row-sub">
                    {str(r.field.area_ha)} ha · {year}: {r.ops} operazioni, {r.treatments} trattamenti
                    {r.cost ? ` · costo ${formatCents(r.cost)}${r.cost_ha != null ? ` (${formatCents(r.cost_ha)}/ha)` : ''}` : ''}
                    {r.yield_ha.length ? ` · resa ${r.yield_ha.map((y) => `${fmtQ(y.quantity)} ${y.unit}/ha`).join(', ')}` : ''}
                  </div>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
      {fields.length > 0 && (
        <>
          <div className="page-head"><h3>Ultime operazioni</h3><button className="btn small primary" onClick={() => setOpEdit({ op: null })}>+ Operazione</button></div>
          {!recent.length ? <Empty>Nessuna operazione ancora.</Empty> : <OpsList ops={recent} names={names} onOpen={(op) => setOpEdit({ op })} />}
          {incomplete > 0 && <p className="small notice warn">{incomplete} trattamenti del {year} senza tutti i dati del registro (prodotto, n. di registrazione, dose, avversità).</p>}
          <div className="actions">
            <button className="btn" onClick={() => dl(`registro-trattamenti-${year}.csv`, cp.registerCsv(db, year))}><FlaskConical size={15} strokeWidth={1.7} aria-hidden="true" /> Registro trattamenti {year}</button>
            <button className="btn" onClick={() => dl(`quaderno-campagna-${year}.csv`, cp.opsCsv(db, year))}><NotebookPen size={15} strokeWidth={1.7} aria-hidden="true" /> Quaderno completo</button>
          </div>
        </>
      )}
      <UmaCard year={year} />
      <div className="help-inline"><Help>Il registro dei trattamenti è obbligatorio e va conservato per 3 anni; dal 1° gennaio 2027 va tenuto in formato elettronico (Reg. UE 2023/564 e 2025/2203). Il CSV ha le colonne richieste; controlla col tuo CAA se serve caricarlo su un portale regionale.</Help></div>
      {fieldEdit && <FieldEditor f={fieldEdit === 'new' ? null : fieldEdit} onClose={() => setFieldEdit(null)} />}
      {opEdit && <OpEditor op={opEdit.op} fieldId={opEdit.field} onClose={() => setOpEdit(null)} />}
      {open && <FieldSheet f={open} onClose={() => setOpen(null)} onEdit={() => { setFieldEdit(open); setOpen(null); }} onAdd={() => { setOpEdit({ op: null, field: open.id }); setOpen(null); }} onOp={(op) => { setOpEdit({ op }); setOpen(null); }} />}
    </>
  );
}

/** Gasolio agricolo agevolato: litri assegnati nel libretto UMA, prelievi e litri rimasti. */
function UmaCard({ year }: { year: number }) {
  const { db } = useApp();
  const st = useQuery((d) => uma.umaStatus(d, year), [year]);
  const list = useQuery((d) => uma.umaYear(d, year).purchases, [year]);
  const [sheet, setSheet] = useState<'assegnati' | 'prelievo' | null>(null);
  const [liters, setLiters] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const n = (v: string) => Math.round(Number(v.replace(/\./g, '').replace(',', '.')) || 0);
  const p = st.assigned_l ? Math.min(1, st.used_l / st.assigned_l) : 0;
  return (
    <>
      <div className="page-head">
        <h3>Gasolio agricolo UMA {year}</h3>
        <button className="btn small" onClick={() => { setLiters(''); setAmount(''); setDate(todayIso()); setSheet('prelievo'); }}>+ Prelievo</button>
      </div>
      <div className="card">
        {st.assigned_l ? (
          <>
            <div className="meter"><div className={`meter-fill ${st.over ? 'm-over' : p > 0.85 ? 'm-warn' : 'good'}`} style={{ width: `${Math.round(p * 100)}%` }} /></div>
            <div className="row-sub">
              prelevati {st.used_l.toLocaleString('it-IT')} l di {st.assigned_l.toLocaleString('it-IT')} ·{' '}
              <b className={st.over ? 'neg' : ''}>{st.over ? `oltre di ${(-st.left_l).toLocaleString('it-IT')} l` : `restano ${st.left_l.toLocaleString('it-IT')} l`}</b>
              {st.avg_price_cents ? ` · in media ${formatCents(st.avg_price_cents)}/l` : ''}
            </div>
          </>
        ) : <p className="small muted">Scrivi i litri assegnati nel libretto per vedere quanti ne restano.</p>}
        {list.length > 0 && (
          <ul className="list">
            {list.slice(-5).reverse().map((x) => (
              <li key={x.id} className="row">
                <div><div className="row-title">{x.liters.toLocaleString('it-IT')} l</div><div className="row-sub">{formatDate(x.date)}{x.amount_cents != null ? ` · ${formatCents(x.amount_cents)}` : ''}</div></div>
                <button className="btn small ghost" aria-label="Elimina prelievo" onClick={() => uma.deletePurchase(db, year, x.id)}>Elimina</button>
              </li>
            ))}
          </ul>
        )}
        <div className="actions"><button className="btn small ghost" onClick={() => { setLiters(st.assigned_l ? String(st.assigned_l) : ''); setSheet('assegnati'); }}>Litri assegnati</button></div>
      </div>
      {sheet === 'assegnati' && (
        <Sheet title={`Libretto UMA ${year}`} onClose={() => setSheet(null)}>
          <F label="Litri assegnati"><input inputMode="numeric" value={liters} onChange={(e) => setLiters(e.target.value)} autoFocus /></F>
          <div className="actions"><button className="btn primary" onClick={() => { uma.setAssigned(db, year, n(liters)); setSheet(null); }}>Salva</button></div>
        </Sheet>
      )}
      {sheet === 'prelievo' && (
        <Sheet title="Prelievo di gasolio" onClose={() => setSheet(null)}>
          <div className="grid2">
            <F label="Litri"><input inputMode="numeric" value={liters} onChange={(e) => setLiters(e.target.value)} autoFocus /></F>
            <F label="Pagato (€)"><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="facoltativo" /></F>
          </div>
          <F label="Data"><input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></F>
          <div className="actions"><button className="btn primary" disabled={!n(liters) || !date} onClick={() => { uma.addPurchase(db, { date, liters: n(liters), amount_cents: inputToCents(amount) || null }); setSheet(null); }}>Salva</button></div>
        </Sheet>
      )}
    </>
  );
}

function OpsList({ ops, names, onOpen }: { ops: cp.FieldOp[]; names: Map<number, string>; onOpen: (o: cp.FieldOp) => void }) {
  return (
    <ul className="list card">
      {ops.map((o) => {
        const k = cp.OP_KINDS.find((x) => x.value === o.kind);
        const miss = cp.missingForRegister(o);
        return (
          <li key={o.id}>
            <button className="row agenda-main" onClick={() => onOpen(o)}>
              <div style={{ flex: 1 }}>
                <div className="row-title"><OpIcon kind={o.kind} /> {k?.label}{o.product ? ` · ${o.product}` : ''}</div>
                <div className="row-sub">
                  {formatDate(o.date)}{o.time ? ` ${o.time}` : ''} · {names.get(o.field_id) ?? ''}
                  {o.dose != null ? ` · ${str(o.dose)} ${o.dose_unit ?? ''}` : ''}
                  {o.kind === 'raccolta' && o.quantity != null ? ` · ${str(o.quantity)} ${o.unit ?? 'q'}` : ''}
                  {o.target ? ` · contro ${o.target}` : ''}
                  {miss.length ? ` · manca: ${miss.join(', ')}` : ''}
                </div>
              </div>
              {o.cost_cents ? <Money cents={-o.cost_cents} signed /> : null}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function FieldSheet({ f, onClose, onEdit, onAdd, onOp }: { f: cp.Field; onClose: () => void; onEdit: () => void; onAdd: () => void; onOp: (o: cp.FieldOp) => void }) {
  const ops = useQuery((d) => cp.listOps(d, { field_id: f.id }), [f.id]);
  return (
    <Sheet title={f.name} onClose={onClose}>
      <p className="small muted">{f.crop}{f.variety ? ` ${f.variety}` : ''} · {str(f.area_ha)} ha{f.cadastre ? ` · ${f.cadastre}` : ''}</p>
      <div className="actions">
        <button className="btn" onClick={onEdit}>Modifica</button>
        <button className="btn primary" onClick={onAdd}>+ Operazione</button>
      </div>
      {!ops.length ? <Empty>Nessuna operazione su questo appezzamento.</Empty> : <OpsList ops={ops} names={new Map([[f.id, f.name]])} onOpen={onOp} />}
    </Sheet>
  );
}

function FieldEditor({ f, onClose }: { f: cp.Field | null; onClose: () => void }) {
  const { db } = useApp();
  const [name, setName] = useState(f?.name ?? '');
  const [crop, setCrop] = useState(f?.crop ?? '');
  const [variety, setVariety] = useState(f?.variety ?? '');
  const [area, setArea] = useState(str(f?.area_ha));
  const [cad, setCad] = useState(f?.cadastre ?? '');
  const [error, setError] = useState<string | null>(null);
  function save() {
    if (!name.trim() || !crop.trim()) return setError('Servono un nome e la coltura.');
    cp.saveField(db, { name, crop, variety: variety || null, area_ha: num(area) ?? 0, cadastre: cad || null, notes: null }, f?.id);
    onClose();
  }
  return (
    <Sheet title={f ? 'Modifica appezzamento' : 'Nuovo appezzamento'} onClose={onClose}>
      <F label="Nome"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="es. Vigna del colle" /></F>
      <div className="grid2">
        <F label="Coltura"><input value={crop} onChange={(e) => setCrop(e.target.value)} placeholder="es. Vite da vino" /></F>
        <F label="Varietà"><input value={variety} onChange={(e) => setVariety(e.target.value)} placeholder="es. Sangiovese" /></F>
      </div>
      <div className="grid2">
        <F label="Superficie (ha)"><input inputMode="decimal" value={area} onChange={(e) => setArea(e.target.value)} placeholder="es. 1,5" /></F>
        <F label="Foglio e particella" hint="Facoltativo, dalla visura."><input value={cad} onChange={(e) => setCad(e.target.value)} placeholder="es. Fg 12 p.lla 345" /></F>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="actions">
        {f && <button className="btn" onClick={() => { cp.archiveField(db, f.id, !f.archived); onClose(); }}>{f.archived ? 'Ripristina' : 'Archivia'}</button>}
        <button className="btn primary" onClick={save}>Salva</button>
      </div>
    </Sheet>
  );
}

function OpEditor({ op, fieldId, onClose }: { op: cp.FieldOp | null; fieldId?: number; onClose: () => void }) {
  const { db } = useApp();
  const fields = useQuery((d) => cp.listFields(d));
  const [field, setField] = useState<number | null>(op?.field_id ?? fieldId ?? fields[0]?.id ?? null);
  const [kind, setKind] = useState<cp.OpKind>(op?.kind ?? 'trattamento');
  const [date, setDate] = useState(op?.date ?? todayIso());
  const [time, setTime] = useState(op?.time ?? '');
  const [product, setProduct] = useState(op?.product ?? '');
  const [reg, setReg] = useState(op?.reg_number ?? '');
  const [target, setTarget] = useState(op?.target ?? '');
  const [dose, setDose] = useState(str(op?.dose));
  const [doseUnit, setDoseUnit] = useState(op?.dose_unit ?? (kind === 'trattamento' ? 'kg/ha' : ''));
  const [qty, setQty] = useState(str(op?.quantity));
  const [unit, setUnit] = useState(op?.unit ?? '');
  const [area, setArea] = useState(str(op?.area_ha));
  const [wait, setWait] = useState(op?.wait_days != null ? String(op.wait_days) : '');
  const [operator, setOperator] = useState(op?.operator ?? '');
  const [cost, setCost] = useState(op?.cost_cents != null ? centsToInput(op.cost_cents) : '');
  const [notes, setNotes] = useState(op?.notes ?? '');
  const [error, setError] = useState<string | null>(null);
  const isT = kind === 'trattamento', isC = kind === 'concimazione', isH = kind === 'raccolta';
  const input: cp.OpInput = {
    field_id: field ?? 0, date, time: time || null, kind, product: product || null, reg_number: isT ? reg || null : null, target: isT ? target || null : null,
    dose: isT || isC ? num(dose) : null, dose_unit: isT || isC ? doseUnit || null : null, quantity: num(qty), unit: unit || (isH ? 'q' : null),
    area_ha: num(area), wait_days: isT && wait ? Number(wait) : null, operator: operator || null, cost_cents: inputToCents(cost), notes: notes || null,
  };
  const miss = cp.missingForRegister(input);
  function save() {
    if (!field) return setError('Scegli l’appezzamento.');
    cp.saveOp(db, input, op?.id);
    onClose();
  }
  return (
    <Sheet title={op ? 'Modifica operazione' : 'Nuova operazione'} onClose={onClose}>
      <F label="Appezzamento"><Picker value={field} onChange={setField} title="Appezzamento" options={fields.map((f) => ({ value: f.id as number | null, label: `${f.name} · ${f.crop}` }))} /></F>
      <F label="Operazione" group>
        <div className="kind-opts">
          {cp.OP_KINDS.map((k) => (
            <button key={k.value} type="button" className={`btn small ${kind === k.value ? 'primary' : ''}`} onClick={() => setKind(k.value)}><OpIcon kind={k.value} /> {k.label}</button>
          ))}
        </div>
      </F>
      <div className="grid2">
        <F label="Data"><input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></F>
        <F label="Ora" hint={isT ? 'Richiesta nel registro.' : undefined}><input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></F>
      </div>
      <F label={isT ? 'Prodotto commerciale' : isC ? 'Concime' : isH ? 'Prodotto raccolto' : 'Descrizione'}><input value={product} onChange={(e) => setProduct(e.target.value)} placeholder={isT ? 'es. nome in etichetta' : isC ? 'es. NPK 20-10-10' : isH ? 'es. uva' : 'es. potatura, erpicatura'} /></F>
      {isT && (
        <div className="grid2">
          <F label="N. di registrazione" hint="Sull'etichetta."><input value={reg} onChange={(e) => setReg(e.target.value)} /></F>
          <F label="Avversità"><input value={target} onChange={(e) => setTarget(e.target.value)} placeholder="es. peronospora" /></F>
        </div>
      )}
      {(isT || isC) && (
        <div className="grid2">
          <F label="Dose"><input inputMode="decimal" value={dose} onChange={(e) => setDose(e.target.value)} /></F>
          <F label="Unità della dose"><input value={doseUnit} onChange={(e) => setDoseUnit(e.target.value)} placeholder="kg/ha, l/ha, g/hl" /></F>
        </div>
      )}
      <div className="grid2">
        <F label={isH ? 'Quantità raccolta' : 'Quantità totale usata'}><input inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></F>
        <F label="Unità"><input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder={isH ? 'q' : 'kg, l'} /></F>
      </div>
      <div className="grid2">
        {(isT || isC) && <F label="Superficie trattata (ha)" hint="Vuota = tutto l'appezzamento."><input inputMode="decimal" value={area} onChange={(e) => setArea(e.target.value)} /></F>}
        {isT && <F label="Tempo di carenza (giorni)"><input inputMode="numeric" value={wait} onChange={(e) => setWait(e.target.value.replace(/\D/g, ''))} /></F>}
      </div>
      <div className="grid2">
        <F label="Operatore"><input value={operator} onChange={(e) => setOperator(e.target.value)} /></F>
        <F label="Costo (€)" hint="Prodotto, gasolio, contoterzista."><input inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} /></F>
      </div>
      <F label="Note"><input value={notes} onChange={(e) => setNotes(e.target.value)} /></F>
      {miss.length > 0 && <p className="small muted">Per il registro mancano: {miss.join(', ')}. Puoi salvare e completare dopo.</p>}
      {error && <p className="error">{error}</p>}
      <div className="actions">
        {op && <button className="btn danger" onClick={() => { cp.deleteOp(db, op.id); onClose(); }}>Elimina</button>}
        <button className="btn primary" onClick={save}>Salva</button>
      </div>
    </Sheet>
  );
}
