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

export function CategorySelect({ value, onChange, allowEmpty = true, kind }: { value: number | null; onChange: (id: number | null) => void; allowEmpty?: boolean; kind?: 'uscita' | 'entrata' }) {
  const opts = useQuery((db) => categoryOptions(listCategories(db)));
  const shown = kind ? opts.filter((o) => o.kind === kind || o.id === value) : opts;
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
      {allowEmpty && <option value="">— Da categorizzare —</option>}
      <optgroup label="Entrate">
        {shown.filter((o) => o.kind === 'entrata').map((o) => (
          <option key={o.id} value={o.id}>{o.label}</option>
        ))}
      </optgroup>
      <optgroup label="Uscite">
        {shown.filter((o) => o.kind === 'uscita').map((o) => (
          <option key={o.id} value={o.id}>{o.label}</option>
        ))}
      </optgroup>
    </select>
  );
}

export function AccountSelect({ value, onChange, allowAll, placeholder }: { value: number | null; onChange: (id: number | null) => void; allowAll?: boolean; placeholder?: string }) {
  const accounts = useQuery((db) => listAccounts(db));
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
      {(allowAll || placeholder) && <option value="">{placeholder ?? 'Tutti i conti'}</option>}
      {accounts.map((a) => (
        <option key={a.id} value={a.id}>{a.name}</option>
      ))}
    </select>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

/** Converte il testo digitato in un importo in centesimi (accetta "12,50" e "12.50"). */
export function inputToCents(s: string): number | null {
  const t = s.trim().replace(/\s/g, '');
  if (!/^-?\d+([.,]\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t.replace(',', '.')) * 100);
}

export function centsToInput(c: number): string {
  return (c / 100).toFixed(2).replace('.', ',');
}
