// Cornice dell'app Android: abbonamento (prova, scadenza) e messaggi di errore dei file condivisi.
// Sul sito non mostra nulla.
import { useEffect, useState, type ReactNode } from 'react';
import { isNative } from '../platform/native';
import { buy, manage, restore, startBilling, subscribe, type SubStatus } from '../platform/billing';
import './native.css';

const SNOOZE = 'quadra-paywall-snooze';
const TRIAL_NOTE = 'quadra-trial-note';

const today = () => new Date().toISOString().slice(0, 10);
const getLs = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const setLs = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* niente */
  }
};

export function NativeShell({ children }: { children: ReactNode }) {
  const [sub, setSub] = useState<SubStatus | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [snoozedUntil, setSnoozedUntil] = useState(() => Number(getLs(SNOOZE)) || 0);
  const [trialNote, setTrialNote] = useState(() => getLs(TRIAL_NOTE) !== today());

  useEffect(() => {
    if (!isNative()) return;
    const off = subscribe(setSub);
    void startBilling();
    const onErr = (e: Event) => setErr(String((e as CustomEvent).detail ?? 'Errore'));
    window.addEventListener('quadra-error', onErr);
    window.addEventListener('quadra-note', onErr); // conferme (es. "Salvato in Download/Quadra"): stesso riquadro
    return () => {
      off();
      window.removeEventListener('quadra-error', onErr);
      window.removeEventListener('quadra-note', onErr);
    };
  }, []);

  useEffect(() => {
    if (!err) return;
    const t = setTimeout(() => setErr(null), 5000);
    return () => clearTimeout(t);
  }, [err]);

  const act = async (fn: () => Promise<string | null | void>) => {
    setBusy(true);
    try {
      const m = await fn();
      if (m) setErr(m);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Operazione non riuscita: riprova.');
    } finally {
      setBusy(false);
    }
  };

  const lapsed = sub?.state === 'lapsed' && Date.now() > snoozedUntil;
  const showTrial = sub?.state === 'trial' && sub.trialDaysLeft <= 7 && trialNote;
  const price = sub?.price ?? '0,50 €';

  return (
    <>
      {children}
      {err && <div className="native-toast" role="status">{err}</div>}
      {showTrial && (
        <div className="native-trial" role="status">
          <span>Prova gratuita: {sub!.trialDaysLeft === 1 ? 'ultimo giorno' : `ancora ${sub!.trialDaysLeft} giorni`}.</span>
          <button className="btn primary" disabled={busy} onClick={() => void act(buy)}>Abbonati</button>
          <button className="icon-btn" aria-label="Chiudi" onClick={() => { setLs(TRIAL_NOTE, today()); setTrialNote(false); }}>×</button>
        </div>
      )}
      {lapsed && (
        <div className="paywall" role="dialog" aria-modal="true" aria-labelledby="paywall-title">
          <div className="paywall-card">
            <p className="paywall-brand">Quadra</p>
            <h1 id="paywall-title">Continua con Quadra</h1>
            <p>La prova gratuita è finita. Con l&rsquo;abbonamento a <b>{price} al mese</b> continui a usare tutto e ricevi ogni anno le regole fiscali aggiornate.</p>
            <ul>
              <li>I tuoi dati restano solo su questo telefono, cifrati.</li>
              <li>Nessuna pubblicità, nessun tracciamento.</li>
              <li>Disdici quando vuoi da Google Play.</li>
            </ul>
            <button className="btn primary wide" disabled={busy} onClick={() => void act(buy)}>Abbonati a {price} al mese</button>
            <button className="btn wide" disabled={busy} onClick={() => void act(restore)}>Ho già un abbonamento</button>
            <button className="link" onClick={() => { const until = Date.now() + 15 * 60 * 1000; setLs(SNOOZE, String(until)); setSnoozedUntil(until); }}>
              Prima voglio esportare i miei dati (15 minuti)
            </button>
            <p className="muted small">
              <a href="./termini.html">Termini d&rsquo;uso</a> · <a href="./privacy.html">Privacy</a> · <button className="link" onClick={() => void manage()}>Gestisci abbonamenti</button>
            </p>
          </div>
        </div>
      )}
    </>
  );
}
