import { hapticSuccess, hapticWarning } from '../platform/haptics';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { AppProvider, useQuery } from './common';
import { listAccounts } from '../domain/repo';
import { todayIso } from '../domain/dates';
import { LockScreen } from './LockScreen';
import { ArrowLeftRight, CalendarClock, Ellipsis, Eye, EyeOff, Lock, LayoutDashboard, Wallet, type LucideIcon } from 'lucide-react';
import { setAmountsHidden, useAmountsHidden } from './privacy';
import { Tour, TOUR_DONE_EVENT } from './Tour';
import { ErrorBoundary } from './ErrorBoundary';
import { activeProfile } from '../storage/profiles';
import { setCurrentProfile } from '../storage/idb';
import { ThemeButton } from './theme';
import { Dashboard } from './Dashboard';
import { Transactions, TxEditor } from './Transactions';
import { calendarDay } from './Calendar';
import { ImportPage } from './Import';
import { Accounts } from './Accounts';
import { More, type MoreView } from './More';
import { PlanPage } from './Plan';
import { SelectionProvider, useSelectedAccounts, transferPair } from './Selection';
import { TransferEditor } from './TransferEditor';
import { onTakeOverRequest, takeOver, tryAcquire } from './singleTab';
import { flushDeviceBackup } from '../platform/deviceBackup';
import { onNotificationTap, syncNotifications } from '../platform/notify';
import { OPEN_NEW } from '../domain/dailyReminder';
import { attachDrive, currentDrive, detachDrive } from './driveSync';
import { NotifyAsk } from './NotifyAsk';
import { anchorTrial, subscribe as subscribeBilling } from '../platform/billing';
import { AD_TABS, setBanner } from '../platform/ads';
import { onFileShared, takeSharedFile } from '../platform/shareIn';
import { isNative } from '../platform/native';
import { isIOS } from '../platform/ios';
import { maybeAskReview, noteOpen } from '../platform/review';
import { WhatsNew } from './WhatsNew';
import { usePlusAction } from './plusAction';
import { AUTO_LOCK_MS, downloadBytes, hasVault, resumeSession, type SaveState, type Session } from './session';

// il lucchetto si chiede una volta sola per pagina; si rilascia cedendolo o chiudendo la pagina
let firstLock: Promise<(() => void) | null> | null = null;
const firstAcquire = () => (firstLock ??= tryAcquire());

export type Tab = 'cruscotto' | 'movimenti' | 'importa' | 'conti' | 'piano' | 'altro';
export interface GoOpts {
  uncategorized?: boolean;
  moreView?: MoreView;
  planView?: 'abbonamenti' | 'affitti';
}

const TABS: { id: Tab; label: string; icon: LucideIcon }[] = [
  { id: 'cruscotto', label: 'Cruscotto', icon: LayoutDashboard },
  { id: 'movimenti', label: 'Movimenti', icon: ArrowLeftRight },
  { id: 'conti', label: 'Conti', icon: Wallet },
  { id: 'piano', label: 'Piano', icon: CalendarClock },
  { id: 'altro', label: 'Altro', icon: Ellipsis },
];


export function App() {
  const [hasData, setHasData] = useState<boolean | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [tab, setTab] = useState<Tab>('cruscotto');
  const [txKey, setTxKey] = useState(0);
  const [uncat, setUncat] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>('salvato');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [quickAdd, setQuickAdd] = useState<false | { date: string | null }>(false);
  const hiddenAt = useRef<number | null>(null);
  const hiddenAmounts = useAmountsHidden();
  // una sola finestra alla volta (vedi singleTab.ts): 'altrove' = l'archivio è aperto in un'altra finestra
  const [owner, setOwner] = useState<'attesa' | 'qui' | 'altrove'>('attesa');
  const release = useRef<(() => void) | null>(null);

  const start = useCallback(async () => {
    // l'ultimo profilo usato (il primo avvio dopo l'aggiornamento trasforma l'archivio in "Il mio profilo")
    setCurrentProfile(await activeProfile().catch(() => 'main'));
    const has = await hasVault().catch(() => false);
    // ricaricare la pagina entro pochi minuti non richiede il PIN
    const resumed = has ? await resumeSession(setSaveState) : null;
    if (resumed) setSession(resumed);
    setHasData(has);
    setOwner('qui');
  }, []);

  useEffect(() => {
    void firstAcquire().then((r) => {
      if (!r) return setOwner('altrove');
      if (release.current === r) return; // StrictMode: effetto eseguito due volte
      release.current = r;
      void start();
    });
  }, [start]);

  const sessionRef = useRef<Session | null>(null);
  sessionRef.current = session;

  // banner solo in alcune schermate, solo senza abbonamento e mai nei dati di esempio (ID di prova di Google finché non ci sono quelli veri)
  const [subActive, setSubActive] = useState(false);
  // finché Google Play non risponde ('checking') niente banner: un abbonato non deve vederlo nemmeno per un attimo
  useEffect(() => subscribeBilling((st) => setSubActive(st.state === 'active' || st.state === 'checking')), []);
  // e mai prima che la guida introduttiva sia finita (o saltata)
  const [tourEnds, setTourEnds] = useState(0);
  useEffect(() => {
    const on = () => setTourEnds((n) => n + 1);
    window.addEventListener(TOUR_DONE_EVENT, on);
    return () => window.removeEventListener(TOUR_DONE_EVENT, on);
  }, []);
  useEffect(() => {
    setBanner(!!session && !session.ephemeral && !subActive && AD_TABS.has(tab) && session.db.getMeta('tour_done') != null);
  }, [session, subActive, tab, tourEnds]);

  // un'altra finestra chiede l'archivio: salvo, chiudo e lo cedo
  useEffect(() => {
    if (owner !== 'qui') return;
    return onTakeOverRequest(() => {
      const s = sessionRef.current;
      setSession(null);
      setOwner('altrove');
      void (s ? detachDrive().then(() => s.close(true)) : Promise.resolve()).finally(() => {
        release.current?.();
        release.current = null;
      });
    });
  }, [owner]);

  const useHere = useCallback(async () => {
    setOwner('attesa');
    try {
      release.current = await takeOver();
      await start();
    } catch {
      setOwner('altrove'); // si può riprovare con «Usa qui»
    }
  }, [start]);

  const lock = useCallback(() => {
    const s = sessionRef.current;
    setSession(null);
    // prima l'ultimo file per Drive (se servono modifiche da caricare), poi si chiude il database
    void detachDrive().finally(() => s?.close());
    setHasData(true);
    setTab('cruscotto');
  }, []);

  const toast = useCallback((m: string) => {
    setToastMsg(m);
    window.setTimeout(() => setToastMsg((cur) => (cur === m ? null : cur)), 3000);
  }, []);

  // un'operazione andata male in sottofondo (promessa rifiutata) non resta muta: lo si dice con un avviso
  useEffect(() => {
    const onRej = (ev: PromiseRejectionEvent) => {
      const e = ev.reason as { name?: unknown; message?: unknown } | string | null | undefined;
      const name = e && typeof e === 'object' ? String(e.name ?? '') : '';
      if (name === 'AbortError' || name === 'NotAllowedError') return;
      const msg = typeof e === 'string' ? e : e && typeof e === 'object' && typeof e.message === 'string' ? e.message : '';
      // annullato dall'utente (fogli di condivisione e selettori dei plugin nativi): niente avviso
      if (/cancel|annull|abort/i.test(msg)) return;
      toast(msg ? `Non è andata: ${msg}` : 'Non è andata: riprova.');
    };
    window.addEventListener('unhandledrejection', onRej);
    return () => window.removeEventListener('unhandledrejection', onRej);
  }, [toast]);

  // salva subito quando l'app va in background; blocca dopo 5 minuti di inattività
  useEffect(() => {
    if (!session) return;
    const onVis = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt.current = Date.now();
        currentDrive()?.flushSoon();
        void session.flush().then(flushDeviceBackup);
        void session.remember();
      } else if (hiddenAt.current && Date.now() - hiddenAt.current > AUTO_LOCK_MS) {
        lock();
      }
    };
    const onUnload = () => {
      currentDrive()?.flushSoon();
      void session.flush().then(flushDeviceBackup);
      void session.remember();
    };
    void session.remember();
    const keepAlive = window.setInterval(() => document.visibilityState === 'visible' && void session.remember(), 60_000);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onUnload);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', onUnload);
      window.clearInterval(keepAlive);
    };
  }, [session, lock]);

  // backup su Google Drive del profilo aperto (se collegato)
  useEffect(() => {
    attachDrive(session && !session.ephemeral ? session : null);
  }, [session]);

  // notifiche delle scadenze: all'apertura e, dopo le modifiche, al massimo ogni 15 secondi
  useEffect(() => {
    if (!session || session.ephemeral) return;
    anchorTrial(session.db);
    void syncNotifications(session.db);
    let t: ReturnType<typeof setTimeout> | null = null;
    const off = session.db.onChange(() => {
      if (t) clearTimeout(t);
      t = setTimeout(() => void syncNotifications(session.db), 15_000);
    });
    return () => {
      off();
      if (t) clearTimeout(t);
    };
  }, [session]);

  // tocco sul promemoria "Hai fatto qualche spesa oggi?" (o link ?nuovo dal Calendario dell'iPhone):
  // si apre il nuovo movimento, subito o appena l'app è sbloccata
  const [wantNew, setWantNew] = useState(() => {
    try {
      const u = new URL(window.location.href);
      if (u.searchParams.get(OPEN_NEW) == null) return false;
      u.searchParams.delete(OPEN_NEW);
      window.history.replaceState(null, '', u.pathname + u.search + u.hash);
      return true;
    } catch {
      return false;
    }
  });
  useEffect(() => onNotificationTap((open) => open === OPEN_NEW && setWantNew(true)), []);
  useEffect(() => {
    if (!wantNew || !session) return;
    setWantNew(false);
    setQuickAdd({ date: null });
  }, [wantNew, session]);

  // estratto conto arrivato da "Condividi → Quadra": si apre l'import appena l'archivio è sbloccato
  const [incoming, setIncoming] = useState<{ file: File; k: number } | null>(null);
  useEffect(() => {
    if (!session || session.ephemeral) return;
    const check = () =>
      void takeSharedFile().then((file) => {
        if (!file) return;
        setIncoming((cur) => ({ file, k: (cur?.k ?? 0) + 1 }));
        setTab('importa');
      });
    check();
    return onFileShared(check);
  }, [session]);

  const [dirty, setDirty] = useState(false);
  const [exiting, setExiting] = useState(false);
  useEffect(() => {
    if (!session) return;
    setDirty(session.dirty);
    return session.onDirty(setDirty);
  }, [session]);

  const askLock = useCallback(() => {
    if (sessionRef.current?.dirty) setExiting(true);
    else lock();
  }, [lock]);

  const doBackup = useCallback(async () => {
    const s = sessionRef.current;
    if (!s) return;
    let bytes: Uint8Array;
    try {
      bytes = await s.backupBlob();
    } catch (e) {
      hapticWarning();
      return toast(e instanceof Error ? e.message : 'Backup non riuscito. Riprova.');
    }
    hapticSuccess();
    downloadBytes(bytes, `quadra-backup-${todayIso()}.finbak`, 'application/octet-stream', { quiet: true });
    if (!isIOS()) toast(isNative() ? 'Backup salvato nel telefono, in Download/Quadra. Copiane ogni tanto uno sul PC o su Google Drive.' : 'Salvato. Backup scaricato: copialo sul PC o su Google Drive.');
    if (!s.ephemeral) setTimeout(() => void maybeAskReview(), 2500);
  }, [toast]);

  const [planView, setPlanView] = useState<GoOpts['planView'] | null>(null);
  const [moreView, setMoreView] = useState<{ v: MoreView; k: number } | null>(null);
  const go = useCallback((t: Tab, opts?: GoOpts) => {
    setUncat(!!opts?.uncategorized);
    if (opts?.moreView) setMoreView((m) => ({ v: opts.moreView!, k: (m?.k ?? 0) + 1 }));
    setPlanView(opts?.planView ?? null);
    if (t === 'movimenti') setTxKey((k) => k + 1);
    setTab(t);
    window.scrollTo(0, 0);
  }, []);

  const goHome = useCallback(() => go('cruscotto'), [go]);

  // conta le aperture vere (non i dati di esempio) per la richiesta di valutazione su Play
  useEffect(() => {
    if (session && !session.ephemeral) noteOpen();
  }, [session]);

  if (owner === 'altrove') {
    return (
      <main className="lock">
        <div className="lock-card">
          <div className="lock-logo" aria-hidden="true" />
          <h1>Quadra</h1>
          <p className="muted">Quadra è aperta in un&rsquo;altra finestra o scheda. Per non perdere modifiche si può usare in una sola alla volta.</p>
          <button className="btn primary wide" onClick={() => void useHere()}>Usa qui</button>
        </div>
      </main>
    );
  }
  if (hasData === null || owner === 'attesa') return <div className="splash">Caricamento…</div>;
  if (!session) return (
    <>
      <LockScreen hasData={hasData} onOpen={setSession} onSave={setSaveState} />
      {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
    </>
  );

  return (
    <AppProvider session={session} lock={lock} toast={toast}>
      <SelectionProvider>
      <header className="topbar">
        <span className="brand"><BrandGlyph />Quadra</span>
        {/* etichette sotto le icone: il pallino sul backup dice se ci sono modifiche non ancora salvate in un file */}
        <button className="icon-btn top-btn push" data-tour="backup" onClick={() => void doBackup()} aria-label="Salva e fai il backup" title="Salva e fai il backup">
          <span className="icon-wrap">
            <MemoryCardIcon />
            <StatusLamp state={exiting || saveState === 'errore' ? 'rosso' : dirty || saveState === 'in salvataggio' ? 'arancio' : 'verde'} error={saveState === 'errore'} />
          </span>
        </button>
        <button className="icon-btn top-btn" onClick={askLock} aria-label="Blocca" title="Blocca">
          <Lock size={20} strokeWidth={1.7} aria-hidden="true" />
        </button>
        <AmountsButton />
        <ThemeButton className="top-btn" />
      </header>
      {saveState === 'errore' && (
        <div className="banner danger" role="alert">
          Non riesco a salvare sul telefono (memoria piena o dati del browser bloccati): le ultime modifiche potrebbero andare perse.
          Fai subito un backup con il pulsante <MemoryCardIcon /> in alto.
          {session.saveError ? <span className="small muted"> ({session.saveError})</span> : null}
        </div>
      )}
      {session.ephemeral && (
        <div className="banner demo" role="note">
          <span>Stai guardando una famiglia di esempio: niente viene salvato.</span>
          <button className="btn small primary" onClick={lock}>Crea il mio archivio</button>
        </div>
      )}
      {/* key: cambiando "Nascondi i saldi" le schermate si ridisegnano con gli importi coperti o visibili */}
      <main className="content" key={hiddenAmounts ? 'nascosti' : 'visibili'}>
        <ErrorBoundary key={`${tab}-${txKey}-${moreView?.k ?? 0}`} where={tab} onHome={goHome}>
          {tab === 'cruscotto' && <Dashboard go={go} />}
          {tab === 'movimenti' && <Transactions key={txKey} initialUncategorized={uncat} onImport={() => go('importa')} />}
          {tab === 'importa' && <ImportPage key={incoming?.k ?? 0} go={go} incoming={incoming?.file ?? null} />}
          {tab === 'conti' && <Accounts />}
          {tab === 'piano' && <PlanPage key={planView ?? ''} initialView={planView ?? undefined} />}
          {tab === 'altro' && <More key={moreView?.k ?? 0} initialView={moreView?.v} />}
        </ErrorBoundary>
      </main>
      {quickAdd && <ErrorBoundary where="nuovo movimento" onHome={() => { setQuickAdd(false); goHome(); }}><QuickTxEditor date={quickAdd.date} onClose={() => setQuickAdd(false)} /></ErrorBoundary>}
      {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
      {exiting && (
        <div className="modal-backdrop" role="presentation">
          <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="exit-title">
            <h2 id="exit-title">Uscire davvero?</h2>
            <p>Ci sono modifiche non ancora nel backup. Sul telefono sono salvate, ma se perdi il telefono o cancelli i dati del browser le perdi.</p>
            <div className="modal-actions">
              <button className="btn" onClick={() => setExiting(false)}>No</button>
              <button className="btn primary" onClick={() => { setExiting(false); lock(); }}>Sì, esci</button>
            </div>
          </div>
        </div>
      )}
      <TabBar tab={tab} go={go} onNewTx={() => setQuickAdd({ date: tab === 'movimenti' ? calendarDay() : null })} onNoAccounts={() => { toast('Prima crea un conto, anche solo "Contanti".'); go('conti'); }} />
      <Tour onStart={goHome} />
      <WhatsNew />
      <NotifyAsk />
      </SelectionProvider>
    </AppProvider>
  );
}

function TabBar({ tab, go, onNewTx, onNoAccounts }: { tab: Tab; go: (t: Tab) => void; onNewTx: () => void; onNoAccounts: () => void }) {
  const tabs = TABS;
  // Importa non è più una scheda (è un'azione, si apre da Movimenti): mentre è aperta resta acceso Movimenti
  const on = (id: Tab) => tab === id || (tab === 'importa' && id === 'movimenti');
  return (
      <nav className={`tabbar ${tabs.length > 6 ? 'many' : ''}`}>
        {/* sui computer la barra diventa una colonna a sinistra, con il nome dell'app in alto */}
        <div className="side-brand" aria-hidden="true">
          <span className="brand"><BrandGlyph />Quadra</span>
          <span className="side-sub">Conti, piani e patrimonio</span>
        </div>
        {tabs.map((t, i) => (
          <Fragment key={t.id}>
          {i === 3 && <PlusButton onNewTx={onNewTx} onNoAccounts={onNoAccounts} />}
          <button data-tour={t.id} className={on(t.id) ? 'on' : ''} onClick={() => go(t.id)} aria-current={on(t.id) ? 'page' : undefined}>
            <span className="tab-icon" aria-hidden="true"><t.icon size={20} strokeWidth={on(t.id) ? 2 : 1.6} /></span>
            <span>{t.label}</span>
          </button>
          </Fragment>
        ))}
      </nav>
  );
}

/**
 * Movimento nuovo dal + in basso: se è scelto un solo conto in alto, parte da quello.
 * Due conti scelti (stessa valuta) = giroconto dal primo toccato al secondo.
 */
function QuickTxEditor({ date, onClose }: { date: string | null; onClose: () => void }) {
  const chosen = useSelectedAccounts();
  const pair = useQuery((db) => transferPair(db, chosen), [chosen?.join(',')]);
  const [normal, setNormal] = useState(false);
  if (pair && !normal) return <TransferEditor from={pair[0]} to={pair[1]} defaultDate={date} onClose={onClose} onOther={() => setNormal(true)} />;
  return <TxEditor tx={null} defaultAccount={chosen?.length === 1 ? chosen[0] : null} defaultDate={date} onClose={onClose} />;
}

/** Simbolo dell'icona dell'app (barre a foglia e freccia), accanto al nome. */
function BrandGlyph() {
  return (
    <svg className="glyph" viewBox="118 104 284 304" aria-hidden="true">
      <path fill="currentColor" d="M136 320H160A46 46 0 0 1 206 366V392A10 10 0 0 1 196 402H172A46 46 0 0 1 126 356V330A10 10 0 0 1 136 320ZM230 278H254A46 46 0 0 1 300 324V392A10 10 0 0 1 290 402H266A46 46 0 0 1 220 356V288A10 10 0 0 1 230 278ZM324 230H348A46 46 0 0 1 394 276V392A10 10 0 0 1 384 402H360A46 46 0 0 1 314 356V240A10 10 0 0 1 324 230Z" />
      <path d="M140 256L216 190L272 222L368 128M306 124H372V190" fill="none" stroke="var(--accent)" strokeWidth="34" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Il + fisso al centro della barra in basso: la parola sotto dice cosa aggiunge nel pannello aperto
 * (vedi plusAction.ts). Senza un'azione del pannello è un movimento nuovo, o un giroconto se sono scelti due conti.
 */
function PlusButton({ onNewTx, onNoAccounts }: { onNewTx: () => void; onNoAccounts: () => void }) {
  const action = usePlusAction();
  const hasAccounts = useQuery((db) => listAccounts(db).length > 0);
  const chosen = useSelectedAccounts();
  const pair = useQuery((db) => !!transferPair(db, chosen), [chosen?.join(',')]);
  const a = action ?? (pair ? { short: 'Giroconto', label: 'Nuovo giroconto', run: onNewTx } : { short: 'Movimento', label: 'Nuovo movimento', run: hasAccounts ? onNewTx : onNoAccounts });
  return (
    <button type="button" className="fab" data-tour="aggiungi" onClick={a.run} aria-label={a.label} title={a.label}>
      <span className="fab-plus" aria-hidden="true">+</span>
      <span>{a.short}</span>
    </button>
  );
}

/** Occhio in alto: nasconde o mostra tutti gli importi sullo schermo. */
function AmountsButton() {
  const hidden = useAmountsHidden();
  const Icon = hidden ? EyeOff : Eye;
  return (
    <button className="icon-btn top-btn" data-tour="occhio" onClick={() => setAmountsHidden(!hidden)} aria-pressed={hidden} aria-label={hidden ? 'Mostra i saldi' : 'Nascondi i saldi'} title={hidden ? 'Mostra i saldi' : 'Nascondi i saldi'}>
      <Icon size={20} strokeWidth={1.7} aria-hidden="true" />
    </button>
  );
}

type Lamp = 'verde' | 'arancio' | 'rosso';
const LAMP_TEXT: Record<Lamp, string> = {
  verde: 'Salvato, backup aggiornato',
  arancio: 'Modifiche non ancora nel backup',
  rosso: 'Attenzione: modifiche non nel backup',
};

function StatusLamp({ state, error }: { state: Lamp; error: boolean }) {
  const text = error ? 'Errore di salvataggio sul telefono' : LAMP_TEXT[state];
  return <span className={`lamp badge ${state}`} role="status" aria-label={text} title={text} />;
}

function MemoryCardIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
      <path d="M8 2.5h8.5a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2V9.5l2.5-3z" />
      <path d="M10 3v3.5M12.5 3v3.5M15 3v3.5" strokeLinecap="round" />
    </svg>
  );
}
