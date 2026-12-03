// Copia automatica dell'archivio nell'app Android.
//
// Dopo ogni salvataggio l'archivio (già cifrato con il PIN) viene copiato in un solo file nella memoria privata
// dell'app. Le regole di backup di Android (res/xml/data_extraction_rules.xml e backup_rules.xml) includono
// SOLO questo file: Google riceve dati illeggibili senza PIN, e da Android 9 li cifra anche col blocco schermo.
// Se l'app viene reinstallata o si passa a un telefono nuovo, Android rimette il file al suo posto e Quadra
// propone di riaprirlo con il PIN. La chiave di sessione e le impostazioni del browser restano fuori.
import { isNative } from './native';
import { currentProfile } from '../storage/idb';

export const DEVICE_BACKUP_FILE = 'quadra-archivio.finbak';
/** Il primo profilo resta nel file di sempre; gli altri nella cartella profili/ (inclusa nelle regole di backup). */
const fileFor = (profile: string) => (profile === 'main' ? DEVICE_BACKUP_FILE : `profili/${profile}.finbak`);
/** Attesa tra un salvataggio e la copia: molte modifiche di fila producono una sola scrittura. */
const DELAY_MS = 3000;

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

const fs = () => import('@capacitor/filesystem');

let pending: { blob: Uint8Array; path: string } | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let writing: Promise<void> = Promise.resolve();

async function write({ blob, path }: { blob: Uint8Array; path: string }): Promise<void> {
  const { Filesystem, Directory } = await fs();
  // si scrive accanto e poi si rinomina: un'interruzione a metà non lascia un file rovinato
  const tmp = `${path}.tmp`;
  await Filesystem.writeFile({ path: tmp, data: toBase64(blob), directory: Directory.Data, recursive: true });
  await Filesystem.rename({ from: tmp, to: path, directory: Directory.Data, toDirectory: Directory.Data });
}

/** Programma la copia dell'archivio cifrato (solo nell'app Android). */
export function mirrorToDevice(blob: Uint8Array): void {
  if (!isNative()) return;
  // cambiando profilo la copia in attesa del profilo di prima si scrive subito
  if (pending && pending.path !== fileFor(currentProfile())) void flushDeviceBackup();
  pending = { blob, path: fileFor(currentProfile()) };
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void flushDeviceBackup(), DELAY_MS);
}

/** Scrive subito l'ultima copia in attesa (per esempio quando l'app va in secondo piano). */
export function flushDeviceBackup(): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  const blob = pending;
  pending = null;
  if (!blob) return writing;
  writing = writing.then(() => write(blob)).catch((e) => {
    window.dispatchEvent(new CustomEvent('quadra-error', { detail: `Copia automatica non riuscita: ${(e as Error)?.message ?? e}` }));
  });
  return writing;
}

/** L'ultima copia sul telefono, se c'è (dopo una reinstallazione la rimette Android). */
export async function readDeviceBackup(): Promise<{ bytes: Uint8Array; savedAt: string | null } | null> {
  if (!isNative()) return null;
  try {
    const { Filesystem, Directory } = await fs();
    const path = fileFor(currentProfile());
    const stat = await Filesystem.stat({ path, directory: Directory.Data });
    const { data } = await Filesystem.readFile({ path, directory: Directory.Data });
    const bytes = typeof data === 'string' ? fromBase64(data) : new Uint8Array(await data.arrayBuffer());
    return { bytes, savedAt: stat.mtime ? new Date(stat.mtime).toISOString() : null };
  } catch {
    return null;
  }
}

export async function deleteDeviceBackup(): Promise<void> {
  if (!isNative()) return;
  pending = null;
  if (timer) clearTimeout(timer);
  timer = null;
  try {
    const { Filesystem, Directory } = await fs();
    await Filesystem.deleteFile({ path: fileFor(currentProfile()), directory: Directory.Data });
  } catch {
    /* già assente */
  }
}
