// Backup automatico su Google Drive (spazio nascosto dell'app), per il profilo aperto.
//
// Scelta (13/12): non a ogni singola azione. Ogni modifica si salva SUBITO sul telefono, come sempre;
// su Drive la copia parte DRIVE_DELAY_MS dopo l'ultima modifica e subito quando si esce dall'app o la si blocca.
// Così Drive resta aggiornato senza caricare l'intero archivio a ogni tocco (batteria, dati, caricamenti
// sovrapposti). Su Drive: copia corrente + una al giorno per 7 giorni (vedi domain/driveFiles.ts).
// I file sono gli stessi backup cifrati (.finbak): Google non può leggerli.
import { planDriveSave } from '../domain/driveFiles';
import { todayIso } from '../domain/dates';
import { NeedsGoogleConsentError, forgetGoogleToken, googleSignOut, googleToken } from '../platform/account';
import { DriveAuthError, accountEmail, deleteFile, listFiles, uploadFile } from '../platform/drive';
import type { Session } from './session';

export const DRIVE_DELAY_MS = 30_000;

const EMAIL = 'google_email';
const QID = 'drive_qid';
const AUTO = 'drive_auto';
const LAST = 'last_drive_at';

export type DriveState = 'off' | 'idle' | 'saving' | 'ok' | 'consent' | 'error';
export interface DriveStatus {
  state: DriveState;
  email: string | null;
  auto: boolean;
  last: string | null;
  message?: string;
}

function randomId(): string {
  const b = new Uint8Array(9);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

export class DriveSync {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pending = false;
  private running: Promise<void> | null = null;
  /** si risolve quando il file del caricamento in corso è pronto (da lì in poi il database non serve più) */
  private ready: Promise<void> = Promise.resolve();
  private listeners = new Set<(s: DriveStatus) => void>();
  private state: DriveState = 'idle';
  private message: string | undefined;
  private offChange: () => void;
  private closed = false;
  readonly session: Session;

  constructor(private s: Session) {
    this.session = s;
    this.state = this.email() ? 'idle' : 'off';
    this.offChange = s.db.onChange(() => this.changed());
    // modifiche fatte e non ancora in un backup (es. app chiusa prima del caricamento): si riparte da lì
    if (this.active() && s.dirty) this.changed();
  }

  // ---------- stato ----------

  private meta(k: string): string | null {
    return this.s.db.getMeta(k);
  }

  private setMeta(k: string, v: string | null) {
    // senza notifica: non conta come modifica dell'utente (non fa ripartire il salvataggio)
    if (v == null) this.s.db.run('DELETE FROM meta WHERE key = ?', [k], false);
    else this.s.db.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [k, v], false);
  }

  email(): string | null {
    return this.meta(EMAIL);
  }

  auto(): boolean {
    return this.meta(AUTO) !== 'off';
  }

  active(): boolean {
    return !this.s.ephemeral && !!this.email() && this.auto();
  }

  status(): DriveStatus {
    return { state: this.email() ? this.state : 'off', email: this.email(), auto: this.auto(), last: this.meta(LAST), message: this.message };
  }

  onStatus(fn: (s: DriveStatus) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private set(state: DriveState, message?: string) {
    this.state = state;
    this.message = message;
    const st = this.status();
    this.listeners.forEach((f) => f(st));
  }

  // ---------- collegamento ----------

  /** "Accedi con Google": consenso, email, primo backup su Drive. */
  async link(): Promise<string> {
    if (this.s.ephemeral) throw new Error('Questi sono dati di esempio: crea il tuo profilo per salvare su Drive.');
    const token = await googleToken(true, null);
    const email = (await accountEmail(token)) ?? 'Account Google';
    this.setMeta(EMAIL, email);
    this.setMeta(AUTO, 'on');
    if (!this.meta(QID)) this.setMeta(QID, randomId());
    await this.s.flush();
    await this.saveNow(true);
    return email;
  }

  async unlink(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.pending = false;
    await googleSignOut(this.email());
    this.setMeta(EMAIL, null);
    await this.s.flush();
    this.set('off');
  }

  async setAuto(on: boolean): Promise<void> {
    this.setMeta(AUTO, on ? 'on' : 'off');
    await this.s.flush();
    if (on && this.s.dirty) this.changed();
    this.set(this.state === 'off' ? 'idle' : this.state);
  }

  // ---------- salvataggio ----------

  private changed() {
    if (!this.active() || this.closed) return;
    this.pending = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.saveNow(false).catch(() => undefined), DRIVE_DELAY_MS);
  }

  /** Uscita dall'app: se ci sono modifiche non ancora su Drive, si caricano adesso. */
  flushSoon(): void {
    if (this.pending && this.active()) void this.saveNow(false).catch(() => undefined);
  }

  /**
   * Salva su Drive adesso. interactive: dopo un tocco si può mostrare il consenso di Google;
   * in automatico no (se serve, lo stato diventa 'consent' e si chiede con un tocco).
   */
  async saveNow(interactive: boolean): Promise<void> {
    if (this.s.ephemeral || !this.email()) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.running) {
      // un caricamento è già in corso: quello successivo prende anche queste modifiche
      await this.running.catch(() => undefined);
      if (!this.pending && !interactive) return;
    }
    this.running = this.run(interactive);
    try {
      await this.running;
    } finally {
      this.running = null;
    }
  }

  private async run(interactive: boolean): Promise<void> {
    this.pending = false;
    this.set('saving');
    let markReady: () => void = () => undefined;
    this.ready = new Promise<void>((r) => (markReady = r));
    try {
      // il file si prepara subito: poi il caricamento non tocca più il database (si può bloccare l'app)
      let bytes: Uint8Array;
      try {
        bytes = await this.s.backupBlob();
      } finally {
        markReady();
      }
      const name = (() => {
        try {
          return (JSON.parse(this.meta('profile') ?? '{}') as { name?: string }).name ?? '';
        } catch {
          return '';
        }
      })();
      const qid = this.meta(QID) ?? randomId();
      if (!this.meta(QID)) this.setMeta(QID, qid);
      await this.withToken(interactive, async (token) => {
        const today = todayIso();
        const plan = planDriveSave(await listFiles(token), qid!, today);
        const props = { quadra: '1', qid: qid!, profile: name.slice(0, 60) };
        await uploadFile(token, plan.currentId, `quadra-${qid}.finbak`, bytes, { ...props, kind: 'current' });
        if (plan.needDaily) await uploadFile(token, null, `quadra-${qid}-${today}.finbak`, bytes, { ...props, kind: 'daily', day: today });
        for (const id of plan.deleteIds) await deleteFile(token, id);
      });
      if (!this.closed) {
        this.setMeta(LAST, new Date().toISOString());
        void this.s.flush();
      }
      this.set('ok');
    } catch (e) {
      this.pending = true; // si riprova alla prossima modifica o uscita
      if (e instanceof NeedsGoogleConsentError) this.set('consent', 'Tocca «Ricollega» per riprendere i salvataggi su Drive.');
      else this.set('error', e instanceof Error ? e.message : String(e));
      if (interactive) throw e;
    }
  }

  private async withToken(interactive: boolean, fn: (token: string) => Promise<void>): Promise<void> {
    const email = this.email();
    let token = await googleToken(interactive, email);
    try {
      await fn(token);
    } catch (e) {
      if (!(e instanceof DriveAuthError)) throw e;
      // token scaduto o revocato: se ne chiede uno nuovo una volta sola
      await forgetGoogleToken(token);
      token = await googleToken(interactive, email);
      await fn(token);
    }
  }

  /**
   * Chiusura del profilo (blocco o uscita): se ci sono modifiche non ancora su Drive parte l'ultimo caricamento.
   * Si aspetta solo che il file sia pronto, non la rete: dopo, il database si può chiudere.
   */
  async close(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.offChange();
    if (this.pending && this.active()) {
      if (this.running) await this.ready;
      else {
        void this.saveNow(false).catch(() => undefined);
        await Promise.resolve(); // run() è partito e ha creato il suo "ready"
      }
    }
    await this.ready;
    this.closed = true;
    this.listeners.clear();
  }
}

// un solo profilo aperto alla volta
let current: DriveSync | null = null;
const currentListeners = new Set<(d: DriveSync | null) => void>();

/** Collega il salvataggio su Drive al profilo appena aperto (null: nessuno). */
export function attachDrive(s: Session | null): DriveSync | null {
  if (current?.session === s) return current;
  const old = current;
  current = s && !s.ephemeral ? new DriveSync(s) : null;
  if (old) void old.close();
  currentListeners.forEach((f) => f(current));
  return current;
}

/** Prima di chiudere il profilo: prepara l'ultimo file per Drive, poi il database si può chiudere. */
export async function detachDrive(): Promise<void> {
  const old = current;
  current = null;
  currentListeners.forEach((f) => f(null));
  await old?.close();
}

export function onDriveChange(fn: (d: DriveSync | null) => void): () => void {
  currentListeners.add(fn);
  return () => currentListeners.delete(fn);
}

export function currentDrive(): DriveSync | null {
  return current;
}
