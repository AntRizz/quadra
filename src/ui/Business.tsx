import { useState } from 'react';
import { Field, Picker, Segmented, useApp, useQuery } from './common';
import * as biz from '../domain/business';

/** Profilo dell'impresa: nome, regime, gestione INPS. Crea anche le categorie d'impresa. */
export function BusinessProfileForm({ onSaved }: { onSaved?: () => void }) {
  const { db, toast } = useApp();
  const cur = useQuery((d) => biz.businessProfile(d));
  const [name, setName] = useState(cur?.name ?? '');
  const [agri, setAgri] = useState<'si' | 'no'>(cur ? (biz.isAgricultural(cur) ? 'si' : 'no') : 'si');
  const [regime, setRegime] = useState<biz.Regime>(cur?.regime ?? 'agri_art34');
  const [inps, setInps] = useState<biz.InpsGestione>(cur?.inps ?? 'cd_iap');
  const [coeff, setCoeff] = useState(cur?.coefficient ? String(Math.round(cur.coefficient * 100)) : '67');
  const [start, setStart] = useState(cur?.start_year ? String(cur.start_year) : '');
  const regimes = biz.REGIMES.filter((r) => r.agri === (agri === 'si'));
  const reg = regimes.some((r) => r.value === regime) ? regime : regimes[0].value;
  function save() {
    biz.saveBusinessProfile(db, {
      name: name || 'La mia impresa',
      regime: reg,
      inps,
      coefficient: reg === 'forfettario' ? Math.min(100, Math.max(1, Number(coeff) || 67)) / 100 : null,
      start_year: start ? Number(start) : null,
    });
    toast('Impresa salvata. Ora segna come "dell\'impresa" i conti aziendali.');
    onSaved?.();
  }
  return (
    <div className="card">
      <Field label="Nome dell'impresa"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="es. Azienda agricola Rossi" /></Field>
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
      <Field label="Contributi INPS">
        <Picker value={inps} onChange={setInps} title="Gestione INPS" options={biz.GESTIONI.map((g) => ({ value: g.value, label: g.label }))} />
      </Field>
      <p className="muted small">Serve a preparare categorie, tasse e scadenze giuste. Le stime fiscali arrivano nelle prossime versioni: per ora separa i soldi di casa da quelli dell&rsquo;impresa.</p>
      <div className="actions"><button className="btn primary" onClick={save}>{cur ? 'Salva' : 'Attiva lo spazio Impresa'}</button></div>
    </div>
  );
}

/** Interruttore Tutto / Casa / Impresa (compare solo se c'è almeno un conto dell'impresa). */
export function ScopeSwitch({ value, onChange }: { value: biz.ScopeFilter; onChange: (v: biz.ScopeFilter) => void }) {
  const has = useQuery((d) => biz.hasBusinessAccounts(d));
  if (!has) return null;
  return (
    <div className="scope-switch">
      <Segmented label="Ambito" value={value} onChange={onChange} options={[{ value: 'tutto', label: 'Tutto' }, { value: 'casa', label: '🏠 Casa' }, { value: 'impresa', label: '🚜 Impresa' }]} />
    </div>
  );
}

const SKEY = 'quadra-scope';
export function useScope(): [biz.ScopeFilter, (v: biz.ScopeFilter) => void] {
  const [v, setV] = useState<biz.ScopeFilter>(() => {
    try { return (localStorage.getItem(SKEY) as biz.ScopeFilter) || 'tutto'; } catch { return 'tutto'; }
  });
  return [v, (x) => { setV(x); try { localStorage.setItem(SKEY, x); } catch { /* comodità */ } }];
}
