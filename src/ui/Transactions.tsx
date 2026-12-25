import { MergeDoubts } from './MergedDuplicates';
import { Ic } from './icons';
import { Handshake, Link2, Paperclip, Scissors, Search, ShieldCheck, Tag, Ticket } from 'lucide-react';
import { CircleHelp, Upload } from 'lucide-react';
import { hapticSelect, hapticSuccess, hapticTap, hapticWarning } from '../platform/haptics';
import { useDeferredValue, useEffect, useRef, useState } from 'react';
import { VoucherMoveForm, voucherSummary } from './Vouchers';
import { voucherStock } from '../domain/vouchers';
import { ArrowLeftRight, CalendarDays, ChevronDown, List, Table2, X } from 'lucide-react';
import { PERIODS, PERIOD_LABEL, isPeriod, periodFrom, type Period } from '../domain/periods';
import { CatIcon, CatTile } from './icons';
import { accountColor } from '../domain/overview';
import { AccountSelect, CategorySelect, Empty, Field, Money, Segmented, Sheet, centsToInput, inputToCents, useApp, useQuery, Help } from './common';
import * as repo from '../domain/repo';
import * as people from '../domain/peopleRepo';
import { LinkRepayment, PersonEditor } from './People';
import { merchantKey } from '../domain/rules';
import { formatDate, isIsoDate, todayIso } from '../domain/dates';
import { CalendarView, calendarDay } from './Calendar';
import { AccountStrip, useSelectedAccounts, useSetSelectedAccounts } from './Selection';
import { Receipts, PendingReceipts, saveReceipt } from './Receipts';
import * as extras from '../domain/extras';
import * as splits from '../domain/splits';
import { formatCents } from './privacy';
import { TagPicker, WarrantyField, BulkBar } from './TxExtras';
import { SettleSheet, ShareDoneSheet, ShareFields, SharedCredits, emptyShare, parseShares, shareProblem, type ShareRow } from './Shared';

const VKEY = 'quadra-tx-view';
const PKEY = 'quadra-tx-period';

/**
 * Pressione lunga (mezzo secondo) su un elemento: chiama onLong e fa ignorare il clic che segue.
 * Si annulla se il dito si sposta (sta scorrendo la lista) o si alza prima.
 */
export function useLongPress(onLong: (id: number) => void, ms = 500) {
  const timer = useRef<number | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const firedRef = useRef(false);
  const cancel = () => {
    if (timer.current != null) window.clearTimeout(timer.current);
    timer.current = null;
    start.current = null;
  };
  useEffect(() => cancel, []);
  return {
    bind: (id: number) => ({
      onPointerDown: (e: React.PointerEvent) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        firedRef.current = false;
        start.current = { x: e.clientX, y: e.clientY };
        if (timer.current != null) window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => {
          timer.current = null;
          firedRef.current = true;
          hapticTap();
          onLong(id);
        }, ms);
      },
      onPointerMove: (e: React.PointerEvent) => {
        const s0 = start.current;
        if (s0 && Math.hypot(e.clientX - s0.x, e.clientY - s0.y) > 10) cancel();
      },
      onPointerUp: () => { if (timer.current != null) cancel(); },
      onPointerCancel: cancel,
      onPointerLeave: () => { if (timer.current != null) cancel(); },
      // il menu del browser (copia, condividi) non deve aprirsi sopra la selezione
      onContextMenu: (e: React.MouseEvent) => { if (firedRef.current || timer.current != null) e.preventDefault(); },
    }),
    /** true una sola volta, subito dopo una pressione lunga: il clic va ignorato */
    fired: () => {
      const f = firedRef.current;
      firedRef.current = false;
      return f;
    },
  };
}
type TxView = 'lista' | 'tabella' | 'calendario';

export function Transactions({ initialUncategorized, onImport }: { initialUncategorized?: boolean; onImport?: () => void }) {
  const accountIds = useSelectedAccounts();
  const accountId = accountIds?.length === 1 ? accountIds[0] : null;
  // periodo come nelle altre schermate: Tutto, 1M, 2M, 3M, 5M, 1A
  const [period, setPeriod] = useState<Period | ''>(() => {
    try { const v = localStorage.getItem(PKEY); return isPeriod(v) ? v : ''; } catch { return ''; }
  });
  const choosePeriod = (v: Period | '') => {
    setPeriod(v);
    try { if (v) localStorage.setItem(PKEY, v); else localStorage.removeItem(PKEY); } catch { /* comodità */ }
  };
  const [cat, setCat] = useState<number | 'nessuna' | null>(initialUncategorized ? 'nessuna' : null);
  const [selected, setSelected] = useState<Set<number> | null>(null);
  const [limit, setLimit] = useState(100);
  // null = campo chiuso; mentre si scrive l'elenco segue senza rallentare la tastiera
  const [search, setSearchText] = useState<string | null>(null);
  const setSearch = (v: string | null) => { setSearchText(v); setLimit(100); };
  const searched = useDeferredValue(search ?? '').trim();
  const [review, setReview] = useState(false);
  const { db } = useApp();
  const toReview = useQuery((d) => repo.reviewCount(d));
  const [editing, setEditing] = useState<repo.TxRow | 'new' | null>(null);
  const [view, setViewState] = useState<TxView>(() => {
    // sui computer la tabella è la vista di partenza (come nel gestionale desktop)
    const wide = typeof window !== 'undefined' && window.matchMedia?.('(min-width: 1024px)').matches;
    try {
      const v = localStorage.getItem(VKEY);
      if (v === 'calendario' && !initialUncategorized) return 'calendario';
      if (v === 'tabella' || v === 'lista') return v;
    } catch { /* comodità */ }
    return wide ? 'tabella' : 'lista';
  });
  const setView = (v: TxView) => {
    setViewState(v);
    try { localStorage.setItem(VKEY, v); } catch { /* comodità */ }
  };
  const rows = useQuery(
    (db) => repo.listTransactions(db, { accountIds: accountIds ?? undefined, from: period ? periodFrom(period) : undefined, categoryId: cat ?? undefined, search: searched, limit, review: review && toReview > 0 }),
    [accountIds?.join(), period, cat, searched, limit, review, toReview],
  );
  const active = useQuery((d) => { const id = extras.activeTag(d); return id ? extras.listTags(d).find((t) => t.id === id) ?? null : null; });
  const toggle = (id: number) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  // tenere premuto un movimento lo seleziona e apre la selezione multipla, come nelle altre app
  const press = useLongPress((id) => setSelected((s) => { const n = new Set(s); n.add(id); return n; }));
  // durante la selezione il + in basso si nasconde, per non coprire la barra delle azioni
  useEffect(() => {
    document.documentElement.classList.toggle('selecting', !!selected);
    return () => document.documentElement.classList.remove('selecting');
  }, [!!selected]);
  const hasAccounts = useQuery((db) => repo.listAccounts(db).length > 0);

  const groups: { date: string; items: repo.TxRow[] }[] = [];
  for (const r of rows) {
    const g = groups.at(-1);
    if (g && g.date === r.date) g.items.push(r);
    else groups.push({ date: r.date, items: [r] });
  }

  return (
    <section className="page">
      <div className="page-head">
        <h1>Movimenti</h1>
        {onImport && (
          <button className="icon-btn labeled import-btn" data-tour="importa" onClick={onImport} aria-label="Importa l’estratto conto" title="Importa l’estratto conto">
            <Upload size={20} strokeWidth={1.7} aria-hidden="true" />
            <span className="icon-label">Importa</span>
          </button>
        )}
        {!selected && (
          <div className="view-switch">
            <Segmented<TxView> label="Vista" value={view} onChange={setView} options={[{ value: 'lista', label: 'Lista', icon: List, title: 'Lista' }, { value: 'tabella', label: 'Tabella', icon: Table2, title: 'Tabella' }, { value: 'calendario', label: 'Calendario', icon: CalendarDays, title: 'Calendario' }]} />
          </div>
        )}
        {selected && (
          <button
            className="icon-btn labeled select-btn on"
            onClick={() => setSelected(null)}
            aria-label="Esci dalla selezione"
            title="Esci dalla selezione"
          >
            <X size={20} strokeWidth={1.8} aria-hidden="true" />
            <span className="icon-label">Fine</span>
          </button>
        )}
      </div>
      {view === 'calendario' ? (
        <>
          <AccountStrip />
          <CalendarView accountId={accountIds} onOpen={setEditing} onNew={() => setEditing('new')} />
        </>
      ) : (<>
      <AccountStrip />
      {search != null && <SearchField value={search} onChange={setSearch} onClose={() => setSearch(null)} />}
      <CategoryChips value={cat} onChange={setCat} period={period} onPeriod={choosePeriod} onSearch={search == null ? () => setSearch('') : undefined} />
      {active && (
        <div className="notice small review-bar">
          <span><Ic i={Tag} /> Etichetta attiva: <b>{active.name}</b>. Va da sola sui movimenti che aggiungi a mano.</span>
          <button className="btn small" onClick={() => extras.setActiveTag(db, null)}>Spegni</button>
        </div>
      )}

      <MergeDoubts />

      {toReview > 0 && (
        review ? (
          <div className="notice small review-bar">
            <span>🔎 <b>{toReview}</b> da rivedere: tocca per correggere, ✓ se va bene.</span>
            <span className="head-actions">
              <SafeDuplicatesButton small />
              <button className="btn small" onClick={() => repo.confirmReview(db, rows.filter((r) => r.review === 'proposta').map((r) => r.id))}>✓ Conferma i proposti</button>
              <button className="btn small" onClick={() => setReview(false)}>Chiudi</button>
            </span>
          </div>
        ) : (
          <button className="banner soft" onClick={() => setReview(true)}><Ic i={Search} /> {toReview} movimenti importati da rivedere →</button>
        )
      )}
      {cat === 'nessuna' && <GroupCategorizer accountId={accountId} />}

      {!rows.length && <Empty>{searched ? `Nessun movimento trovato per «${searched}»${period || cat != null || accountIds?.length ? ' con i filtri accesi (conto, periodo o categoria)' : ''}.` : hasAccounts ? 'Nessun movimento con questi filtri.' : 'Aggiungi un conto e importa i movimenti.'}</Empty>}

      {view === 'tabella' && rows.length > 0 && <TxTable rows={rows} onOpen={setEditing} />}

      {view === 'lista' && groups.map((g) => (
        <div key={g.date} className="day">
          <div className="day-head"><span>{formatDate(g.date)}</span>{g === groups[0] && !selected && <button type="button" className="sel-link" onClick={() => setSelected(new Set())} aria-label="Seleziona più movimenti" title="Oppure tieni premuto un movimento">Seleziona</button>}</div>
          <ul className="list">
            {g.items.map((t) => (
              <li key={t.id} className={[t.review ? 'review-row' : '', selected?.has(t.id) ? 'picked' : ''].join(' ').trim() || undefined}>
                <button className="row tx" {...press.bind(t.id)} onClick={() => { if (press.fired()) return; if (selected) toggle(t.id); else setEditing(t); }} aria-pressed={selected ? selected.has(t.id) : undefined}>
                  {selected && <span className={`tick ${selected.has(t.id) ? 'on' : ''}`} aria-hidden="true">{selected.has(t.id) ? '✓' : ''}</span>}
                  <TxIcon t={t} />
                  <div className="tx-main">
                    <div className="row-title">{t.att_count ? <><Ic i={Paperclip} label="con scontrino" /> </> : null}{t.description || '(senza descrizione)'}</div>
                    <div className="row-sub">
                      {t.is_transfer && t.plan_ref?.startsWith('p:') ? (
                        <span>{t.split_of != null ? t.notes || 'quota condivisa' : t.amount_cents < 0 ? 'prestito o credito' : 'restituzione'}</span>
                      ) : t.is_transfer ? (
                        <span>Giroconto{t.peer_account_name ? (t.amount_cents < 0 ? ` → ${t.peer_account_name}` : ` ← ${t.peer_account_name}`) : ''}</span>
                      ) : t.category_label ? (
                        <span className={t.category_source === 'storico' || t.category_source === 'dizionario' ? 'guess' : undefined} title={t.category_source === 'storico' ? 'Proposta da movimenti simili' : t.category_source === 'dizionario' ? 'Proposta automatica: tocca per confermare' : undefined}>
                          {t.category_label.split(' › ').pop()}
                        </span>
                      ) : null}
                      {t.is_transfer || t.category_label ? null : <span className="chip todo">Da categorizzare</span>}
                      <span className="tx-accname"> · {t.account_name}</span>
                    </div>
                    {(t.review || t.vouchers || t.tag_names || (t.warranty_until && t.warranty_until >= todayIso()) || t.shared_count || t.split_of != null || t.split_count) ? (
                      <div className="tx-meta">
                        {t.review ? <span className="chip todo">{repo.REVIEW_LABEL[t.review as repo.ReviewReason]}</span> : null}
                        {t.vouchers ? <span title="Movimento a buoni"><Ic i={Ticket} /> {voucherSummary(t.vouchers)}</span> : null}
                        {t.tag_names ? t.tag_names.split(', ').map((n) => <span key={n} className="tag"><Ic i={Tag} /> {n}</span>) : null}
                        {t.warranty_until && t.warranty_until >= todayIso() ? <span title={`In garanzia fino al ${formatDate(t.warranty_until)}`}><Ic i={ShieldCheck} /> garanzia</span> : null}
                        {t.shared_count ? <span className="shared" title="Spesa condivisa"><Ic i={Handshake} /> condivisa con {t.shared_count}</span> : null}
                        {t.split_of != null ? (t.plan_ref ? null : <span title="Parte di uno scontrino diviso"><Ic i={Scissors} /> parte</span>) : t.split_count ? <span title="Scontrino diviso su più categorie"><Ic i={Scissors} /> diviso in {t.split_count + 1}</span> : null}
                      </div>
                    ) : null}
                  </div>
                  <Money cents={t.amount_cents} signed calm />
                </button>
                {t.review === 'doppione' && !selected ? (
                  <DuplicateActions id={t.id} />
                ) : t.review && !selected ? (
                  <span className="review-actions">
                    <button className="btn small" onClick={() => repo.confirmReview(db, [t.id])} aria-label="Va bene">✓</button>
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {rows.length === limit && (
        <button className="btn wide" onClick={() => setLimit(limit + 200)}>Mostra altri</button>
      )}
      </>)}
      {selected && <BulkBar ids={[...selected]} allIds={rows.map((r) => r.id)} onSelect={(ids) => setSelected(new Set(ids))} onDone={() => setSelected(null)} />}
      {editing && <TxEditor tx={editing === 'new' ? null : editing} defaultAccount={accountId} defaultDate={editing === 'new' && view === 'calendario' ? calendarDay() : null} onClose={() => setEditing(null)} />}
    </section>
  );
}

/**
 * "Unisci tutti i doppioni sicuri": quelli con un solo gemello possibile, senza dubbi (vedi repo.safeDuplicates).
 * Quelli dubbi restano in «Da rivedere», da guardare uno per uno.
 */
export function SafeDuplicatesButton({ batchId, small }: { batchId?: number; small?: boolean }) {
  const { db, toast } = useApp();
  const n = useQuery((d) => repo.safeDuplicates(d, batchId).length, [batchId]);
  const all = useQuery((d) => d.get<{ n: number }>(`SELECT COUNT(*) AS n FROM transactions WHERE review = 'doppione'${batchId != null ? ' AND import_batch_id = ?' : ''}`, batchId != null ? [batchId] : [])?.n ?? 0, [batchId]);
  if (!n) return null;
  const merge = () => {
    try {
      const done = repo.mergeSafeDuplicates(db, batchId);
      const left = all - done;
      toast(`${done === 1 ? 'Unito 1 doppione' : `Uniti ${done} doppioni`}.${left > 0 ? ` ${left} da guardare uno per uno.` : ''}`);
    } catch (e) {
      toast(`Non è andata: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  return (
    <button className={`btn ${small ? 'small' : 'primary'}`} onClick={merge}>
      <Ic i={Link2} /> Unisci {n === all ? (n === 1 ? 'il doppione sicuro' : `tutti i ${n} doppioni`) : `${n} doppioni sicuri`}
    </button>
  );
}

/** Possibile doppione: mostra con quale movimento coincide e permette di unirli (o dire che sono diversi). */
function DuplicateActions({ id }: { id: number }) {
  const { db, toast } = useApp();
  const other = useQuery((d) => repo.duplicateMatch(d, id), [id]);
  return (
    <span className="review-actions dup">
      {other ? (
        <span className="small muted dup-of">
          Sembra lo stesso di &laquo;{other.description || 'senza descrizione'}&raquo; del {formatDate(other.date)}{other.manual ? ', scritto a mano' : ''}
        </span>
      ) : null}
      {other ? (
        <button className="btn small primary" onClick={() => { repo.mergeDuplicate(db, id, other.id); toast(other.manual ? 'Uniti: resta il tuo movimento, con la data della banca.' : 'Uniti: tolto il doppione.'); }}>Unisci</button>
      ) : (
        <button className="btn small danger" onClick={() => repo.deleteDuplicate(db, id)} aria-label="Elimina il doppione">Elimina</button>
      )}
      <button className="btn small" onClick={() => repo.confirmReview(db, [id])}>Sono diversi</button>
    </span>
  );
}

const capital = (t: string) => t[0].toUpperCase() + t.slice(1);

/** Campo di ricerca dei movimenti: si apre dalla lente, la ✕ (o Esc) lo chiude e toglie la ricerca. */
function SearchField({ value, onChange, onClose }: { value: string; onChange: (v: string) => void; onClose: () => void }) {
  return (
    <div className="tx-search" role="search">
      <Search size={18} aria-hidden="true" />
      <input
        type="text"
        inputMode="search"
        enterKeyHint="search"
        autoComplete="off"
        autoFocus
        aria-label="Cerca nei movimenti"
        placeholder="Nome, nota, categoria o importo"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose();
          if (e.key === 'Enter') e.currentTarget.blur(); // chiude la tastiera e lascia vedere i risultati
        }}
      />
      <button type="button" className="icon-btn" onClick={onClose} aria-label="Chiudi la ricerca"><X size={18} aria-hidden="true" /></button>
    </div>
  );
}

/**
 * Bollini delle categorie principali dell'app (non le etichette scritte a mano): uno solo acceso,
 * in una riga che scorre di lato, dopo il periodo. "Da categorizzare" compare solo se ce ne sono.
 */
function CategoryChips({ value, onChange, period, onPeriod, onSearch }: { value: number | 'nessuna' | null; onChange: (v: number | 'nessuna' | null) => void; period: Period | ''; onPeriod: (p: Period | '') => void; onSearch?: () => void }) {
  const [choosing, setChoosing] = useState(false);
  const periods: { value: Period | ''; label: string }[] = [{ value: '', label: 'Tutto' }, ...PERIODS.map((p) => ({ value: p.value, label: capital(PERIOD_LABEL[p.value]) }))];
  const cats = useQuery((db) => repo.listCategories(db).filter((c) => c.parent_id == null));
  const todo = useQuery((db) => db.get<{ n: number }>('SELECT COUNT(*) AS n FROM transactions WHERE category_id IS NULL AND is_transfer = 0')?.n ?? 0);
  const all = useQuery((db) => repo.listCategories(db));
  // una sottocategoria scelta altrove (es. dal cruscotto) accende il suo gruppo
  const onId = typeof value === 'number' ? all.find((c) => c.id === value)?.parent_id ?? value : value;
  const opts: { value: number | 'nessuna' | null; label: string }[] = [
    { value: null, label: 'Tutte' },
    ...(todo > 0 || value === 'nessuna' ? [{ value: 'nessuna' as const, label: `Da categorizzare (${todo})` }] : []),
    ...cats.map((c) => ({ value: c.id as number | 'nessuna' | null, label: c.name })),
  ];
  return (
    <div className="cat-strip">
      {onSearch && (
        <button type="button" className="chip-opt search-chip" onClick={onSearch} aria-label="Cerca nei movimenti" title="Cerca"><Search size={17} aria-hidden="true" /></button>
      )}
      <button type="button" className={`chip-opt period-chip ${period ? 'set' : ''}`} aria-haspopup="dialog" onClick={() => setChoosing(true)}>
        {period ? capital(PERIOD_LABEL[period]) : 'Periodo: tutto'}<ChevronDown size={14} aria-hidden="true" />
      </button>
      {choosing && (
        <Sheet title="Periodo" onClose={() => setChoosing(false)}>
          <div className="picker-rows" role="radiogroup" aria-label="Periodo">
            {periods.map((p) => (
              <button key={p.value} type="button" role="radio" aria-checked={p.value === period} className={`pick-opt ${p.value === period ? 'on' : ''}`} onClick={() => { hapticSelect(); onPeriod(p.value); setChoosing(false); }}>{p.label}{p.value === period && <span className="pick-check" aria-hidden="true">✓</span>}</button>
            ))}
          </div>
        </Sheet>
      )}
      <div className="cat-chips" role="radiogroup" aria-label="Categoria">
      {opts.map((o) => {
        const on = o.value === onId;
        return (
          <button key={String(o.value)} type="button" role="radio" aria-checked={on} className={`chip-opt ${on ? 'on' : ''}`} onClick={() => onChange(on && o.value != null ? null : o.value)}>
            {typeof o.value === 'number' && <CatIcon name={o.label} size={14} />}{o.label}
          </button>
        );
      })}
      </div>
    </div>
  );
}

export function TxEditor({ tx, defaultAccount, defaultDate, onClose }: { tx: repo.TxRow | null; defaultAccount: number | null; defaultDate?: string | null; onClose: () => void }) {
  const { db, toast } = useApp();
  // conto proposto: quello scelto in alto (un solo bottone acceso), altrimenti si sceglie (o l'unico conto che c'è)
  const chosen = useSelectedAccounts();
  const setChosen = useSetSelectedAccounts();
  const single = chosen?.length === 1 ? chosen[0] : null;
  const onlyAccount = useQuery((d) => { const a = repo.listAccounts(d); return a.length === 1 ? a[0].id : null; });
  const [accountId, setAccountId] = useState<number | null>(tx?.account_id ?? defaultAccount ?? single ?? onlyAccount);
  const [date, setDate] = useState(tx?.date ?? defaultDate ?? todayIso());
  const [amount, setAmount] = useState(tx ? centsToInput(Math.abs(tx.amount_cents)) : '');
  const [isExpense, setIsExpense] = useState(tx ? tx.amount_cents < 0 : true);
  const [description, setDescription] = useState(tx?.description ?? '');
  const [category, setCategory] = useState<number | null>(tx?.category_id ?? null);
  const [notes, setNotes] = useState(tx?.notes ?? '');
  const [makeRule, setMakeRule] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [personSheet, setPersonSheet] = useState<'nuovo' | 'restituzione' | null>(null);
  const [pending, setPending] = useState<Uint8Array[]>([]);
  const [splitting, setSplitting] = useState<number | null>(null);
  const parts = useQuery((d) => (tx ? splits.splitParts(d, tx.id) : []), [tx?.id]);
  // spesa condivisa: le quote degli altri sono parti con plan_ref "p:…:o" (vedi peopleRepo)
  const isSharedPart = tx?.split_of != null && !!tx.plan_ref?.startsWith('p:');
  const isPart = tx?.split_of != null && !isSharedPart;
  const sharedOf = isSharedPart ? tx!.split_of! : tx?.id ?? null;
  const sharedCount = useQuery((d) => (sharedOf ? people.sharedCredits(d, sharedOf).length : 0), [sharedOf]);
  const [sharing, setSharing] = useState(false);
  const [shareRows, setShareRows] = useState<ShareRow[]>([emptyShare()]);
  const [settling, setSettling] = useState<number | null>(null);
  const [shareDone, setShareDone] = useState<number[] | null>(null);
  const [tagIds, setTagIds] = useState<number[]>(() => (tx ? extras.tagIdsOf(db, tx.id) : (() => { const a = extras.activeTag(db); return a ? [a] : []; })()));
  const [warranty, setWarranty] = useState<string | null>(tx?.warranty_until ?? null);
  const link = useQuery((d) => (tx ? people.loanOfTransaction(d, d.get<{ plan_ref: string | null }>('SELECT plan_ref FROM transactions WHERE id = ?', [tx.id])?.plan_ref) : null), [tx?.id]);

  // giroconto: il conto dell'altra metà non si offre; spostamento solo tra conti della stessa valuta
  const peerAccount = useQuery((d) => (tx?.transfer_peer_id ? d.get<{ a: number }>('SELECT account_id AS a FROM transactions WHERE id = ?', [tx.transfer_peer_id])?.a ?? null : null), [tx?.transfer_peer_id]);
  const txCurrency = useQuery((d) => (tx ? repo.getAccount(d, tx.account_id)?.currency : undefined), [tx?.account_id]);
  // conto a buoni: il nuovo movimento si scrive in buoni (pasto) o a voucher (welfare)
  const voucherMode = useQuery((d) => (accountId ? voucherStock(d, accountId)?.mode ?? null : null), [accountId]);
  const vSummary = tx ? voucherSummary(tx.vouchers) : null;
  const moveHint = isPart || isSharedPart || parts.length > 0
    ? 'Si sposta tutto lo scontrino, con le sue parti e le quote.'
    : 'Salva per spostarlo: il saldo dei due conti si aggiorna.';

  function save() {
    let cents = inputToCents(amount.replace(/^-/, ''));
    if (cents == null || cents === 0) return setError('Importo non valido (es. 12,50).');
    if (!accountId) return setError('Scegli su che conto: tocca uno dei conti.');
    if (vSummary && tx && accountId !== tx.account_id) return setError('Un movimento a buoni non si sposta: eliminalo e rifallo sull’altro conto.');
    cents = isExpense ? -Math.abs(cents) : Math.abs(cents);
    let shares: people.ShareInput[] = [];
    if (sharing && isExpense) {
      const parsed = parseShares(shareRows);
      if (typeof parsed === 'string') return setError(parsed);
      const problem = shareProblem(Math.abs(cents), parsed, !!tx && (parts.length > 0 || sharedCount > 0));
      if (problem) return setError(problem);
      shares = parsed;
    }
    if (!isIsoDate(date)) return setError('Scegli la data del movimento.');
    // tutto insieme: se una parte non va (spostamento, quote) non resta salvato niente, e un secondo
    // tocco su Salva non crea un doppione
    let movedTo: string | null = null;
    let loanIds: number[] = [];
    const notes2: string[] = [];
    try {
      db.transaction(() => {
        // conto sbagliato: si sposta il movimento (con le sue parti) prima di salvare il resto
        if (tx && accountId !== tx.account_id) {
          const r = repo.moveTransaction(db, tx.id, accountId);
          const name = repo.getAccount(db, accountId)?.name ?? 'l’altro conto';
          if (r.moved) movedTo = r.history ? `Spostato su ${name}. È più vecchio del saldo fissato: resta nello storico e quel saldo non cambia.` : `Spostato su ${name}: saldi dei due conti aggiornati.`;
        }
        const newId = tx
          ? (repo.updateTransaction(db, tx.id, { date, amount_cents: cents, description, category_id: category, notes }), tx.id)
          : repo.addTransaction(db, { account_id: accountId, date, amount_cents: cents, description, category_id: category, notes });
        for (const b of pending) saveReceipt(db, newId, b);
        if (tx || tagIds.length) extras.setTxTags(db, newId, tagIds);
        // giroconto: le etichette valgono per tutte e due le metà
        if (tx?.transfer_peer_id) extras.setTxTags(db, tx.transfer_peer_id, tagIds);
        // metà di giroconto scritta a mano: se l'altra metà c'è già, si collegano
        if (!tx?.transfer_peer_id) repo.pairLooseTransfers(db, [newId]);
        if (warranty !== (tx?.warranty_until ?? null)) extras.setWarranty(db, newId, isExpense ? warranty : null);
        const similar = category && !makeRule ? repo.applyToSimilar(db, newId) : 0;
        if (similar) notes2.push(`Stessa categoria proposta per altri ${similar} movimenti simili.`);
        if (makeRule && category) {
          const pattern = merchantKey(description);
          if (pattern) {
            const rid = repo.createRule(db, { match_type: 'contiene', pattern, category_id: category, direction: isExpense ? 'uscite' : 'entrate' });
            const n = repo.applyRuleToExisting(db, rid);
            notes2.push(`Regola creata per "${pattern}". ${n ? `Applicata a ${n} movimenti già presenti.` : ''}`);
          }
        }
        if (shares.length) loanIds = people.shareExpense(db, newId, shares, description);
        return newId;
      });
    } catch (e) {
      return setError(e instanceof Error ? e.message : String(e));
    }
    hapticSuccess();
    for (const m of notes2) toast(m);
    // nuovo movimento su un altro conto rispetto a quello acceso in alto: si accende quello scelto
    if (!tx && single != null && accountId !== single) {
      setChosen([accountId]);
      toast(`Movimento su ${repo.listAccounts(db).find((a) => a.id === accountId)?.name ?? 'un altro conto'}: ora guardi quel conto.`);
    }
    if (movedTo) toast(movedTo);
    if (loanIds.length) return setShareDone(loanIds);
    onClose();
  }

  function remove() {
    if (!tx) return;
    hapticWarning();
    if (!window.confirm('Eliminare questo movimento?')) return;
    repo.deleteTransaction(db, tx.id);
    onClose();
  }

  if (shareDone) return <ShareDoneSheet loanIds={shareDone} onClose={onClose} />;
  if (settling != null) return <SettleSheet loanId={settling} onClose={() => setSettling(null)} />;
  if (splitting != null) return <SplitEditor parentId={splitting} onClose={onClose} />;
  // il foglio del prestito sostituisce quello del movimento (niente fogli sovrapposti)
  if (tx && personSheet === 'nuovo') return <PersonEditor loan={null} fromTx={tx} onClose={onClose} />;
  if (tx && personSheet === 'restituzione') return <LinkRepayment tx={tx} onClose={onClose} />;

  if (!tx && voucherMode) {
    return (
      <Sheet title="Nuovo movimento" onClose={onClose}>
        <Field label="Conto" group>
          <AccountSelect value={accountId} onChange={setAccountId} buttons />
        </Field>
        <div className="seg" role="group" aria-label="Tipo">
          <button className={isExpense ? 'on' : ''} onClick={() => setIsExpense(true)}>{voucherMode === 'pasto' ? 'Spendo buoni' : 'Uso voucher'}</button>
          <button className={!isExpense ? 'on' : ''} onClick={() => setIsExpense(false)}>{voucherMode === 'pasto' ? 'Mi arrivano buoni' : 'Credito ricevuto'}</button>
        </div>
        <VoucherMoveForm key={`${accountId}-${isExpense}`} accountId={accountId!} direction={isExpense ? 'spesa' : 'carico'} defaultDate={date} onDone={onClose} />
      </Sheet>
    );
  }

  return (
    <Sheet title={tx ? 'Movimento' : 'Nuovo movimento'} onClose={onClose}>
      {vSummary && <p className="small muted">Movimento a buoni: {vSummary}. Per cambiare quanti buoni, eliminalo e rifallo.</p>}
      {sharedOf && sharedCount > 0 ? (
        <>
          {isSharedPart && <p className="small muted">È la quota di un&rsquo;altra persona nella spesa condivisa: non è una tua spesa.</p>}
          <SharedCredits txId={sharedOf} onSettle={setSettling} />
        </>
      ) : link ? (
        <div className="card soft">
          <p>
            {link.role === 'origine'
              ? `È il prestito ${link.loan.direction === 'dato' ? 'dato a' : 'ricevuto da'} ${link.loan.person}`
              : `È una restituzione del prestito ${link.loan.direction === 'dato' ? 'a' : 'da'} ${link.loan.person}`}
            : non conta né come entrata né come spesa.
          </p>
          <button className="btn" onClick={() => { people.unlinkTransaction(db, tx!.id); onClose(); }}>Scollega</button>
        </div>
      ) : tx?.is_transfer ? (
        <div className="card soft">
          <p>
            È un <strong>giroconto</strong>{tx.peer_account_name ? ` con ${tx.peer_account_name}` : ''}: non conta né come entrata né come spesa.
          </p>
          <button className="btn" onClick={() => { repo.unlinkTransfer(db, tx.id); onClose(); }}>Non è un giroconto</button>
        </div>
      ) : null}
      {isPart ? (
        <div className="card soft">
          <p>È una parte di uno <strong>scontrino diviso</strong>: l&rsquo;importo si cambia dalla divisione, così il totale resta quello della banca.</p>
          <button className="btn" onClick={() => setSplitting(tx!.split_of!)}>Apri la divisione</button>
        </div>
      ) : parts.length > 0 ? (
        <div className="card soft">
          <p className="small">
            Scontrino diviso: qui resta {formatCents(Math.abs(tx!.amount_cents))}, il resto è su {parts.map((p) => `${p.category_label ?? 'senza categoria'} ${formatCents(Math.abs(p.amount_cents))}`).join(', ')}.
            Totale {formatCents(Math.abs(splits.splitTotal(db, tx!.id)))}.
          </p>
          <button className="btn small" onClick={() => setSplitting(tx!.id)}>Modifica la divisione</button>
        </div>
      ) : null}
      {/* importo grande in alto, come nelle app di banca: è la prima cosa che si scrive */}
      <div className={`amount-hero ${isExpense ? 'out' : 'in'}`}>
        <div className="seg" role="group" aria-label="Tipo">
          <button className={isExpense ? 'on' : ''} onClick={() => { hapticSelect(); setIsExpense(true); }} disabled={!!vSummary && !isExpense}>Uscita</button>
          <button className={!isExpense ? 'on' : ''} onClick={() => { hapticSelect(); setIsExpense(false); }} disabled={!!vSummary && isExpense}>Entrata</button>
        </div>
        <label className="amount-input">
          <span className="sr-only">Importo (€)</span>
          <span className="amount-sign" aria-hidden="true">{isExpense ? '−' : '+'}</span>
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" aria-label="Importo (€)" autoFocus={!tx} disabled={isPart || isSharedPart || parts.length > 0 || sharedCount > 0 || !!vSummary} />
          <span className="amount-cur" aria-hidden="true">€</span>
        </label>
      </div>
      <Field label="Conto" group>
        <AccountSelect value={accountId} onChange={setAccountId} buttons exclude={peerAccount} currency={tx ? txCurrency : undefined} />
      </Field>
      {tx && accountId !== tx.account_id && <p className="small muted move-hint">{moveHint}</p>}
      <Field label="Descrizione">
        <input value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      {!tx?.is_transfer && (
        <Field label="Categoria" group hint={tx?.category_source === 'storico' || tx?.category_source === 'dizionario' ? 'Proposta automatica: salva per confermarla o cambiala.' : undefined}>
          <CategoryTiles value={category} onChange={setCategory} kind={isExpense ? 'uscita' : 'entrata'} />
          <CategorySelect value={category} onChange={setCategory} kind={isExpense ? 'uscita' : 'entrata'} />
        </Field>
      )}
      <Field label="Data">
        <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
      </Field>
      {category && description && !tx?.is_transfer && (
        <label className="check">
          <input type="checkbox" checked={makeRule} onChange={(e) => setMakeRule(e.target.checked)} />
          Usa sempre questa categoria per &ldquo;{merchantKey(description) || description}&rdquo;
        </label>
      )}
      {isExpense && !tx?.is_transfer && !tx?.plan_ref && !isPart && !isSharedPart && (
        <>
          <label className="check share-check">
            <input type="checkbox" checked={sharing} onChange={(e) => setSharing(e.target.checked)} />
            {sharedCount > 0 ? 'Aggiungi un’altra persona alla spesa condivisa' : 'Spesa condivisa: ho pagato anche per altri'}
          </label>
          {sharing && <ShareFields rows={shareRows} onChange={setShareRows} total_cents={inputToCents(amount.replace(/^-/, '')) ?? 0} />}
        </>
      )}
      {/* il resto serve di rado: chiuso finché non c'è qualcosa dentro */}
      <details className="more-details" open={!!(tagIds.length || warranty || notes || tx?.att_count || pending.length) || undefined}>
        <summary>Altri dettagli <span className="muted small">etichette, garanzia, note, scontrino</span></summary>
        <TagPicker value={tagIds} onChange={setTagIds} {...(tx?.is_transfer ? { suggest: extras.TRANSFER_TAGS, hint: 'Vale per tutte e due le metà del giroconto.' } : {})} />
        {isExpense && !tx?.is_transfer && <WarrantyField date={date} value={warranty} onChange={setWarranty} />}
        <Field label="Note">
          <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        {tx ? <Receipts txId={tx.id} /> : <PendingReceipts items={pending} onChange={setPending} />}
      </details>
      {error && <p className="error">{error}</p>}
      <div className="actions">
        {tx && <button className="btn danger" onClick={remove}>Elimina</button>}
        {tx && !tx.is_transfer && !isPart && !parts.length && (
          <button className="btn" onClick={() => { repo.markTransfer(db, tx.id, true); onClose(); }}>È un giroconto</button>
        )}
        {tx && !tx.is_transfer && !isPart && !parts.length && (
          <button className="btn" onClick={() => setSplitting(tx.id)}>Dividi su più categorie</button>
        )}
        <button className="btn primary" onClick={save}>Salva</button>
      </div>
      {tx && !tx.is_transfer && (
        <div className="person-link">
          <span className="muted small">Soldi tra persone:</span>
          <button className="btn small" onClick={() => setPersonSheet('nuovo')}>{tx.amount_cents < 0 ? 'Ho prestato' : 'Mi hanno prestato'}</button>
          <button className="btn small" onClick={() => setPersonSheet('restituzione')}>{tx.amount_cents > 0 ? 'Mi hanno restituito' : 'Ho restituito'}</button>
        </div>
      )}
    </Sheet>
  );
}

/** Categorizza in un colpo tutti i movimenti uguali (stesso esercente e segno). */
function GroupCategorizer({ accountId }: { accountId: number | null }) {
  const { db, toast } = useApp();
  const groups = useQuery((d) => repo.uncategorizedGroups(d, accountId ?? undefined), [accountId]);
    const [all, setAll] = useState(false);
  const shown = groups.filter((g) => all || g.count > 1).slice(0, all ? 200 : 30);
  if (!groups.length) return null;
  return (
    <div className="card">
      <h2>Categorizza a gruppi<Help>Una scelta vale per tutti i movimenti dello stesso esercente, e i prossimi import la ricordano.</Help></h2>
      <ul className="list">
        {shown.map((g) => (
          <li key={g.key} className="row group-row">
            <div className="tx-main">
              <div className="row-title">{g.sample}</div>
              <div className="row-sub">{g.count} {g.count === 1 ? 'movimento' : 'movimenti'} · <Money cents={g.total_cents} signed /></div>
            </div>
            <div className="group-pick">
              <CategorySelect
                value={null}
                allowEmpty={false}
                kind={g.sign < 0 ? 'uscita' : 'entrata'}
                label={`Categoria per ${g.sample}`}
                extra={[{ value: -1, label: 'Giroconto tra miei conti', group: 'Movimento tra miei conti' }]}
                onChange={(v) => {
                  if (v == null) return;
                  repo.categorizeGroup(db, g.ids, v === -1 ? 'giroconto' : v);
                  toast(`${g.count} movimenti aggiornati.`);
                }}
              />
            </div>
          </li>
        ))}
      </ul>
      {!all && groups.some((g) => g.count === 1) && <button className="btn small" onClick={() => setAll(true)}>Mostra anche i movimenti singoli</button>}
    </div>
  );
}

/** Uno scontrino su più categorie: le parti diventano movimenti, all'originale resta il resto. */
function SplitEditor({ parentId, onClose }: { parentId: number; onClose: () => void }) {
  const { db, toast } = useApp();
  const parent = useQuery((d) => d.get<{ amount_cents: number; description: string; category_id: number | null }>('SELECT amount_cents, description, category_id FROM transactions WHERE id = ?', [parentId]), [parentId]);
  const total = useQuery((d) => splits.splitTotal(d, parentId), [parentId]);
  const existing = useQuery((d) => splits.splitParts(d, parentId), [parentId]);
  const [rows, setRows] = useState<{ category: number | null; amount: string }[]>(() =>
    existing.length ? existing.map((p) => ({ category: p.category_id, amount: centsToInput(Math.abs(p.amount_cents)) })) : [{ category: null, amount: '' }],
  );
  const [error, setError] = useState<string | null>(null);
  if (!parent) return null;
  const kind = total < 0 ? 'uscita' : 'entrata';
  const sum = rows.reduce((s, r) => s + (inputToCents(r.amount) ?? 0), 0);
  const rest = Math.abs(total) - sum;

  function save() {
    const parts = rows.filter((r) => r.amount.trim()).map((r) => ({ category_id: r.category, amount_cents: inputToCents(r.amount) ?? -1 }));
    if (parts.some((p) => p.amount_cents <= 0)) return setError('Importo di una parte non valido.');
    try {
      splits.splitTransaction(db, parentId, parts);
      toast(parts.length ? `Scontrino diviso in ${parts.length + 1} parti.` : 'Scontrino riunito.');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <Sheet title="Dividi su più categorie" onClose={onClose}>
      <p className="small">
        <b>{parent.description || 'Movimento'}</b> · totale {formatCents(Math.abs(total))}. Scrivi le parti con la loro categoria: quello che resta rimane sulla categoria di partenza.
      </p>
      {rows.map((r, i) => (
        <div key={i} className="split-row">
          <CategorySelect value={r.category} onChange={(v) => setRows(rows.map((x, k) => (k === i ? { ...x, category: v } : x)))} kind={kind} label={`Parte ${i + 1}`} />
          <Field label="€"><input inputMode="decimal" value={r.amount} onChange={(e) => setRows(rows.map((x, k) => (k === i ? { ...x, amount: e.target.value } : x)))} placeholder="0,00" /></Field>
          <button className="btn small" aria-label={`Togli parte ${i + 1}`} onClick={() => setRows(rows.filter((_, k) => k !== i))}>✕</button>
        </div>
      ))}
      <button className="btn small" onClick={() => setRows([...rows, { category: null, amount: '' }])}>+ Altra parte</button>
      <p className={`small ${rest <= 0 ? 'error' : ''}`} style={{ marginTop: 10 }}>
        Resta sulla categoria di partenza: <b>{formatCents(rest)}</b>
      </p>
      {error && <p className="error">{error}</p>}
      <div className="actions">
        {existing.length > 0 && (
          <button className="btn danger" onClick={() => { splits.mergeSplit(db, parentId); toast('Scontrino riunito.'); onClose(); }}>Riunisci</button>
        )}
        <button className="btn primary" onClick={save}>Salva divisione</button>
      </div>
    </Sheet>
  );
}

type SortKey = 'date' | 'description' | 'account' | 'category' | 'amount';

/** Movimenti in tabella, colonne ordinabili: comoda su tablet e computer. */
function TxTable({ rows, onOpen }: { rows: repo.TxRow[]; onOpen: (t: repo.TxRow) => void }) {
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'date', dir: -1 });
  const val = (t: repo.TxRow, k: SortKey): string | number =>
    k === 'date' ? t.date : k === 'amount' ? t.amount_cents : k === 'account' ? t.account_name : k === 'category' ? (t.is_transfer ? 'Giroconto' : t.category_label ?? '') : (t.description || '').toLowerCase();
  const sorted = [...rows].sort((a, b) => {
    const x = val(a, sort.key), y = val(b, sort.key);
    return (x < y ? -1 : x > y ? 1 : b.id - a.id) * sort.dir;
  });
  const th = (k: SortKey, label: string, num = false) => (
    <th
      className={`sortable ${num ? 'num' : ''} ${sort.key === k ? (sort.dir === 1 ? 'asc' : 'desc') : ''}`}
      onClick={() => setSort((s) => ({ key: k, dir: s.key === k ? (s.dir === 1 ? -1 : 1) : k === 'date' || k === 'amount' ? -1 : 1 }))}
      aria-sort={sort.key === k ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}
    >{label}</th>
  );
  const totIn = rows.filter((r) => !r.is_transfer && r.amount_cents > 0).reduce((s, r) => s + r.amount_cents, 0);
  const totOut = rows.filter((r) => !r.is_transfer && r.amount_cents < 0).reduce((s, r) => s + r.amount_cents, 0);
  const colors = useQuery((db) => new Map(repo.listAccounts(db, true).map((a) => [a.id, accountColor(a)] as const)));
  const numDate = (iso: string) => iso.split('-').reverse().join('/');
  const icon = (t: repo.TxRow) => {
    if (t.is_transfer) return <span className="tx-cat muted" title="Giroconto" aria-label="Giroconto" role="img"><ArrowLeftRight size={18} strokeWidth={1.6} aria-hidden="true" /></span>;
    const label = t.category_label ?? 'Da categorizzare';
    const [group, name] = label.split(' › ');
    return <span className={`tx-cat ${t.category_label ? '' : 'todo'}`} title={label} aria-label={label} role="img"><CatIcon name={t.category_label ? name ?? group : null} group={group} /></span>;
  };
  return (
    <div className="grid-wrap">
      <table className="grid tx-grid">
        <colgroup><col className="c-date" /><col /><col className="c-kind" /><col className="c-acc" /><col className="c-amt" /></colgroup>
        <thead>
          <tr>{th('date', 'Data')}{th('description', 'Descrizione')}{th('category', 'Tipo')}{th('account', 'Conto')}{th('amount', 'Importo', true)}</tr>
        </thead>
        <tbody>
          {sorted.map((t) => (
            <tr key={t.id} className="clickable" onClick={() => onOpen(t)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onOpen(t)}>
              <td className="tx-date">{numDate(t.date)}</td>
              <td>{t.att_count ? <><Ic i={Paperclip} label="con scontrino" /> </> : ''}{t.description || '(senza descrizione)'}{t.split_of != null ? <span className="split-badge"><Ic i={Scissors} /> parte</span> : t.split_count ? <span className="split-badge"><Ic i={Scissors} /> diviso</span> : null}{t.review ? <span className="split-badge">da rivedere</span> : null}</td>
              <td className="tx-kind">{icon(t)}</td>
              <td><span className="tx-acc" style={colors.get(t.account_id) ? { ['--acc' as string]: colors.get(t.account_id)! } : undefined}>{t.account_name}</span></td>
              <td className={`num ${t.amount_cents > 0 && !t.is_transfer ? 'in' : 'out'}`}><Money cents={t.amount_cents} signed calm /></td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="tx-total">
            <th scope="row">Totale<small>{numDate(todayIso())}</small></th>
            <td colSpan={2}>
              <span>Entrate <b className="pos">{formatCents(totIn)}</b></span>
              <span>Uscite <b className="neg">{formatCents(-totOut)}</b></span>
            </td>
            <td className="num" colSpan={2}><b><Money cents={totIn + totOut} signed /></b></td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** Icona a sinistra di ogni movimento: categoria, giroconto o "da categorizzare", in un riquadro a foglia. */
function TxIcon({ t }: { t: { is_transfer?: number | boolean | null; plan_ref?: string | null; category_label?: string | null } }) {
  if (t.is_transfer) return <span className="tx-ico transfer" aria-hidden="true">{t.plan_ref?.startsWith('p:') ? <Handshake size={18} strokeWidth={1.7} /> : <ArrowLeftRight size={18} strokeWidth={1.7} />}</span>;
  if (!t.category_label) return <span className="tx-ico todo" aria-hidden="true"><CircleHelp size={18} strokeWidth={1.7} /></span>;
  const [group, name] = t.category_label.split(' › ');
  return <CatTile name={name ?? group} group={group} />;
}

/** Le categorie che usi di più, a riquadri con l'icona: un tocco e scelta. Le altre restano nel pannello sotto. */
function CategoryTiles({ value, onChange, kind }: { value: number | null; onChange: (id: number | null) => void; kind: 'uscita' | 'entrata' }) {
  const top = useQuery((db) => {
    const opts = repo.categoryOptions(repo.listCategories(db)).filter((o) => o.kind === kind);
    const used = db.all<{ id: number; n: number }>(
      `SELECT category_id AS id, COUNT(*) AS n FROM transactions WHERE category_id IS NOT NULL AND is_transfer = 0 AND amount_cents ${kind === 'uscita' ? '<' : '>'} 0 GROUP BY category_id ORDER BY n DESC LIMIT 8`,
    );
    const byId = new Map(opts.map((o) => [o.id, o]));
    const list = used.map((u) => byId.get(u.id)).filter((o): o is NonNullable<typeof o> => !!o);
    // archivio nuovo: le prime voci dell'elenco, così i riquadri non sono vuoti
    for (const o of opts) { if (list.length >= 8) break; if (!list.includes(o)) list.push(o); }
    return list.slice(0, 8);
  }, [kind]);
  if (!top.length) return null;
  return (
    <div className="cat-tiles" role="radiogroup" aria-label="Categorie più usate">
      {top.map((o) => {
        const [group, name] = o.label.split(' › ');
        const on = value === o.id;
        return (
          <button key={o.id} type="button" role="radio" aria-checked={on} className={`cat-tile ${on ? 'on' : ''}`} onClick={() => { hapticSelect(); onChange(on ? null : o.id); }} title={o.label}>
            <CatTile name={name ?? group} group={group} size={20} className="cat-tile-ico" />
            <span className="cat-tile-name">{name ?? group}</span>
          </button>
        );
      })}
    </div>
  );
}
