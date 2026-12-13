import initSqlJs, { type SqlJsStatic } from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm-browser.wasm?url';
import { Db } from '../db/database';
import { isNative, openWithApp, saveToDevice, shareFromApp } from '../platform/native';
import { deleteDeviceBackup, mirrorToDevice } from '../platform/deviceBackup';
import { isIOS, offerFile } from '../platform/ios';
import { upgradeData } from '../domain/repo';
import { todayIso } from '../domain/dates';
import { disableBiometric } from '../crypto/biometric';
import { clearRecovery, generateRecoveryCode, sealPin } from '../crypto/recovery';
import { backupPasswordProblem, decrypt, decryptWithPin, deriveKey, encrypt, isPasswordBackup, type VaultKey } from '../crypto/vault';
export { backupPasswordProblem };
import { clearSession, currentProfile, deleteVault, loadSession, loadVault, requestPersistence, saveSession, saveVault } from '../storage/idb';
import { PROFILE_COLORS, listProfiles, profileUser, removeProfile, saveProfile, selectProfile, uniqueUser, type Profile } from '../storage/profiles';
import { userFromName } from '../crypto/password';

const BACKUP_PASSWORD_KEY = 'backup_password';

/** Dopo quanto tempo senza usare l'app serve di nuovo la password (o l'impronta). */
export const AUTO_LOCK_MS = 5 * 60 * 1000;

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
  /** Dati di esempio: tutto in memoria, niente viene salvato né copiato. */
  ephemeral = false;
  /** Ci sono modifiche non ancora incluse in un file di backup. */
  dirty = false;
  private dirtyListeners = new Set<(d: boolean) => void>();

  constructor(
    public db: Db,
    public vk: VaultKey,
    public persisted: boolean,
    private onSaveState: SaveCb,
  ) {
    const changed = db.getMeta('changed_at');
    const backup = db.getMeta('last_backup_at');
    this.dirty = !!changed && (!backup || changed > backup);
    this.unsubscribe = db.onChange(() => {
      this.setDirty(true);
      this.scheduleSave();
    });
  }

  onDirty(fn: (d: boolean) => void): () => void {
    this.dirtyListeners.add(fn);
    return () => this.dirtyListeners.delete(fn);
  }

  private setDirty(d: boolean) {
    if (this.ephemeral) d = false;
    if (this.dirty === d) return;
    this.dirty = d;
    this.dirtyListeners.forEach((f) => f(d));
  }

  private writeMeta(key: string, value: string) {
    // senza notifica: non deve contare come modifica dell'utente
    this.db.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, value], false);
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
    if (this.ephemeral) {
      this.onSaveState('salvato');
      return;
    }
    if (this.dirty) this.writeMeta('changed_at', new Date().toISOString());
    this.saving = this.saving.then(async () => {
      try {
        const blob = await encrypt(this.vk, this.db.export());
        await saveVault(blob);
        mirrorToDevice(blob); // nell'app Android: copia inclusa nel backup del telefono
        this.saveError = null;
        this.onSaveState('salvato');
      } catch (e) {
        this.saveError = String(e);
        this.onSaveState('errore');
      }
    });
    return this.saving;
  }

  /**
   * File di backup: lo stesso archivio cifrato, apribile con il PIN attuale; se è impostata la password
   * dei backup, cifrato invece con quella (un PIN di 6 cifre si indovina provandole tutte).
   */
  async backupBlob(): Promise<Uint8Array> {
    if (this.ephemeral) throw new Error('Questi sono dati di esempio: crea il tuo archivio per fare backup.');
    this.setDirty(false);
    this.writeMeta('last_backup_at', new Date().toISOString());
    await this.flush();
    const pw = this.db.getMeta(BACKUP_PASSWORD_KEY);
    if (pw) return encrypt(await deriveKey(pw), this.db.export(), true);
    return encrypt(this.vk, this.db.export());
  }

  hasBackupPassword(): boolean {
    return !!this.db.getMeta(BACKUP_PASSWORD_KEY);
  }

  /** Imposta (o con null toglie) la password dei backup. Resta nell'archivio, cifrato col PIN. */
  setBackupPassword(pw: string | null) {
    const problem = pw == null ? null : backupPasswordProblem(pw);
    if (problem) throw new Error(problem);
    if (pw == null) this.db.run("DELETE FROM meta WHERE key = ?", [BACKUP_PASSWORD_KEY]);
    else this.db.setMeta(BACKUP_PASSWORD_KEY, pw);
  }

  async changePin(newPin: string) {
    this.vk = await deriveKey(newPin);
    await this.flush();
    await disableBiometric(); // il PIN cifrato per l'impronta non vale più
    await this.sealRecovery(newPin); // il codice di recupero resta lo stesso, ora apre il PIN nuovo
  }

  /** Codice di recupero dell'archivio (lo crea la prima volta). */
  recoveryCode(): string {
    let code = this.db.getMeta('recovery_code');
    if (!code) {
      code = generateRecoveryCode();
      this.writeMeta('recovery_code', code);
      void this.flush();
    }
    return code;
  }

  /** Salva su questo telefono il PIN cifrato col codice di recupero. Senza effetti nei dati di esempio. */
  async sealRecovery(pin: string): Promise<void> {
    if (this.ephemeral) return;
    try {
      await sealPin(pin, this.recoveryCode());
    } catch {
      /* se l'archiviazione non va, resta l'impronta o il backup */
    }
  }

  /** Rinnova la sessione breve (ricaricare la pagina entro AUTO_LOCK_MS non chiede il PIN). */
  remember(): Promise<unknown> {
    if (this.ephemeral) return Promise.resolve();
    return saveSession({ key: this.vk.key, salt: this.vk.salt, iterations: this.vk.iterations, expires: Date.now() + AUTO_LOCK_MS }).catch(() => undefined);
  }

  /** Smette di salvare (profilo in cancellazione): aspetta il salvataggio in corso, poi niente più scritture. */
  async stopSaving(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.ephemeral = true;
    await this.saving;
  }

  /** Chiude il database. keepResume: la sessione breve resta valida (per passare a un'altra finestra senza PIN). */
  async close(keepResume = false) {
    if (keepResume) await this.remember();
    else await clearSession().catch(() => undefined);
    await this.flush();
    this.unsubscribe?.();
    this.db.close();
  }
}

/**
 * Nome e colore del profilo stanno anche dentro l'archivio (meta 'profile'), così un backup li porta con sé.
 * All'apertura si allinea l'elenco dei profili del telefono con quello che dice l'archivio.
 */
async function syncProfile(db: Db, given?: Omit<Profile, 'id'>): Promise<void> {
  const id = currentProfile();
  let info = given ?? null;
  if (!info) {
    try {
      const m = JSON.parse(db.getMeta('profile') ?? 'null') as Omit<Profile, 'id'> | null;
      if (m?.name) info = { name: m.name, color: m.color || PROFILE_COLORS[0], ...(m.user ? { user: m.user } : {}) };
    } catch { /* meta rovinato: si usa l'elenco */ }
  }
  const list = await listProfiles();
  const p = list.find((x) => x.id === id);
  if (!info) info = { name: p?.name ?? 'Il mio profilo', color: p?.color ?? PROFILE_COLORS[0], ...(p?.user ? { user: p.user } : {}) };
  // dalla 1.11 ogni profilo ha un nome utente (serve al gestore password): ai vecchi si dà quello del nome
  info = { ...info, user: uniqueUser(list, info.user || p?.user || userFromName(info.name), id) };
  if (db.getMeta('profile') !== JSON.stringify(info)) db.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', ['profile', JSON.stringify(info)], false);
  await saveProfile({ id, ...info });
}

/** Cambia nome o colore del profilo aperto. */
export async function renameProfile(s: Session, info: Omit<Profile, 'id'>): Promise<void> {
  const user = info.user ?? currentUser(s);
  await syncProfile(s.db, { name: info.name.trim() || 'Il mio profilo', color: info.color, ...(user ? { user } : {}) });
  await s.flush();
}

/** Nome utente del profilo aperto. */
export function currentUser(s: Session): string {
  try {
    const m = JSON.parse(s.db.getMeta('profile') ?? 'null') as Omit<Profile, 'id'> | null;
    return m ? profileUser(m) : '';
  } catch {
    return '';
  }
}

/** Apre una famiglia di esempio solo in memoria, per provare l'app prima di crearsi l'archivio. */
export async function openDemo(onSave: SaveCb): Promise<Session> {
  const SQL = await sql();
  const db = Db.create(SQL);
  upgradeData(db);
  const { seedDemo } = await import('../domain/demo');
  seedDemo(db, todayIso());
  const vk = await deriveKey('esempio', new Uint8Array(16), 1); // mai usata: niente viene cifrato o salvato
  const s = new Session(db, vk, false, onSave);
  s.ephemeral = true;
  s.dirty = false;
  return s;
}

export async function hasVault(): Promise<boolean> {
  return (await loadVault()) != null;
}

export async function createVault(pin: string, onSave: SaveCb, profile?: Omit<Profile, 'id'>): Promise<Session> {
  const SQL = await sql();
  const db = Db.create(SQL);
  upgradeData(db);
  await syncProfile(db, profile);
  const vk = await deriveKey(pin);
  const s = new Session(db, vk, await requestPersistence(), onSave);
  await s.flush();
  void s.sealRecovery(pin);
  return s;
}

/** Riapre senza PIN se la sessione breve è ancora valida; altrimenti null. */
export async function resumeSession(onSave: SaveCb): Promise<Session | null> {
  try {
    const st = await loadSession();
    if (!st) return null;
    if (st.expires < Date.now()) {
      await clearSession();
      return null;
    }
    const blob = await loadVault();
    if (!blob) return null;
    const vk: VaultKey = { key: st.key, salt: st.salt, iterations: st.iterations };
    const plain = await decrypt(vk, blob);
    const SQL = await sql();
    const db = Db.create(SQL, plain);
    const upgraded = upgradeData(db);
    await syncProfile(db);
    const s = new Session(db, vk, await requestPersistence(), onSave);
    if (upgraded) void s.flush();
    void s.remember();
    return s;
  } catch {
    await clearSession().catch(() => undefined);
    return null;
  }
}

export async function unlockVault(pin: string, onSave: SaveCb): Promise<Session> {
  const blob = await loadVault();
  if (!blob) throw new Error('Nessun archivio su questo dispositivo');
  const { plain, vk } = await decryptWithPin(pin, blob);
  const SQL = await sql();
  const db = Db.create(SQL, plain);
  const upgraded = upgradeData(db);
  await syncProfile(db);
  const s = new Session(db, vk, await requestPersistence(), onSave);
  if (upgraded) void s.flush();
  void s.sealRecovery(pin);
  return s;
}

/**
 * Sostituisce i dati di questo dispositivo con un backup. Il PIN diventa quello del backup.
 * Backup protetto dalla password dei backup: i dati non si salvano finché non si sceglie il PIN
 * (needsPin; poi changePin), così il telefono non resta mai bloccato dalla password.
 */
export async function restoreBackup(file: Uint8Array, pin: string, onSave: SaveCb): Promise<Session & { needsPin?: boolean }> {
  const { plain, vk } = await decryptWithPin(pin, file);
  const SQL = await sql();
  const db = Db.create(SQL, plain); // verifica che sia un database valido prima di sovrascrivere
  upgradeData(db);
  const s: Session & { needsPin?: boolean } = new Session(db, vk, await requestPersistence(), onSave);
  if (isPasswordBackup(file)) {
    s.needsPin = true;
    return s;
  }
  await disableBiometric();
  await syncProfile(db);
  await s.flush();
  void s.sealRecovery(pin);
  return s;
}

/** Dopo un backup con password: il PIN scelto ora protegge i dati su questo telefono. */
export async function finishPasswordRestore(s: Session & { needsPin?: boolean }, pin: string): Promise<void> {
  await syncProfile(s.db);
  await s.changePin(pin); // salva l'archivio col PIN nuovo, toglie l'impronta, aggiorna il codice di recupero
  s.needsPin = false;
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

/** Cancella il profilo aperto (archivio, copia sul telefono, impronta, codice di recupero). Gli altri profili restano. */
export async function wipeDevice() {
  await deleteVault();
  await deleteDeviceBackup();
  await disableBiometric();
  await clearRecovery();
  await clearSession().catch(() => undefined);
  await removeProfile(currentProfile());
}

/**
 * Elimina il profilo aperto dall'interno dell'app. Solo se sul telefono ce n'è almeno un altro:
 * l'ultimo profilo non si elimina mai. Dopo, all'accesso viene proposto il primo profilo rimasto.
 */
export async function deleteOpenProfile(s: Session): Promise<void> {
  const others = (await listProfiles()).filter((p) => p.id !== currentProfile());
  if (!others.length) throw new Error('È l’unico profilo sul telefono: non si può eliminare.');
  await s.stopSaving();
  await wipeDevice();
  await selectProfile(others[0].id);
}

const note = (msg: string) => window.dispatchEvent(new CustomEvent('quadra-note', { detail: msg }));
const fail = (msg: string) => window.dispatchEvent(new CustomEvent('quadra-error', { detail: msg }));

/**
 * Salva un file: sul sito lo scarica, nell'app Android lo mette in Download/Quadra e lo dice con un messaggio
 * (prima lo salvava in silenzio e sembrava che il tasto non facesse nulla). Se il salvataggio non riesce,
 * apre "Salva o invia" di Android. quiet: niente messaggio di conferma (chi chiama ne mostra uno suo).
 */
export function downloadBytes(bytes: Uint8Array | string, fileName: string, mime: string, opts: { quiet?: boolean } = {}) {
  if (isNative()) {
    void saveToDevice(bytes, fileName, mime)
      .then((folder) => { if (!opts.quiet) note(`Salvato nel telefono, in ${folder}: ${fileName}`); })
      .catch(() => shareFromApp(bytes, fileName, mime, 'Salva o invia').catch((e) => fail(`File non salvato: ${(e as Error)?.message ?? e}`)));
    return;
  }
  // iPhone: pannello "Salva in File" (condivisione di iOS), l'equivalente più vicino di Download/Quadra
  if (isIOS()) return offerFile({ bytes, name: fileName, mime });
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

/** Nell'app: manda il file a un'altra app (Drive, WhatsApp, email). Sul sito e su iPhone: come downloadBytes. */
export function shareOrDownload(bytes: Uint8Array | string, fileName: string, mime: string) {
  if (!isNative()) return downloadBytes(bytes, fileName, mime);
  void shareFromApp(bytes, fileName, mime, 'Invia o salva').catch((e) => fail((e as Error)?.message ?? String(e)));
}

/** Nell'app apre il file con un'altra app (es. Calendario); sul sito lo scarica. */
export function openOrDownload(bytes: Uint8Array | string, fileName: string, mime: string, title?: string) {
  if (!isNative()) return downloadBytes(bytes, fileName, mime);
  void openWithApp(bytes, fileName, mime, title).catch((e) => window.dispatchEvent(new CustomEvent('quadra-error', { detail: (e as Error)?.message ?? String(e) })));
}
