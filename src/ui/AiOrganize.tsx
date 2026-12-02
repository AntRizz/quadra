// Interfaccia dell'aiuto AI facoltativo: pulsante "Organizza con l'AI", andata e ritorno con la chat,
// schermata di revisione e impostazioni. Se l'aiuto è spento non compare nulla fuori dalle impostazioni.
import { useMemo, useRef, useState } from 'react';
import { CategorySelect, Field, Money, Segmented, Sheet, useApp, useQuery, Help } from './common';
import { formatDate } from '../domain/dates';
import * as ai from '../ai/engine';
import { AiError, callAi } from '../ai/providers';
import type { ColumnMapping, Grid } from '../import/mapping';
import { isNative } from '../platform/native';

const GIRO = -1; // valore speciale nel selettore: giroconto

export function useAiEnabled(): boolean {
  return useQuery((d) => ai.aiSettings(d).enabled);
}

// ---------- Pulsante dopo l'import ----------

export function AiOrganizeButton({ ids, label = '✨ Organizza con l’AI' }: { ids: number[]; label?: string }) {
  const enabled = useAiEnabled();
  // i movimenti si fissano all'apertura: salvando escono dalla coda, ma il pannello deve restare aperto sul riepilogo
  const [open, setOpen] = useState<number[] | null>(null);
  return (
    <>
      {enabled && ids.length > 0 && <button className="btn" onClick={() => setOpen(ids)}>{label}</button>}
      {open && <AiOrganizeSheet ids={open} onClose={() => setOpen(null)} />}
    </>
  );
}

type Step = { k: 'intro' } | { k: 'wait' } | { k: 'review'; proposals: ai.Proposal[] } | { k: 'done'; saved: number; rules: number };

export function AiOrganizeSheet({ ids, onClose }: { ids: number[]; onClose: () => void }) {
  const { db } = useApp();
  const settings = ai.aiSettings(db);
  const mode = ai.effectiveMode(db);
  const ctx = useMemo(() => ai.buildContext(db, ids), [db, ids]);
  const [step, setStep] = useState<Step>({ k: 'intro' });
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  async function viaKey() {
    setError(null);
    setStep({ k: 'wait' });
    abort.current = new AbortController();
    try {
      const p = ai.buildCategorizePrompt(ctx, 'app');
      const text = await callAi({ provider: settings.provider, model: settings.model, key: ai.aiKey(db), system: p.system, user: p.user, signal: abort.current.signal });
      setStep({ k: 'review', proposals: ai.parseCategorizeResponse(text, ctx) });
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return;
      setError(e instanceof AiError || e instanceof Error ? e.message : String(e));
      setStep({ k: 'intro' });
    }
  }

  function close() {
    abort.current?.abort();
    onClose();
  }

  const provider = ai.PROVIDERS[settings.provider];
  return (
    <Sheet title="Organizza con l’AI" onClose={close}>
      {step.k === 'intro' && (
        <>
          <p className="small">
            {ctx.items.length} movimenti da sistemare{ids.length > ctx.items.length ? ` (i primi ${ai.MAX_ITEMS}: gli altri al giro dopo)` : ''}. L&rsquo;AI propone categoria{ctx.business ? ' e ambito Casa/Impresa' : ''}, ti chiede solo i dubbi e tu confermi prima di salvare.
          </p>
          <SentDataNote ctx={ctx} />
          {error && <p className="error">{error}</p>}
          {mode === 'chiave' ? (
            <>
              <p className="small muted">Invio diretto a {provider.label}, modello {settings.model}, con la tua chiave. Costo a consumo sul tuo conto, di solito pochi centesimi.</p>
              <button className="btn primary wide" onClick={() => void viaKey()}>Invia a {provider.chatLabel} e organizza</button>
            </>
          ) : (
            <RoundTrip
              prompt={ai.chatPrompt(ctx)}
              chatUrl={provider.chat}
              chatLabel={provider.chatLabel}
              onAnswer={(text) => setStep({ k: 'review', proposals: ai.parseCategorizeResponse(text, ctx) })}
            />
          )}
        </>
      )}
      {step.k === 'wait' && (
        <div className="center">
          <p>L&rsquo;AI sta leggendo i movimenti…</p>
          <button className="btn" onClick={() => { abort.current?.abort(); setStep({ k: 'intro' }); }}>Annulla</button>
        </div>
      )}
      {step.k === 'review' && <Review proposals={step.proposals} onSaved={(saved, rules) => setStep({ k: 'done', saved, rules })} />}
      {step.k === 'done' && (
        <>
          <p className="ok-note">
            Fatto: {step.saved} movimenti sistemati{step.rules ? `, ${step.rules} regole nuove per i prossimi import (le trovi in Altro › Regole)` : ''}.
          </p>
          <button className="btn primary wide" onClick={onClose}>Chiudi</button>
        </>
      )}
    </Sheet>
  );
}

function SentDataNote({ ctx }: { ctx: ai.AiContext }) {
  return (
    <details className="small">
      <summary>Cosa esce dal telefono</summary>
      <p className="muted">
        Solo data, importo, descrizione e nome del conto dei movimenti qui sopra, con IBAN, numeri di carta, codici ed email tolti; l&rsquo;elenco delle tue categorie e {ctx.examples.length ? `${ctx.examples.length} esempi di esercenti già categorizzati da te` : 'nessun altro dato'}. Niente saldi, PIN, nomi delle persone salvate o altri movimenti.
      </p>
    </details>
  );
}

// ---------- Andata e ritorno con la chat dell'utente ----------

function RoundTrip({ prompt, chatUrl, chatLabel, onAnswer }: { prompt: string; chatUrl: string; chatLabel: string; onAnswer: (text: string) => void }) {
  const { toast } = useApp();
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      toast('Copiato: incollalo nella chat AI.');
    } catch {
      setError('Copia non riuscita: usa "Condividi".');
    }
  }

  async function share() {
    try {
      if (isNative()) {
        const { Share } = await import('@capacitor/share');
        await Share.share({ title: 'Movimenti per l’AI', text: prompt, dialogTitle: 'Invia alla tua app AI' });
      } else if (navigator.share) {
        await navigator.share({ title: 'Movimenti per l’AI', text: prompt });
      } else await copy();
    } catch {
      /* annullato dall'utente */
    }
  }

  function read(text: string) {
    setError(null);
    try {
      onAnswer(text);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function readFile(f: File | undefined) {
    if (f) read(await f.text());
  }

  return (
    <>
      <ol className="small steps">
        <li>Copia (o condividi) istruzioni e movimenti.</li>
        <li>Incollali in una chat nuova di {chatLabel} (o un&rsquo;altra AI) e rispondi alle sue domande.</li>
        <li>Copia la risposta finale e incollala qui sotto.</li>
      </ol>
      <div className="actions left">
        <button className="btn primary" onClick={() => void copy()}>📋 Copia</button>
        <button className="btn" onClick={() => void share()}>Condividi</button>
        <a className="btn" href={chatUrl} target="_blank" rel="noopener noreferrer">Apri {chatLabel} ↗</a>
      </div>
      <Field label="Risposta dell’AI" hint="Va bene anche tutta la risposta: Quadra cerca da sola il blocco di dati.">
        <textarea rows={5} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Incolla qui la risposta finale" />
      </Field>
      {error && <p className="error">{error}</p>}
      <div className="actions left">
        <button className="btn primary" disabled={!answer.trim()} onClick={() => read(answer)}>Leggi la risposta</button>
        <span className="file-btn">
          <input type="file" accept=".json,.txt,application/json,text/plain" onChange={(e) => { void readFile(e.target.files?.[0]); e.target.value = ''; }} />
          <span className="file-btn-face" aria-hidden="true">📄 Da file</span>
        </span>
      </div>
    </>
  );
}

// ---------- Revisione prima di salvare ----------

interface Row {
  p: ai.Proposal;
  value: number | null; // categoria, GIRO o null (da decidere)
  remember: boolean;
  pattern: string;
  include: boolean;
}

const choiceValue = (c: ai.Choice | null) => (c == null ? null : c.kind === 'giroconto' ? GIRO : c.category_id);

function Review({ proposals, onSaved }: { proposals: ai.Proposal[]; onSaved: (saved: number, rules: number) => void }) {
  const { db } = useApp();
  const labels = useQuery((d) => new Map(ai.buildContext(d, []).categories.map((c) => [c.id, c.label])));
  const [rows, setRows] = useState<Row[]>(() =>
    proposals.map((p) => {
      const pattern = p.pattern ?? ai.fallbackPattern(p.item.description) ?? '';
      return { p, value: choiceValue(p.choice), pattern, remember: !!p.pattern && p.confidence !== 'bassa', include: p.choice != null };
    }),
  );
  const set = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const ready = rows.filter((r) => r.include && r.value != null);
  const questions = rows.filter((r) => r.p.question && r.value == null).length;

  function save() {
    const decisions: ai.Decision[] = ready.map((r) => ({
      id: r.p.item.id,
      description: r.p.item.description,
      amount_cents: r.p.item.amount_cents,
      choice: r.value === GIRO ? { kind: 'giroconto' } : { kind: 'categoria', category_id: r.value! },
      remember: r.remember ? r.pattern : null,
    }));
    const res = ai.applyDecisions(db, decisions);
    onSaved(res.saved, res.rules);
  }

  const optLabel = (c: ai.Choice) => (c.kind === 'giroconto' ? 'Giroconto' : (labels.get(c.category_id) ?? `C${c.category_id}`));

  return (
    <>
      <p className="small">
        Controlla e correggi: si salva solo ciò che è spuntato. {questions ? <b>{questions === 1 ? 'Una domanda' : `${questions} domande`} per te.</b> : null}
      </p>
      <ul className="list ai-review">
        {rows.map((r, i) => {
          const it = r.p.item;
          const valid = !!ai.validPattern(r.pattern, it.description);
          return (
            <li key={it.id} className={`ai-row ${r.include ? '' : 'off'}`}>
              <div className="row">
                <label className="check">
                  <input type="checkbox" checked={r.include} disabled={r.value == null} onChange={(e) => set(i, { include: e.target.checked })} aria-label="Salva questo movimento" />
                  <span>
                    <span className="row-title">{it.description || '(senza descrizione)'}</span>
                    <span className="row-sub">{formatDate(it.date)} · {it.account} · <span className={`chip ${r.p.confidence === 'alta' ? '' : 'guess'}`}>{r.p.confidence === 'alta' ? 'sicura' : r.p.confidence === 'media' ? 'probabile' : 'incerta'}</span></span>
                  </span>
                </label>
                <Money cents={it.amount_cents} signed />
              </div>
              {r.p.question && (
                <div className="ai-question">
                  <p className="small"><b>❓ {r.p.question}</b></p>
                  <div className="actions left">
                    {r.p.options.map((o) => {
                      const v = choiceValue(o);
                      return (
                        <button key={String(v)} className={`chip tag ${r.value === v ? 'on' : ''}`} onClick={() => set(i, { value: v, include: true, remember: valid })}>
                          {optLabel(o)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              <CategorySelect
                value={r.value}
                onChange={(v) => set(i, { value: v, include: v != null })}
                kind={it.amount_cents < 0 ? 'uscita' : 'entrata'}
                extra={[{ value: GIRO, label: 'Giroconto (tra conti miei)', group: '' }]}
              />
              {r.value != null && (
                <div className="ai-remember small">
                  <label className="check">
                    <input type="checkbox" checked={r.remember && valid} disabled={!valid} onChange={(e) => set(i, { remember: e.target.checked })} />
                    Ricorda per i prossimi import, se contiene:
                  </label>
                  <input className="ai-pattern" value={r.pattern} onChange={(e) => set(i, { pattern: e.target.value, remember: true })} aria-label="Testo della regola" placeholder="nome dell’esercente" />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <button className="btn primary wide" disabled={!ready.length} onClick={save}>
        Salva {ready.length} movimenti{ready.filter((r) => r.remember && ai.validPattern(r.pattern, r.p.item.description)).length ? ' e le regole' : ''}
      </button>
    </>
  );
}

// ---------- Colonne del file ----------

export function AiColumnsButton({ grid, onMapping }: { grid: Grid; onMapping: (m: ColumnMapping) => void }) {
  const { db, toast } = useApp();
  const enabled = useAiEnabled();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!enabled) return null;
  const s = ai.aiSettings(db);
  const mode = ai.effectiveMode(db);
  const apply = (text: string) => {
    onMapping(ai.parseColumnsResponse(text, grid));
    setOpen(false);
    toast('Colonne impostate dall’AI: controlla l’anteprima.');
  };
  async function viaKey() {
    setBusy(true);
    setError(null);
    try {
      const p = ai.buildColumnsPrompt(grid, 'app');
      apply(await callAi({ provider: s.provider, model: s.model, key: ai.aiKey(db), system: p.system, user: p.user }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  const prov = ai.PROVIDERS[s.provider];
  return (
    <>
      <button className="btn small" onClick={() => setOpen(true)}>✨ Riconosci le colonne con l&rsquo;AI</button>
      {open && (
        <Sheet title="Colonne con l’AI" onClose={() => setOpen(false)}>
          <div className="help-inline"><Help>Esce solo l&rsquo;inizio del file (prime 12 righe), con IBAN, numeri di carta e codici tolti.</Help></div>
          {error && <p className="error">{error}</p>}
          {mode === 'chiave' ? (
            <button className="btn primary wide" disabled={busy} onClick={() => void viaKey()}>{busy ? 'Attendi…' : `Chiedi a ${prov.chatLabel}`}</button>
          ) : (
            <RoundTrip
              prompt={(() => { const p = ai.buildColumnsPrompt(grid, 'chat'); return `${p.system}\n\n${p.user}\n`; })()}
              chatUrl={prov.chat}
              chatLabel={prov.chatLabel}
              onAnswer={apply}
            />
          )}
        </Sheet>
      )}
    </>
  );
}

// ---------- Impostazioni ----------

export function AiSettingsCard() {
  const { db, toast } = useApp();
  const s = useQuery((d) => ai.aiSettings(d));
  const hasKey = useQuery((d) => !!ai.aiKey(d));
  const [key, setKey] = useState('');
  const save = (patch: Partial<ai.AiSettings>) => ai.saveAiSettings(db, { ...s, ...patch });
  const prov = ai.PROVIDERS[s.provider];
  return (
    <>
      <div className="card">
        <label className="check">
          <input type="checkbox" checked={s.enabled} onChange={(e) => save({ enabled: e.target.checked })} />
          <b>Usa l&rsquo;aiuto AI dopo l&rsquo;import</b>
        </label>
        <div className="help-inline"><Help>Facoltativo e spento di base: Quadra funziona uguale senza. Se lo accendi, dopo l&rsquo;import compare &ldquo;Organizza con l&rsquo;AI&rdquo;. I movimenti escono dal telefono solo quando premi tu il pulsante che li invia o li copia, e solo verso il servizio AI che scegli.</Help></div>
      </div>
      {s.enabled && (
        <div className="card">
          <Field label="Servizio AI" group>
            <Segmented<ai.AiProvider>
              label="Servizio AI"
              value={s.provider}
              onChange={(v) => save({ provider: v, model: ai.PROVIDERS[v].models[0] })}
              options={(Object.keys(ai.PROVIDERS) as ai.AiProvider[]).map((p) => ({ value: p, label: ai.PROVIDERS[p].chatLabel }))}
            />
          </Field>
          <Field label="Come" group>
            <Segmented<ai.AiMode>
              label="Come"
              value={s.mode}
              onChange={(v) => save({ mode: v })}
              options={[{ value: 'copia', label: 'Copia e incolla' }, { value: 'chiave', label: 'Con la mia chiave' }]}
            />
          </Field>
          {s.mode === 'copia' ? (
            <p className="small muted">Quadra prepara istruzioni e movimenti; tu li incolli nel tuo {prov.chatLabel} (va bene l&rsquo;abbonamento che hai già), rispondi alle domande e incolli qui la risposta. Nessun costo in più.</p>
          ) : (
            <>
              <Field label="Modello" hint="Puoi scriverne un altro se il fornitore lo cambia.">
                <input list="ai-models" value={s.model} onChange={(e) => save({ model: e.target.value.trim() })} />
                <datalist id="ai-models">{prov.models.map((m) => <option key={m} value={m} />)}</datalist>
              </Field>
              <Field label={hasKey ? 'Chiave API (salvata)' : 'Chiave API'} hint={`${prov.keyHint} Resta su questo telefono, cifrata col tuo PIN insieme agli altri dati (anche nel backup cifrato).`}>
                <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder={hasKey ? '••••••••' : 'Incolla la chiave'} />
              </Field>
              <div className="actions left">
                <button className="btn small" disabled={!key.trim()} onClick={() => { ai.setAiKey(db, key); setKey(''); toast('Chiave salvata su questo telefono.'); }}>Salva chiave</button>
                {hasKey && <button className="btn small danger" onClick={() => { ai.setAiKey(db, ''); toast('Chiave cancellata.'); }}>Cancella chiave</button>}
              </div>
              <div className="help-inline"><Help>Paghi a consumo direttamente il fornitore: per un estratto conto mensile di solito pochi centesimi. Imposta un tetto di spesa sul suo sito.</Help></div>
            </>
          )}
        </div>
      )}
    </>
  );
}
