import { hapticSelect } from '../platform/haptics';
import { Inbox } from 'lucide-react';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Db } from '../db/database';
import type { Session } from './session';
import { formatCents } from './privacy';
import { categoryOptions, listAccounts, listCategories } from '../domain/repo';
import { AccountKindIcon, CatIcon } from './icons';
import type { LucideIcon } from 'lucide-react';
import { accountColor } from '../domain/overview';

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

/**
 * Numero grande che cambia (altro periodo, altri conti): scorre fino al nuovo valore in meno di mezzo secondo.
 * Alla prima comparsa resta fermo; con "riduci movimento" non si muove mai.
 */
function useCountUp(target: number, on: boolean): number {
  const [v, setV] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = from.current;
    from.current = target;
    const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!on || still || start === target || typeof requestAnimationFrame !== 'function') { setV(target); return; }
    const t0 = performance.now(), dur = 420;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      setV(Math.round(start + (target - start) * e));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, on]);
  return on ? v : target;
}

/** Importo a schermo. big: numero grande dei riquadri, con i centesimi più piccoli (5.176<small>,02 €</small>). */
/** calm: le uscite normali negli elenchi restano nel colore del testo; il rosso è per i problemi (saldo sotto zero, scadute, sforamenti). */
export function Money({ cents, currency, signed, big, calm }: { cents: number; currency?: string; signed?: boolean; big?: boolean; calm?: boolean }) {
  const cls = cents < 0 ? (calm ? '' : 'neg') : cents > 0 && signed ? 'pos' : '';
  const shownCents = useCountUp(cents, !!big);
  const text = `${signed && cents > 0 ? '+' : ''}${formatCents(shownCents, currency)}`;
  const cut = big ? text.lastIndexOf(',') : -1;
  if (cut < 0) return <span className={`money ${cls}`}>{text}</span>;
  const finalText = `${signed && cents > 0 ? '+' : ''}${formatCents(cents, currency)}`;
  return <span className={`money big ${cls}`} aria-label={finalText}><span aria-hidden="true">{text.slice(0, cut)}</span><span className="money-cents" aria-hidden="true">{text.slice(cut)}</span></span>;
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
      return { value: o.id, label: o.label, short: name, group: `${o.kind === 'entrata' ? 'Entrate · ' : ''}${group}`, icon: <CatIcon name={name ?? group} group={group} size={16} /> };
    }),
  ];
  return <Picker value={value} options={options} onChange={onChange} title={label} placeholder="Scegli la categoria" searchable chips />;
}

/** buttons: i conti sempre come pulsanti visibili, anche se sono tanti (scelta del conto nell'import). */
export function AccountSelect({ value, onChange, allowAll, placeholder, buttons, exclude, currency }: { value: number | null; onChange: (id: number | null) => void; allowAll?: boolean; placeholder?: string; buttons?: boolean; exclude?: number | null; currency?: string }) {
  const accounts = useQuery((db) => listAccounts(db)).filter((a) => a.id !== exclude && (!currency || a.currency === currency || a.id === value));
  const options: PickOption<number | null>[] = [
    ...(allowAll || placeholder ? [{ value: null, label: placeholder ?? 'Tutti i conti' }] : []),
    ...accounts.map((a) => ({ value: a.id, label: a.name, sub: [a.institution, formatCents(a.balance_cents, a.currency)].filter(Boolean).join(' · ') })),
  ];
  if (buttons) return <AccountButtons accounts={accounts} value={value} onChange={onChange} />;
  return <Picker value={value} options={options} onChange={onChange} title="Conto" placeholder={placeholder ?? 'Scegli il conto'} />;
}

/** Conti come bottoni in una striscia che scorre di lato (come quella del cruscotto), uno solo acceso. */
function AccountButtons({ accounts, value, onChange }: { accounts: ReturnType<typeof listAccounts>; value: number | null; onChange: (id: number | null) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // il conto acceso resta visibile anche se è in fondo alla striscia
  useEffect(() => {
    const on = ref.current?.querySelector<HTMLElement>('.acc-chip.on');
    const strip = ref.current;
    if (on && strip) strip.scrollLeft = Math.max(0, on.offsetLeft - strip.offsetLeft - 16);
  }, [value]);
  return (
    <div className="acc-strip-wrap acc-pick-wrap">
      <div className="acc-strip" role="radiogroup" aria-label="Conto" ref={ref}>
        {accounts.map((a) => {
          const on = a.id === value;
          return (
            <button key={a.id} type="button" role="radio" aria-checked={on} aria-label={a.name} className={`acc-chip acc-pick ${on ? 'on' : ''}`} onClick={() => { if (!on) hapticSelect(); onChange(a.id); }} style={{ ['--acc' as string]: accountColor(a) }}>
              <span className="acc-chip-name"><span className="chip-tile"><AccountKindIcon kind={a.kind} size={13} /></span>{a.name}</span>
              <span className="acc-chip-val">{formatCents(a.balance_cents, a.currency)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ---------- Scelte con pulsanti (al posto delle tendine) ----------

export interface PickOption<T> {
  value: T;
  label: string; // nome completo (anche per l'accessibilità)
  short?: string; // testo breve sul pulsante, se diverso
  sub?: string;
  group?: string;
  /** icona minimal davanti al nome (es. categoria) */
  icon?: ReactNode;
}

/** Pulsante che apre un pannello dal basso con le opzioni come pulsanti; con ricerca se le opzioni sono tante. */
export function Picker<T>({ value, options, onChange, title, placeholder = 'Scegli', searchable, chips, id, inline }: {
  value: T;
  options: PickOption<T>[];
  onChange: (v: T) => void;
  title: string;
  placeholder?: string;
  searchable?: boolean;
  chips?: boolean;
  id?: string;
  /** sempre pulsanti visibili, senza pannello */
  inline?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const current = options.find((o) => o.value === value);
  // poche scelte senza gruppi: bottoni subito visibili, niente pannello da aprire
  if (inline || options.length <= 5 && !options.some((o) => o.group) && options.every((o) => (o.short ?? o.label).length <= 28)) {
    return (
      <div className="chip-row" role="radiogroup" aria-label={title} id={id}>
        {options.map((o, i) => (
          <button key={i} type="button" role="radio" aria-checked={o.value === value} aria-label={o.label} className={`chip-opt ${o.value === value ? 'on' : ''}`} onClick={() => onChange(o.value)}>
            {o.icon}{o.short ?? o.label}
          </button>
        ))}
      </div>
    );
  }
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
                        <span className="pick-main">{o.icon}{o.short ?? o.label}</span>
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
export function Segmented<T extends string | number>({ value, options, onChange, label }: { value: T; options: { value: T; label: string; icon?: LucideIcon; title?: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.value)} type="button" role="radio" aria-checked={o.value === value} className={o.value === value ? 'on' : ''} onClick={() => { if (o.value !== value) hapticSelect(); onChange(o.value); }} title={o.title}>
          {o.icon && <o.icon size={18} strokeWidth={1.7} aria-hidden="true" />}
          {o.icon ? <span className="seg-label">{o.label}</span> : o.label}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, hint, children, group }: { label: string; hint?: string; children: ReactNode; group?: boolean }) {
  // group: il contenuto ha più pulsanti, quindi non si usa <label> (attiverebbe il primo)
  const Tag = group || hint ? 'div' : 'label';
  return (
    <Tag className="field">
      <span className="field-label">{label}{hint && <Help text={hint} />}</span>
      {children}
    </Tag>
  );
}

/**
 * Spiegazione nascosta: un piccolo "?" in un cerchio accanto al titolo. Chi vuole lo tocca e la legge;
 * gli altri vedono solo i comandi. Tutte le spiegazioni dell'app passano da qui.
 */
export function Help({ text, children }: { text?: string; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="help-dot" aria-label="Spiegazione" aria-expanded={open} onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(true); }}>?</button>
      {open && (
        <span className="help-pop" role="dialog" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(false); }}>
          <span className="help-card" onClick={(e) => e.stopPropagation()}>
            <span className="help-text">{text}{children}</span>
            <button type="button" className="btn small" onClick={() => setOpen(false)}>Ho capito</button>
          </span>
        </span>
      )}
    </>
  );
}

/** Interruttore on/off (al posto di Sì/No e delle caselle). */
export function Toggle({ label, checked, onChange, sub }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; sub?: ReactNode }) {
  return (
    <button type="button" role="switch" aria-checked={checked} className={`toggle-row ${checked ? 'on' : ''}`} onClick={() => onChange(!checked)}>
      <span className="toggle-text"><span>{label}</span>{sub && <span className="toggle-sub">{sub}</span>}</span>
      <span className="switch" aria-hidden="true"><i /></span>
    </button>
  );
}

/** Stato vuoto: un'icona tenue in un cerchio e una frase che dice cosa fare. */
export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-ico" aria-hidden="true"><Inbox size={22} strokeWidth={1.6} /></span>
      <div>{children}</div>
    </div>
  );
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

/**
 * Pulsante "aggiungi" compatto: un + tondo accanto al titolo della sezione, con la parola sotto
 * (come Seleziona in Movimenti). Al posto dei vecchi pulsanti "+ Aggiungi" larghi.
 */
export function AddButton({ label, onClick, text }: { label: string; onClick: () => void; text?: string }) {
  return (
    <button type="button" className="icon-btn labeled add-btn" onClick={onClick} aria-label={label} title={label}>
      <span className="add-plus" aria-hidden="true">+</span>
      {text && <span className="icon-label">{text}</span>}
    </button>
  );
}

const REC_SHORT: Record<string, string> = { mensile: '1M', bimestrale: '2M', trimestrale: '3M', semestrale: '6M', annuale: '1A' };

/** "Ogni quanto", con la stessa barra dei periodi usata nel resto dell'app (1M, 2M, 3M, 6M, 1A). */
export function RecurrenceBar<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <div className="period-bar" role="radiogroup" aria-label="Ogni quanto">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} aria-label={o.label} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {REC_SHORT[o.value] ?? o.label}
        </button>
      ))}
    </div>
  );
}
