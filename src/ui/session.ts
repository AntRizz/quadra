import initSqlJs, { type SqlJsStatic } from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm-browser.wasm?url';
import { Db } from '../db/database';
import { upgradeData } from '../domain/repo';
import { decryptWithPin, deriveKey, encrypt, type VaultKey } from '../crypto/vault';
import { deleteVault, loadVault, requestPersistence, saveVault } from '../storage/idb';

let sqlPromise: Promise<SqlJsStatic> | null = null;
function sql(): Promise<SqlJsStatic> {
  sqlPromise ??= initSqlJs({ locateFile: () => wasmUrl, useOldExtensionFunctions: false });
  return sqlPromise;
}

export type SaveState = 'salvato' | 'in salvataggio' | 'errore';
export type SaveCb = (s: SaveState) => void;

/** Tiene il database aperto in memoria e lo salva cifrato dopo ogni modifica. */
export class Session {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private saving: Promise<void> = Promise.resolve();
  private unsubscribe: (() => void) | null = null;
  saveError: string | null = null;

  constructor(
    public db: Db,
    public vk: VaultKey,
    public persisted: boolean,
    private onSaveState: SaveCb,
  ) {
    this.unsubscribe = db.onChange(() => this.scheduleSave());
  }

  private scheduleSave() {
    this.onSaveState('in salvataggio');
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), 400);
  }

  async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.saving = this.saving.then(async () => {
      try {
        await saveVault(await encrypt(this.vk, this.db.export()));
        this.saveError = null;
        this.onSaveState('salvato');
      } catch (e) {
        this.saveError = String(e);
        this.onSaveState('errore');
      }
    });
    return this.saving;
  }

  /** File di backup: è lo stesso archivio cifrato, apribile solo con il PIN attuale. */
  async backupBlob(): Promise<Uint8Array> {
    this.db.setMeta('last_backup_at', new Date().toISOString());
    await this.flush();
    return encrypt(this.vk, this.db.export());
  }

  async changePin(newPin: string) {
    this.vk = await deriveKey(newPin);
    await this.flush();
  }

  async close() {
    await this.flush();
    this.unsubscribe?.();
    this.db.close();
  }
}

export async function hasVault(): Promise<boolean> {
  return (await loadVault()) != null;
}

export async function createVault(pin: string, onSave: SaveCb): Promise<Session> {
  const SQL = await sql();
  const db = Db.create(SQL);
  const vk = await deriveKey(pin);
  const s = new Session(db, vk, await requestPersistence(), onSave);
  await s.flush();
  return s;
}

export async function unlockVault(pin: string, onSave: SaveCb): Promise<Session> {
  const blob = await loadVault();
  if (!blob) throw new Error('Nessun archivio su questo dispositivo');
  const { plain, vk } = await decryptWithPin(pin, blob);
  const SQL = await sql();
  const db = Db.create(SQL, plain);
  const s = new Session(db, vk, await requestPersistence(), onSave);
  upgradeData(db);
  return s;
}

/** Sostituisce i dati di questo dispositivo con un backup. Il PIN diventa quello del backup. */
export async function restoreBackup(file: Uint8Array, pin: string, onSave: SaveCb): Promise<Session> {
  const { plain, vk } = await decryptWithPin(pin, file);
  const SQL = await sql();
  const db = Db.create(SQL, plain); // verifica che sia un database valido prima di sovrascrivere
  const s = new Session(db, vk, await requestPersistence(), onSave);
  upgradeData(db);
  await s.flush();
  return s;
}

export async function verifyPin(pin: string): Promise<boolean> {
  const blob = await loadVault();
  if (!blob) return false;
  try {
    await decryptWithPin(pin, blob);
    return true;
  } catch {
    return false;
  }
}

export async function wipeDevice() {
  await deleteVault();
}

export function downloadBytes(bytes: Uint8Array | string, fileName: string, mime: string) {
  const blob = new Blob([bytes as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
