import { useCallback, useEffect, useRef, useState } from 'react';
import { AppProvider, useQuery } from './common';
import { listAccounts } from '../domain/repo';
import { LockScreen } from './LockScreen';
import { Dashboard } from './Dashboard';
import { Transactions, TxEditor } from './Transactions';
import { ImportPage } from './Import';
import { Accounts } from './Accounts';
import { More } from './More';
import { AUTO_LOCK_MS, hasVault, resumeSession, type SaveState, type Session } from './session';

export type Tab = 'cruscotto' | 'movimenti' | 'importa' | 'conti' | 'altro';

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'cruscotto', label: 'Cruscotto', icon: '◧' },
  { id: 'movimenti', label: 'Movimenti', icon: '☰' },
  { id: 'importa', label: 'Importa', icon: '⇪' },
  { id: 'conti', label: 'Conti', icon: '▤' },
  { id: 'altro', label: 'Altro', icon: '⋯' },
];


export function App() {
  const [hasData, setHasData] = useState<boolean | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [tab, setTab] = useState<Tab>('cruscotto');
  const [txKey, setTxKey] = useState(0);
  const [uncat, setUncat] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>('salvato');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [quickAdd, setQuickAdd] = useState(false);
  const hiddenAt = useRef<number | null>(null);

  useEffect(() => {
    (async () => {
      const has = await hasVault().catch(() => false);
      // ricaricare la pagina entro pochi minuti non richiede il PIN
      const resumed = has ? await resumeSession(setSaveState) : null;
      if (resumed) setSession(resumed);
      setHasData(has);
    })();
  }, []);

  const sessionRef = useRef<Session | null>(null);
  sessionRef.current = session;

  const lock = useCallback(() => {
    const s = sessionRef.current;
    setSession(null);
    void s?.close();
    setHasData(true);
    setTab('cruscotto');
  }, []);

  const toast = useCallback((m: string) => {
    setToastMsg(m);
    window.setTimeout(() => setToastMsg((cur) => (cur === m ? null : cur)), 3500);
  }, []);

  // salva subito quando l'app va in background; blocca dopo 5 minuti di inattività
  useEffect(() => {
    if (!session) return;
    const onVis = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt.current = Date.now();
        void session.flush();
        void session.remember();
      } else if (hiddenAt.current && Date.now() - hiddenAt.current > AUTO_LOCK_MS) {
        lock();
      }
    };
    const onUnload = () => {
      void session.flush();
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

  const go = useCallback((t: Tab, opts?: { uncategorized?: boolean }) => {
    setUncat(!!opts?.uncategorized);
    if (t === 'movimenti') setTxKey((k) => k + 1);
    setTab(t);
    window.scrollTo(0, 0);
  }, []);

  if (hasData === null) return <div className="splash">Caricamento…</div>;
  if (!session) return <LockScreen hasData={hasData} onOpen={setSession} onSave={setSaveState} />;

  return (
    <AppProvider session={session} lock={lock} toast={toast}>
      <header className="topbar">
        <span className="brand">Quadra</span>
        <span className={`save ${saveState === 'errore' ? 'err' : ''}`} aria-live="polite">
          {saveState === 'salvato' ? '● salvato' : saveState === 'in salvataggio' ? '○ salvataggio…' : '⚠ errore di salvataggio'}
        </span>
        <button className="icon-btn" onClick={lock} aria-label="Blocca">🔒</button>
      </header>
      <main className="content">
        {tab === 'cruscotto' && <Dashboard go={go} />}
        {tab === 'movimenti' && <Transactions key={txKey} initialUncategorized={uncat} />}
        {tab === 'importa' && <ImportPage go={go} />}
        {tab === 'conti' && <Accounts />}
        {tab === 'altro' && <More />}
      </main>
      {(tab === 'cruscotto' || tab === 'movimenti') && (
        <QuickAddButton onAdd={() => setQuickAdd(true)} onNoAccounts={() => { toast('Prima crea un conto, anche solo "Contanti".'); go('conti'); }} />
      )}
      {quickAdd && <TxEditor tx={null} defaultAccount={null} onClose={() => setQuickAdd(false)} />}
      {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
      <nav className="tabbar">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => go(t.id)} aria-current={tab === t.id ? 'page' : undefined}>
            <span className="tab-icon" aria-hidden="true">{t.icon}</span>
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
    </AppProvider>
  );
}

function QuickAddButton({ onAdd, onNoAccounts }: { onAdd: () => void; onNoAccounts: () => void }) {
  const hasAccounts = useQuery((db) => listAccounts(db).length > 0);
  return (
    <button className="fab" onClick={hasAccounts ? onAdd : onNoAccounts} aria-label="Aggiungi un movimento a mano">+</button>
  );
}
