import { createContext, useContext, useState, type ReactNode } from 'react';
import { Field, Picker, Segmented, centsToInput, inputToCents, useApp, useQuery } from './common';
import * as biz from '../domain/business';

/** Profilo dell'impresa: regime, IVA, contributi e dati per le stime. Crea anche le categorie d'impresa. */
export function BusinessProfileForm({ onSaved }: { onSaved?: () => void }) {
  const { db, toast } = useApp();
  const cur = useQuery((d) => biz.businessProfile(d));
  const [name, setName] = useState(cur?.name ?? '');
  const [agri, setAgri] = useState<'si' | 'no'>(cur ? (biz.isAgricultural(cur) ? 'si' : 'no') : 'si');
  const [regime, setRegime] = useState<biz.Regime>(cur?.regime ?? 'agri_art34');
  const [inps, setInps] = useState<biz.InpsGestione>(cur?.inps ?? 'cd_iap');
  const [coeff, setCoeff] = useState(cur?.coefficient ? String(Math.round(cur.coefficient * 100)) : '67');
  const [start, setStart] = useState(cur?.start_year ? String(cur.start_year) : '');
  const [vat, setVat] = useState(cur?.vat_number ?? '');
  const [period, setPeriod] = useState<'mensile' | 'trimestrale'>(cur?.vat_period ?? 'trimestrale');
  const [comp, setComp] = useState(cur?.comp_rate != null ? String(cur.comp_rate).replace('.', ',') : '');
  const [isa, setIsa] = useState<'si' | 'no'>(cur?.isa ? 'si' : 'no');
  const [rid35, setRid35] = useState<'si' | 'no'>(cur?.riduzione35 ? 'si' : 'no');
  const [gsRid, setGsRid] = useState<'si' | 'no'>(cur?.gs_ridotta ? 'si' : 'no');
  const [inpsAnnual, setInpsAnnual] = useState(cur?.inps_annual_cents != null ? centsToInput(cur.inps_annual_cents) : '');
  const [dom, setDom] = useState(cur?.rendita_dominicale_cents != null ? centsToInput(cur.rendita_dominicale_cents) : '');
  const [agr, setAgr] = useState(cur?.rendita_agraria_cents != null ? centsToInput(cur.rendita_agraria_cents) : '');
  const [other, setOther] = useState(cur?.other_income_cents != null ? centsToInput(cur.other_income_cents) : '');
  const [addiz, setAddiz] = useState(cur?.addizionali_pct != null ? String(cur.addizionali_pct).replace('.', ',') : '2');
  const [prevTax, setPrevTax] = useState(cur?.prev_tax_cents != null ? centsToInput(cur.prev_tax_cents) : '');
  const [prevAcc, setPrevAcc] = useState(cur?.prev_acconti_cents != null ? centsToInput(cur.prev_acconti_cents) : '');
  const regimes = biz.REGIMES.filter((r) => r.agri === (agri === 'si'));
  const reg = regimes.some((r) => r.value === regime) ? regime : regimes[0].value;
  const hasVat = reg !== 'forfettario' && reg !== 'agri_esonero';
  const num = (s: string) => (s.trim() ? Number(s.replace(',', '.')) : null);
  function save() {
    biz.saveBusinessProfile(db, {
      ...cur,
      name: name || 'La mia impresa',
      regime: reg,
      inps,
      coefficient: reg === 'forfettario' ? Math.min(100, Math.max(1, Number(coeff) || 67)) / 100 : null,
      start_year: start ? Number(start) : null,
      vat_number: vat.replace(/^IT/i, '').replace(/\s/g, '') || null,
      vat_period: period,
      comp_rate: reg === 'agri_art34' ? num(comp) : null,
      isa: isa === 'si',
      riduzione35: rid35 === 'si',
      gs_ridotta: gsRid === 'si',
      inps_annual_cents: inputToCents(inpsAnnual),
      rendita_dominicale_cents: inputToCents(dom),
      rendita_agraria_cents: inputToCents(agr),
      other_income_cents: inputToCents(other),
      addizionali_pct: num(addiz),
      prev_tax_cents: inputToCents(prevTax),
      prev_acconti_cents: inputToCents(prevAcc),
    });
    toast(cur ? 'Profilo salvato.' : 'Impresa salvata. Ora segna come "dell\'impresa" i conti aziendali.');
    onSaved?.();
  }
  const yn = (label: string, v: 'si' | 'no', set: (x: 'si' | 'no') => void) => (
    <Segmented label={label} value={v} onChange={set} options={[{ value: 'no', label: 'No' }, { value: 'si', label: 'Sì' }]} />
  );
  return (
    <>
      <div className="card">
        <h3>L&rsquo;impresa</h3>
        <Field label="Nome dell'impresa"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="es. Azienda agricola Rossi" /></Field>
        <Field label="Partita IVA" hint="Serve a riconoscere le fatture emesse da quelle ricevute."><input inputMode="numeric" value={vat} onChange={(e) => setVat(e.target.value.toUpperCase())} placeholder="11 cifre" /></Field>
        <Field label="Attività agricola?" group>
          <Segmented label="Attività agricola" value={agri} onChange={(v) => { setAgri(v); setInps(v === 'si' ? 'cd_iap' : 'artigiani'); }} options={[{ value: 'si', label: 'Agricola' }, { value: 'no', label: 'Non agricola' }]} />
        </Field>
        <Field label="Regime fiscale">
          <Picker value={reg} onChange={setRegime} title="Regime fiscale" options={regimes.map((r) => ({ value: r.value, label: r.label }))} />
        </Field>
        {reg === 'forfettario' && (
          <div className="grid2">
            <Field label="Coefficiente ATECO (%)" hint="Es. 40 commercio, 67 altre attività, 78 professioni, 86 costruzioni."><input inputMode="numeric" value={coeff} onChange={(e) => setCoeff(e.target.value.replace(/\D/g, ''))} /></Field>
            <Field label="Anno di inizio" hint="Per l'aliquota al 5% dei primi 5 anni."><input inputMode="numeric" value={start} onChange={(e) => setStart(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="es. 2024" /></Field>
          </div>
        )}
        {hasVat && (
          <Field label="Liquidazione IVA" group>
            <Segmented label="Liquidazione IVA" value={period} onChange={setPeriod} options={[{ value: 'trimestrale', label: 'Trimestrale' }, { value: 'mensile', label: 'Mensile' }]} />
          </Field>
        )}
        {reg === 'agri_art34' && (
          <Field label="Percentuale di compensazione (%)" hint="Quella del prodotto che vendi di più (es. 4 cereali, 7,3 olio, 8,8 latte, 12,3 vino). Si può cambiare fattura per fattura.">
            <input inputMode="decimal" value={comp} onChange={(e) => setComp(e.target.value)} placeholder="es. 7,3" />
          </Field>
        )}
      </div>
      <div className="card">
        <h3>Contributi</h3>
        <Field label="Gestione INPS">
          <Picker value={inps} onChange={setInps} title="Gestione INPS" options={biz.GESTIONI.map((g) => ({ value: g.value, label: g.label }))} />
        </Field>
        {(inps === 'artigiani' || inps === 'commercianti') && reg === 'forfettario' && (
          <Field label="Riduzione contributiva del 35%?" group>{yn('Riduzione 35%', rid35, setRid35)}</Field>
        )}
        {inps === 'gestione_separata' && (
          <Field label="Pensionato o già iscritto a un'altra cassa?" hint="Aliquota 24% invece di 26,07%." group>{yn('Aliquota ridotta', gsRid, setGsRid)}</Field>
        )}
        {(inps === 'cd_iap' || inps === 'cassa') && (
          <Field label="Contributi annui (€)" hint={inps === 'cd_iap' ? 'Dall’avviso INPS: si pagano in 4 rate (16 luglio, 16 settembre, 16 novembre, 16 gennaio).' : 'Dall’avviso della tua cassa.'}>
            <input inputMode="decimal" value={inpsAnnual} onChange={(e) => setInpsAnnual(e.target.value)} placeholder="es. 3.200" />
          </Field>
        )}
      </div>
      <div className="card">
        <h3>Per le stime delle tasse</h3>
        {agri === 'si' && (
          <div className="grid2">
            <Field label="Reddito dominicale (€)" hint="Somma delle particelle, dalla visura catastale."><input inputMode="decimal" value={dom} onChange={(e) => setDom(e.target.value)} /></Field>
            <Field label="Reddito agrario (€)"><input inputMode="decimal" value={agr} onChange={(e) => setAgr(e.target.value)} /></Field>
          </div>
        )}
        {reg !== 'forfettario' && (
          <>
            <Field label="Altri redditi dell'anno (€)" hint="Stipendio, pensione, affitti: servono a capire in che scaglione IRPEF cade l'impresa."><input inputMode="decimal" value={other} onChange={(e) => setOther(e.target.value)} placeholder="0" /></Field>
            <Field label="Addizionali regionale + comunale (%)"><input inputMode="decimal" value={addiz} onChange={(e) => setAddiz(e.target.value)} /></Field>
          </>
        )}
        {reg === 'semplificato' && <Field label="Soggetto agli ISA?" hint="Se sì, gli acconti sono 50% e 50%." group>{yn('ISA', isa, setIsa)}</Field>}
        <Field label="Imposta dell'anno scorso (€)" hint="Facoltativa: dal modello Redditi. Serve a calcolare gli acconti; se vuota uso la stima dell'app.">
          <input inputMode="decimal" value={prevTax} onChange={(e) => setPrevTax(e.target.value)} />
        </Field>
        <Field label="Acconti già versati per l'anno scorso (€)" hint="Facoltativi: servono a calcolare il saldo di giugno (imposta meno acconti).">
          <input inputMode="decimal" value={prevAcc} onChange={(e) => setPrevAcc(e.target.value)} />
        </Field>
      </div>
      <div className="actions"><button className="btn primary" onClick={save}>{cur ? 'Salva' : 'Attiva lo spazio Impresa'}</button></div>
    </>
  );
}

/** Ambito scelto in alto: vale per tutte le schede. All'apertura è sempre "Insieme" (decisione di Anto). */
const ScopeCtx = createContext<[biz.ScopeFilter, (v: biz.ScopeFilter) => void]>(['tutto', () => {}]);

export function ScopeProvider({ children }: { children: ReactNode }) {
  const [v, setV] = useState<biz.ScopeFilter>('tutto');
  return <ScopeCtx.Provider value={[v, setV]}>{children}</ScopeCtx.Provider>;
}

export function useScope(): [biz.ScopeFilter, (v: biz.ScopeFilter) => void] {
  return useContext(ScopeCtx);
}

/** Selettore Insieme / Casa / Impresa sotto la barra in alto (compare solo se c'è almeno un conto dell'impresa). */
export function GlobalScopeSwitch() {
  const has = useQuery((d) => biz.hasBusinessAccounts(d));
  const [value, onChange] = useScope();
  if (!has) return null;
  return (
    <div className={`scope-strip scope-${value}`}>
      <Segmented label="Ambito" value={value} onChange={onChange} options={[{ value: 'tutto', label: 'Insieme' }, { value: 'casa', label: '🏠 Casa' }, { value: 'impresa', label: '🚜 Impresa' }]} />
    </div>
  );
}

/** Scelta Casa/Impresa negli editor (piani, salvadanai, scadenze): compare solo se c'è un'impresa. */
export function ScopeField({ value, onChange, label = 'Di chi è', allowAuto }: { value: 'casa' | 'impresa' | null; onChange: (v: 'casa' | 'impresa' | null) => void; label?: string; allowAuto?: boolean }) {
  const has = useQuery((d) => !!biz.businessProfile(d));
  if (!has) return null;
  const opts: { value: 'auto' | 'casa' | 'impresa'; label: string }[] = [
    ...(allowAuto ? [{ value: 'auto' as const, label: 'Dal conto' }] : []),
    { value: 'casa', label: '🏠 Casa' },
    { value: 'impresa', label: '🚜 Impresa' },
  ];
  return (
    <Field label={label} group>
      <Segmented label={label} value={value ?? (allowAuto ? 'auto' : 'casa')} onChange={(v) => onChange(v === 'auto' ? null : v)} options={opts} />
    </Field>
  );
}

/** Ambito scelto in alto, come 'casa' | 'impresa' | null (null = Insieme). */
export function useScopeValue(): 'casa' | 'impresa' | null {
  const [s] = useScope();
  return s === 'tutto' ? null : s;
}
