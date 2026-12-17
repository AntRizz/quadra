// Archivio minimo su IndexedDB: un "cassetto" cifrato per ogni profilo.
// Il primo profilo usa le chiavi di sempre ('main', 'biometric'…), così gli archivi esistenti restano dove sono;
// gli altri profili hanno le stesse chiavi con il proprio id in coda ('main:p1a2b').
const DB_NAME = 'quadra';
const STORE = 'vault';
const SESSION_STORE = 'session';
const MAIN = 'main';

let current = MAIN;
/** Profilo su cui lavorano archivio, sessione, impronta e codice di recupero. */
export function setCurrentProfile(id: string) {
  current = id || MAIN;
}
export function currentProfile(): string {
  return current;
}
const k = (key: string) => (current === MAIN ? key : `${key}:${current}`);
const KEY = MAIN;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 2);
    req.onupgradeneeded = () => {
      const names = req.result.objectStoreNames;
      if (!names.contains(STORE)) req.result.createObjectStore(STORE);
      if (!names.contains(SESSION_STORE)) req.result.createObjectStore(SESSION_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest, store = STORE): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const req = fn(tx.objectStore(store));
      tx.oncomplete = () => resolve(req.result as T);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function loadVault(): Promise<Uint8Array | null> {
  const v = await run<Uint8Array | undefined>('readonly', (s) => s.get(k(KEY)));
  return v ? new Uint8Array(v) : null;
}

export function saveVault(blob: Uint8Array): Promise<unknown> {
  return run('readwrite', (s) => s.put(blob, k(KEY)));
}

export function deleteVault(): Promise<unknown> {
  return run('readwrite', (s) => s.delete(k(KEY)));
}

/**
 * Sessione breve: la chiave di cifratura resta salvata come CryptoKey NON esportabile
 * (il browser la usa ma non ne rivela i byte) fino alla scadenza, così ricaricare la pagina
 * non richiede il PIN. Si cancella quando si blocca l'app o alla scadenza.
 */
export interface StoredSession {
  key: CryptoKey;
  salt: Uint8Array;
  iterations: number;
  expires: number;
}

export function saveSession(s: StoredSession): Promise<unknown> {
  return run('readwrite', (st) => st.put(s, k(KEY)), SESSION_STORE);
}

export async function loadSession(): Promise<StoredSession | null> {
  return (await run<StoredSession | undefined>('readonly', (st) => st.get(k(KEY)), SESSION_STORE)) ?? null;
}

export function clearSession(): Promise<unknown> {
  return run('readwrite', (st) => st.delete(k(KEY)), SESSION_STORE);
}

/** Chiede al browser di non cancellare i dati in caso di poco spazio. */
export async function requestPersistence(): Promise<boolean> {
  try {
    if (navigator.storage?.persisted && (await navigator.storage.persisted())) return true;
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}

/** Altri valori locali del profilo, non sensibili da soli (es. i dati per lo sblocco con impronta). */
export async function getLocal<T>(key: string): Promise<T | null> {
  return getShared<T>(k(key));
}
export function putLocal(key: string, value: unknown): Promise<unknown> {
  return putShared(k(key), value);
}
export function deleteLocal(key: string): Promise<unknown> {
  return deleteShared(k(key));
}

/** Valori di tutto il telefono, non di un profilo (l'elenco dei profili). */
export async function getShared<T>(key: string): Promise<T | null> {
  return (await run<T | undefined>('readonly', (st) => st.get(key), SESSION_STORE)) ?? null;
}
export function putShared(key: string, value: unknown): Promise<unknown> {
  return run('readwrite', (st) => st.put(value, key), SESSION_STORE);
}
export function deleteShared(key: string): Promise<unknown> {
  return run('readwrite', (st) => st.delete(key), SESSION_STORE);
}

/** C'è un archivio per questo profilo? (senza cambiare il profilo attuale) */
export async function vaultExists(id: string): Promise<boolean> {
  const key = id === MAIN ? MAIN : `${MAIN}:${id}`;
  return (await run<unknown>('readonly', (s) => s.get(key))) != null;
}
