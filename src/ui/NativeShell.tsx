// Cornice dell'app Android: messaggi di errore e di conferma dei file condivisi. Sul sito non mostra nulla.
import { useEffect, useState, type ReactNode } from 'react';
import { isNative } from '../platform/native';
import './native.css';

export function NativeShell({ children }: { children: ReactNode }) {
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!isNative()) return;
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
