// Una sola finestra alla volta: il database vive in memoria e a ogni modifica sovrascrive l'archivio
// salvato. Con due finestre aperte (app installata + scheda di Chrome) l'ultima che salva cancellerebbe
// le modifiche dell'altra. La finestra che lavora tiene un "lucchetto" del browser (Web Locks);
// un'altra finestra può chiederglielo: la prima salva, si chiude e lo cede.

const LOCK = 'quadra-vault';
const CHANNEL = 'quadra-vault';

type Release = () => void;

/** Prova a prendere il lucchetto. Restituisce la funzione per rilasciarlo, o null se lo tiene un'altra finestra. */
export function tryAcquire(): Promise<Release | null> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  if (!locks) return Promise.resolve(() => undefined); // browser vecchio: nessuna protezione, come prima
  return new Promise((resolve) => {
    void locks
      .request(LOCK, { ifAvailable: true }, (lock) => {
        if (!lock) {
          resolve(null);
          return;
        }
        return new Promise<void>((release) => resolve(() => release()));
      })
      .catch(() => resolve(() => undefined));
  });
}

/** Chiede alla finestra che tiene il lucchetto di cederlo e aspetta di averlo. */
export function takeOver(): Promise<Release> {
  const locks = navigator.locks;
  const ch = new BroadcastChannel(CHANNEL);
  ch.postMessage('takeover');
  ch.close();
  return new Promise((resolve) => {
    void locks.request(LOCK, (lock) => {
      if (!lock) return;
      return new Promise<void>((release) => resolve(() => release()));
    });
  });
}

/** La finestra che tiene il lucchetto ascolta le richieste di cederlo. */
export function onTakeOverRequest(fn: () => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => undefined;
  const ch = new BroadcastChannel(CHANNEL);
  ch.onmessage = (e) => {
    if (e.data === 'takeover') fn();
  };
  return () => ch.close();
}
