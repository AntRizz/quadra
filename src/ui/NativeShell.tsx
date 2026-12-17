// Cornice dell'app Android: avvio dell'abbonamento e messaggi di errore dei file condivisi. Sul sito non mostra nulla.
// Modello deciso il 09/12/2026: l'app è gratis con un banner discreto (src/platform/ads.ts);
// l'abbonamento mensile toglie la pubblicità. Nessun blocco a fine prova.
import { useEffect, useState, type ReactNode } from 'react';
import { isNative } from '../platform/native';
import { buy, manage, restore, startBilling, subscribe, type SubStatus } from '../platform/billing';
import './native.css';

export function NativeShell({ children }: { children: ReactNode }) {
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!isNative()) return;
    void startBilling();
    const onErr = (e: Event) => setErr(String((e as CustomEvent).detail ?? 'Errore'));
    window.addEventListener('quadra-error', onErr);
    window.addEventListener('quadra-note', onErr); // conferme (es. "Salvato in Download/Quadra"): stesso riquadro
    return () => {
      window.removeEventListener('quadra-error', onErr);
      window.removeEventListener('quadra-note', onErr);
    };
  }, []);

  useEffect(() => {
    if (!err) return;
    const t = setTimeout(() => setErr(null), 5000);
    return () => clearTimeout(t);
  }, [err]);

  return (
    <>
      {children}
      {err && <div className="native-toast" role="status">{err}</div>}
    </>
  );
}

/** Altro › "Quadra senza pubblicità": abbonamento mensile che toglie il banner. Solo nell'app Android. */
export function AdFreeCard() {
  const [sub, setSub] = useState<SubStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => (isNative() ? subscribe(setSub) : undefined), []);
  if (!isNative()) return null;

  const act = async (fn: () => Promise<string | null | void>) => {
    setBusy(true);
    setMsg(null);
    try {
      const m = await fn();
      if (m) setMsg(m);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Operazione non riuscita: riprova.');
    } finally {
      setBusy(false);
    }
  };
  const active = sub?.state === 'active';
  const price = sub?.price ?? '0,50 €';
  return (
    <div className="card adfree">
      {active ? (
        <>
          <p><b>Abbonamento attivo:</b> niente pubblicità. Grazie!</p>
          <button className="btn" disabled={busy} onClick={() => void act(manage)}>Gestisci abbonamento</button>
        </>
      ) : (
        <>
          <p>Quadra è gratis, con un piccolo banner in Panoramica e Conti. Con <b>{price} al mese</b> lo togli e sostieni gli aggiornamenti, comprese le regole fiscali di ogni anno.</p>
          <div className="adfree-actions">
            <button className="btn primary" disabled={busy} onClick={() => void act(buy)}>Togli la pubblicità</button>
            <button className="btn" disabled={busy} onClick={() => void act(restore)}>Ho già un abbonamento</button>
          </div>
          <p className="muted small">Si rinnova ogni mese, disdici quando vuoi da Google Play. <a href="./termini.html">Termini</a> · <a href="./privacy.html">Privacy</a></p>
        </>
      )}
      {msg && <p className="small" role="status">{msg}</p>}
    </div>
  );
}
