// Archivio minimo su IndexedDB: un solo "cassetto" con il database cifrato.
const DB_NAME = 'quadra';
const STORE = 'vault';
const KEY = 'main';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result as T);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function loadVault(): Promise<Uint8Array | null> {
  const v = await run<Uint8Array | undefined>('readonly', (s) => s.get(KEY));
  return v ? new Uint8Array(v) : null;
}

export function saveVault(blob: Uint8Array): Promise<unknown> {
  return run('readwrite', (s) => s.put(blob, KEY));
}

export function deleteVault(): Promise<unknown> {
  return run('readwrite', (s) => s.delete(KEY));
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
