import { Ic } from './icons';
import { Paperclip, Star, Tag } from 'lucide-react';
// Etichette, filtri salvati, selezione multipla e garanzie nella pagina Movimenti.
import { useState } from 'react';
import { CategorySelect, Empty, Field, Money, Picker, Sheet, useApp, useQuery, Help } from './common';
import * as extras from '../domain/extras';
import { formatDate } from '../domain/dates';

/** Scelta delle etichette di un movimento: chip da accendere e spegnere, più una nuova. */
export function TagPicker({ value, onChange, suggest = [], hint }: { value: number[]; onChange: (ids: number[]) => void; suggest?: readonly string[]; hint?: string }) {
  const { db } = useApp();
  const tags = useQuery((d) => extras.listTags(d, true));
  const [name, setName] = useState('');
  const shown = tags.filter((t) => !t.archived || value.includes(t.id));
  // proposte (es. per i giroconti): compaiono finché non esiste un'etichetta con quel nome; un tocco la crea e la accende
  const missing = suggest.filter((s) => !tags.some((t) => !t.archived && t.name.toLowerCase() === s.toLowerCase()));
  const add = () => {
    if (!name.trim()) return;
    const id = extras.ensureTag(db, name);
    if (!value.includes(id)) onChange([...value, id]);
    setName('');
  };
  return (
    <Field label="Etichette" hint={hint ?? 'Per raggruppare spese di categorie diverse: un viaggio, i lavori in casa, una pratica.'}>
      <div className="tag-pick">
        {shown.map((t) => {
          const on = value.includes(t.id);
          return (
            <button key={t.id} type="button" className={`chip tag ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== t.id) : [...value, t.id])}>
              <Ic i={Tag} /> {t.name}
            </button>
          );
        })}
        {missing.map((s) => (
          <button key={`s-${s}`} type="button" className="chip tag suggest" aria-pressed={false} onClick={() => { const id = extras.ensureTag(db, s); if (!value.includes(id)) onChange([...value, id]); }}>
            <Ic i={Tag} /> {s}
          </button>
        ))}
        <span className="tag-new">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nuova etichetta" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} aria-label="Nuova etichetta" />
          <button type="button" className="btn small" onClick={add} disabled={!name.trim()}>Aggiungi</button>
        </span>
      </div>
    </Field>
  );
}

/** Garanzia sull'acquisto: nessuna, 24 mesi dalla data (garanzia legale) o una data scelta. */
export function WarrantyField({ date, value, onChange }: { date: string; value: string | null; onChange: (v: string | null) => void }) {
  const legal = extras.warrantyFrom(date);
  const mode = value == null ? 'no' : value === legal ? 'legale' : 'data';
  return (
    <Field label="Garanzia" hint={value ? `Ti avviso un mese prima che scada (${formatDate(value)}). Allega lo scontrino: serve per farla valere.` : 'Per elettrodomestici, telefoni, attrezzi: la garanzia legale in Italia è di 24 mesi.'}>
      <div className="seg small" role="group" aria-label="Garanzia">
        <button type="button" className={mode === 'no' ? 'on' : ''} onClick={() => onChange(null)}>Nessuna</button>
        <button type="button" className={mode === 'legale' ? 'on' : ''} onClick={() => onChange(legal)}>24 mesi</button>
        <button type="button" className={mode === 'data' ? 'on' : ''} onClick={() => onChange(value && mode === 'data' ? value : extras.warrantyFrom(date, 12))}>Altra data</button>
      </div>
      {mode === 'data' && <input type="date" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} aria-label="Scadenza della garanzia" />}
    </Field>
  );
}

function isEmpty(f: extras.TxFilterState) {
  return f.accountId == null && !f.month && f.cat == null && !f.search.trim() && f.tagId == null;
}
function same(a: extras.TxFilterState, b: extras.TxFilterState) {
  return a.accountId === b.accountId && a.month === b.month && a.cat === b.cat && a.search.trim() === b.search.trim() && a.tagId === b.tagId;
}

/** Filtri salvati come chip sopra la lista, più "Salva filtro" quando ce n'è uno acceso. */
export function SavedFilters({ current, onApply }: { current: extras.TxFilterState; onApply: (f: extras.TxFilterState) => void }) {
  const { db, toast } = useApp();
  const saved = useQuery((d) => extras.listSavedFilters(d));
  const [naming, setNaming] = useState<string | null>(null);
  const match = saved.find((s) => same(s.filter, current));
  if (!saved.length && isEmpty(current)) return null;
  return (
    <div className="saved-filters">
      {saved.map((s) => (
        <span key={s.id} className={`chip filter ${match?.id === s.id ? 'on' : ''}`}>
          <button type="button" onClick={() => onApply(s.filter)}>{s.name}</button>
          <button type="button" aria-label={`Elimina il filtro ${s.name}`} onClick={() => { if (window.confirm(`Eliminare il filtro "${s.name}"?`)) extras.deleteSavedFilter(db, s.id); }}>×</button>
        </span>
      ))}
      {!isEmpty(current) && !match && naming == null && <button type="button" className="btn small" onClick={() => setNaming('')}><Ic i={Star} /> Salva filtro</button>}
      {!isEmpty(current) && <button type="button" className="btn small" onClick={() => onApply({ accountId: null, month: '', cat: null, search: '', tagId: null })}>Azzera</button>}
      {naming != null && (
        <span className="tag-new">
          <input autoFocus value={naming} onChange={(e) => setNaming(e.target.value)} placeholder="Nome, es. Spese auto" aria-label="Nome del filtro" />
          <button type="button" className="btn small primary" onClick={() => { extras.saveFilter(db, naming, current); toast('Filtro salvato.'); setNaming(null); }}>Salva</button>
          <button type="button" className="btn small" onClick={() => setNaming(null)}>Annulla</button>
        </span>
      )}
    </div>
  );
}

/** Barra in basso quando si selezionano più movimenti. */
export function BulkBar({ ids, allIds, onSelect, onDone }: { ids: number[]; allIds: number[]; onSelect: (ids: number[]) => void; onDone: () => void }) {
  const { db, toast } = useApp();
  const tags = useQuery((d) => extras.listTags(d));
  const [newTag, setNewTag] = useState('');
  const [typing, setTyping] = useState(false);
  const n = ids.length;
  const tagOptions = [...tags.map((t) => ({ value: t.id as number | null, label: t.name })), { value: -1 as number | null, label: '+ Nuova etichetta…' }];
  const applyTag = (tagId: number) => {
    const added = extras.addTagToMany(db, ids, tagId);
    toast(`Etichetta messa su ${added} ${added === 1 ? 'movimento' : 'movimenti'}.`);
    onDone();
  };
  return (
    <div className="bulk-bar" role="region" aria-label="Azioni sui movimenti selezionati">
      <div className="bulk-head">
        <b>{n} {n === 1 ? 'selezionato' : 'selezionati'}</b>
        <button className="btn small" onClick={() => onSelect(n === allIds.length ? [] : allIds)}>{n === allIds.length ? 'Nessuno' : 'Tutti quelli in lista'}</button>
        <button className="btn small" onClick={onDone}>Annulla</button>
      </div>
      {n > 0 && (
        <div className="bulk-actions">
          <CategorySelect
            value={null}
            allowEmpty={false}
            label="Cambia categoria"
            onChange={(v) => {
              if (v == null) return;
              extras.setCategoryMany(db, ids, v);
              toast(`Categoria cambiata su ${n} movimenti (i giroconti restano giroconti).`);
              onDone();
            }}
          />
          {typing || !tags.length ? (
            <span className="tag-new">
              <input value={newTag} onChange={(e) => setNewTag(e.target.value)} placeholder="Etichetta" aria-label="Nuova etichetta" />
              <button className="btn small" disabled={!newTag.trim()} onClick={() => applyTag(extras.ensureTag(db, newTag))}><Ic i={Tag} /> Metti</button>
            </span>
          ) : (
            <Picker value={null} title="Etichetta" placeholder="Etichetta" options={tagOptions} onChange={(v) => (v === -1 ? setTyping(true) : v != null && applyTag(v))} />
          )}
          <button
            className="btn danger"
            onClick={() => {
              if (!window.confirm(`Eliminare ${n} ${n === 1 ? 'movimento' : 'movimenti'}? Non si torna indietro (salvo un backup).`)) return;
              extras.deleteMany(db, ids);
              toast(`${n} movimenti eliminati.`);
              onDone();
            }}
          >
            Elimina
          </button>
        </div>
      )}
    </div>
  );
}

/** Elenco etichette: filtra, attiva (va sui movimenti nuovi), archivia, elimina. */
export function TagsSheet({ onClose, onFilter }: { onClose: () => void; onFilter: (id: number) => void }) {
  const { db } = useApp();
  const tags = useQuery((d) => extras.listTags(d, true));
  const active = useQuery((d) => extras.activeTag(d));
  const [name, setName] = useState('');
  return (
    <Sheet title="Etichette" onClose={onClose}>
      <div className="help-inline"><Help>Un'etichetta attraversa le categorie: &ldquo;Viaggio Sicilia&rdquo; raccoglie benzina, alberghi e ristoranti. Quella <b>attiva</b> va da sola su ogni movimento che aggiungi a mano, finché non la spegni.</Help></div>
      {!tags.length && <Empty>Nessuna etichetta. Creane una qui o dentro un movimento.</Empty>}
      <ul className="list">
        {tags.map((t) => (
          <li key={t.id} className="row tag-row">
            <div className="tx-main">
              <div className="row-title"><Ic i={Tag} /> {t.name}{t.archived ? <span className="muted"> (archiviata)</span> : null}</div>
              <div className="row-sub">{t.count} {t.count === 1 ? 'movimento' : 'movimenti'}{active === t.id ? ' · attiva' : ''}</div>
            </div>
            <span className="head-actions">
              {t.count > 0 && <button className="btn small" onClick={() => onFilter(t.id)}>Vedi</button>}
              {!t.archived && <button className="btn small" aria-pressed={active === t.id} onClick={() => extras.setActiveTag(db, active === t.id ? null : t.id)}>{active === t.id ? 'Spegni' : 'Attiva'}</button>}
              <button className="btn small" onClick={() => extras.archiveTag(db, t.id, !t.archived)}>{t.archived ? 'Riprendi' : 'Archivia'}</button>
              <button className="btn small danger" onClick={() => { if (window.confirm(`Eliminare "${t.name}"? I movimenti restano, perdono solo l’etichetta.`)) extras.deleteTag(db, t.id); }}>Elimina</button>
            </span>
          </li>
        ))}
      </ul>
      <div className="tag-new">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nuova etichetta" aria-label="Nuova etichetta" />
        <button className="btn small" disabled={!name.trim()} onClick={() => { extras.ensureTag(db, name); setName(''); }}>Aggiungi</button>
      </div>
    </Sheet>
  );
}

/** Acquisti ancora in garanzia, dal più vicino alla scadenza. */
export function WarrantiesSheet({ onClose, onOpen }: { onClose: () => void; onOpen: (txId: number) => void }) {
  const [expired, setExpired] = useState(false);
  const list = useQuery((d) => extras.listWarranties(d, undefined, expired), [expired]);
  return (
    <Sheet title="Garanzie" onClose={onClose}>
      <div className="help-inline"><Help>La garanzia legale è di 24 mesi dalla consegna (Codice del consumo, art. 133). Il difetto va segnalato al venditore entro 2 mesi da quando lo scopri. Tieni lo scontrino allegato al movimento.</Help></div>
      {!list.length && <Empty>Nessun acquisto in garanzia.</Empty>}
      <ul className="list">
        {list.map((w) => (
          <li key={w.tx_id}>
            <button className="row tx" onClick={() => onOpen(w.tx_id)}>
              <div className="tx-main">
                <div className="row-title">{w.has_photo ? <><Ic i={Paperclip} label="con foto" /> </> : ''}{w.description || '(senza descrizione)'}</div>
                <div className="row-sub">
                  Comprato il {formatDate(w.date)} · {w.days_left < 0 ? `scaduta il ${formatDate(w.until)}` : `fino al ${formatDate(w.until)}`}
                  {w.days_left >= 0 && w.days_left <= 30 ? <span className="chip todo">{w.days_left === 0 ? 'scade oggi' : `${w.days_left} giorni`}</span> : null}
                  {!w.has_photo ? <span className="chip todo">manca lo scontrino</span> : null}
                </div>
              </div>
              <Money cents={w.amount_cents} signed />
            </button>
          </li>
        ))}
      </ul>
      <label className="check">
        <input type="checkbox" checked={expired} onChange={(e) => setExpired(e.target.checked)} /> Mostra anche quelle scadute
      </label>
    </Sheet>
  );
}
