import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Db } from '../db/database';
import type { Session } from './session';
import { formatCents } from '../domain/money';
import { categoryOptions, listAccounts, listCategories } from '../domain/repo';

interface AppCtx {
  session: Session;
  db: Db;
  version: number;
  lock: () => void;
  toast: (msg: string) => void;
}

const Ctx = createContext<AppCtx | null>(null);

export function AppProvider({ session, lock, toast, children }: { session: Session; lock: () => void; toast: (m: string) => void; children: ReactNode }) {
  const [version, setVersion] = useState(0);
  useEffect(() => session.db.onChange(() => setVersion((v) => v + 1)), [session]);
  const value = useMemo(() => ({ session, db: session.db, version, lock, toast }), [session, version, lock, toast]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('AppProvider mancante');
  return c;
}

/** Esegue una query e la ricalcola quando i dati cambiano. */
export function useQuery<T>(fn: (db: Db) => T, deps: unknown[] = []): T {
  const { db, version } = useApp();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => fn(db), [db, version, ...deps]);
}

export function Money({ cents, currency, signed }: { cents: number; currency?: string; signed?: boolean }) {
  const cls = cents < 0 ? 'neg' : cents > 0 && signed ? 'pos' : '';
  return <span className={`money ${cls}`}>{signed && cents > 0 ? '+' : ''}{formatCents(cents, currency)}</span>;
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Chiudi">✕</button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

export function CategorySelect({ value, onChange, allowEmpty = true, kind, extra, label = 'Categoria' }: {
  value: number | null;
  onChange: (id: number | null) => void;
  allowEmpty?: boolean;
  kind?: 'uscita' | 'entrata';
  extra?: PickOption<number | null>[];
  label?: string;
}) {
  const opts = useQuery((db) => categoryOptions(listCategories(db)));
  const shown = kind ? opts.filter((o) => o.kind === kind || o.id === value) : opts;
  const options: PickOption<number | null>[] = [
    ...(extra ?? []),
    ...(allowEmpty ? [{ value: null, label: 'Da categorizzare', group: '' }] : []),
    ...shown.map((o) => {
      const [group, name] = o.label.split(' › ');
      return { value: o.id, label: o.label, short: name, group: `${o.kind === 'entrata' ? 'Entrate · ' : ''}${group}` };
    }),
  ];
  return <Picker value={value} options={options} onChange={onChange} title={label} placeholder="Scegli la categoria" searchable chips />;
}

export function AccountSelect({ value, onChange, allowAll, placeholder }: { value: number | null; onChange: (id: number | null) => void; allowAll?: boolean; placeholder?: string }) {
  const accounts = useQuery((db) => listAccounts(db));
  const options: PickOption<number | null>[] = [
    ...(allowAll || placeholder ? [{ value: null, label: placeholder ?? 'Tutti i conti' }] : []),
    ...accounts.map((a) => ({ value: a.id, label: a.name, sub: [a.institution, formatCents(a.balance_cents, a.currency)].filter(Boolean).join(' · ') })),
  ];
  return <Picker value={value} options={options} onChange={onChange} title="Conto" placeholder={placeholder ?? 'Scegli il conto'} />;
}

// ---------- Scelte con pulsanti (al posto delle tendine) ----------

export interface PickOption<T> {
  value: T;
  label: string; // nome completo (anche per l'accessibilità)
  short?: string; // testo breve sul pulsante, se diverso
  sub?: string;
  group?: string;
}

/** Pulsante che apre un pannello dal basso con le opzioni come pulsanti; con ricerca se le opzioni sono tante. */
export function Picker<T>({ value, options, onChange, title, placeholder = 'Scegli', searchable, chips, id }: {
  value: T;
  options: PickOption<T>[];
  onChange: (v: T) => void;
  title: string;
  placeholder?: string;
  searchable?: boolean;
  chips?: boolean;
  id?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const current = options.find((o) => o.value === value);
  const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const shown = q ? options.filter((o) => norm(`${o.group ?? ''} ${o.label} ${o.sub ?? ''}`).includes(norm(q))) : options;
  const groups: { name: string; items: PickOption<T>[] }[] = [];
  for (const o of shown) {
    const g = o.group ?? '';
    const last = groups.at(-1);
    if (last && last.name === g) last.items.push(o);
    else groups.push({ name: g, items: [o] });
  }
  return (
    <>
      <button type="button" id={id} className={`picker-btn ${current ? '' : 'empty'}`} onClick={() => { setQ(''); setOpen(true); }}>
        <span className="picker-value">{current ? current.label : placeholder}</span>
        <span className="picker-chev" aria-hidden="true">▾</span>
      </button>
      {open && (
        <Sheet title={title} onClose={() => setOpen(false)}>
          {searchable && options.length > 8 && (
            <input className="picker-search" type="search" placeholder="Cerca…" value={q} onChange={(e) => setQ(e.target.value)} />
          )}
          <div role="listbox" aria-label={title} className="picker-list">
            {groups.map((g, gi) => (
              <div key={gi} className="picker-group">
                {g.name && <div className="picker-group-name">{g.name}</div>}
                <div className={chips ? 'picker-chips' : 'picker-rows'}>
                  {g.items.map((o, i) => {
                    const on = o.value === value;
                    return (
                      <button
                        key={i}
                        type="button"
                        role="option"
                        aria-selected={on}
                        aria-label={o.label}
                        className={`pick-opt ${on ? 'on' : ''}`}
                        onClick={() => { onChange(o.value); setOpen(false); }}
                      >
                        <span className="pick-main">{o.short ?? o.label}</span>
                        {o.sub && <span className="pick-sub">{o.sub}</span>}
                        {on && <span className="pick-check" aria-hidden="true">✓</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            {!shown.length && <p className="muted">Nessun risultato.</p>}
          </div>
        </Sheet>
      )}
    </>
  );
}

/** Poche opzioni: pulsanti affiancati, una sola attiva. */
export function Segmented<T extends string | number>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.value)} type="button" role="radio" aria-checked={o.value === value} className={o.value === value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, hint, children, group }: { label: string; hint?: string; children: ReactNode; group?: boolean }) {
  // group: il contenuto ha più pulsanti, quindi non si usa <label> (attiverebbe il primo)
  const Tag = group ? 'div' : 'label';
  return (
    <Tag className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </Tag>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

/** Converte il testo digitato in un importo in centesimi (accetta "12,50" e "12.50"). */
export function inputToCents(s: string): number | null {
  let t = s.trim().replace(/[\s€]/g, '');
  // separatori delle migliaia all'italiana (11.250,00) o all'inglese (11,250.00)
  if (/^-?\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(t)) t = t.replace(/\./g, '');
  else if (/^-?\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(t)) t = t.replace(/,/g, '');
  if (!/^-?\d+([.,]\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t.replace(',', '.')) * 100);
}

export function centsToInput(c: number): string {
  return (c / 100).toFixed(2).replace('.', ',');
}

/** Pallino del colore del conto (niente se il conto non ha colore). */
export function AccountDot({ color }: { color?: string | null }) {
  if (!color) return null;
  return <span className="acc-dot" style={{ background: color }} aria-hidden="true" />;
}
