// Cornice per iPhone e iPad (app dalla schermata Home di Safari).
// Al posto di "Download/Quadra" di Android: quando un file è pronto (backup, CSV, calendario) compare un pannello
// con "Salva in File" (la condivisione di iOS, da cui si sceglie iCloud Drive o "Sul mio iPhone") o "Apri".
// Il pannello serve perché iOS apre la condivisione solo subito dopo un tocco, e la cifratura del backup richiede tempo.
// Mostra anche gli errori dei file, come la cornice Android. Fuori da iOS non mostra nulla.
import { useEffect, useState, type ReactNode } from 'react';
import { isIOS, type ReadyFile } from '../platform/ios';

function toFile(f: ReadyFile): File {
  const bytes = typeof f.bytes === 'string' ? new TextEncoder().encode(f.bytes) : f.bytes;
  return new File([bytes as BlobPart], f.name, { type: f.mime.split(';')[0].trim() });
}

/** Scaricamento classico: in Safari va in File › Download, nell'app dalla Home iOS mostra l'anteprima con "Condividi". */
function openFile(f: ReadyFile) {
  const url = URL.createObjectURL(toFile(f));
  const a = document.createElement('a');
  a.href = url;
  a.download = f.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function canShareFile(file: File): boolean {
  try {
    return !!navigator.share && !!navigator.canShare && navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

export function IosShell({ children }: { children: ReactNode }) {
  const [file, setFile] = useState<ReadyFile | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!isIOS()) return;
    const onFile = (e: Event) => setFile((e as CustomEvent<ReadyFile>).detail);
    const onErr = (e: Event) => setErr(String((e as CustomEvent).detail ?? 'Errore'));
    window.addEventListener('quadra-file', onFile);
    window.addEventListener('quadra-error', onErr);
    return () => {
      window.removeEventListener('quadra-file', onFile);
      window.removeEventListener('quadra-error', onErr);
    };
  }, []);

  useEffect(() => {
    if (!err) return;
    const t = setTimeout(() => setErr(null), 5000);
    return () => clearTimeout(t);
  }, [err]);

  const isIcs = !!file && /\.ics$/i.test(file.name);

  async function save() {
    if (!file) return;
    const f = toFile(file);
    if (canShareFile(f)) {
      try {
        await navigator.share({ files: [f], title: file.name });
        setFile(null);
      } catch (e) {
        // annullato dall'utente: il pannello resta per riprovare
        if ((e as Error)?.name !== 'AbortError') openFile(file);
      }
      return;
    }
    openFile(file);
    setFile(null);
  }

  function open() {
    if (!file) return;
    openFile(file);
    setFile(null);
  }

  return (
    <>
      {children}
      {file && (
        <div className="sheet-backdrop file-ready" onClick={() => setFile(null)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-label="File pronto" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head">
              <h2>{isIcs ? 'Scadenze pronte' : 'File pronto'}</h2>
              <button className="icon-btn" onClick={() => setFile(null)} aria-label="Chiudi">✕</button>
            </div>
            <div className="sheet-body">
              <p className="small muted file-name">{file.name}</p>
              {isIcs ? (
                <>
                  <p>Tocca <strong>Aggiungi al Calendario</strong>: iPhone mostra le scadenze, poi scegli <strong>Aggiungi tutti</strong>. Ogni scadenza ha il suo avviso.</p>
                  <div className="actions left">
                    <button className="btn primary" onClick={open}>Aggiungi al Calendario</button>
                    <button className="btn" onClick={() => void save()}>Condividi</button>
                  </div>
                </>
              ) : (
                <>
                  <p>Tocca <strong>Salva in File</strong> e scegli <strong>iCloud Drive</strong> (o <em>Sul mio iPhone</em>) e la cartella <strong>Quadra</strong>.</p>
                  <div className="actions left">
                    <button className="btn primary" onClick={() => void save()}>Salva in File</button>
                    <button className="btn" onClick={open}>Apri</button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
      {err && (
        <div className="toast" role="alert" onClick={() => setErr(null)}>
          {err}
        </div>
      )}
    </>
  );
}
