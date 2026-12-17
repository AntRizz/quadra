// Differenze tra il sito (PWA) e l'app Android (Capacitor).
// Nell'app i file non si "scaricano" e window.print() non fa nulla: si usano la condivisione e la stampa di Android.
import { Capacitor, registerPlugin } from '@capacitor/core';

export const isNative = (): boolean => Capacitor.isNativePlatform();

interface PrintPlugin {
  print(options: { name: string }): Promise<void>;
}
// plugin scritto nell'app Android: android/app/src/main/java/io/github/antrizz/quadra/PrintPlugin.java
const QuadraPrint = registerPlugin<PrintPlugin>('QuadraPrint');

/** Stampa la pagina (o la salva in PDF dalla finestra di stampa). */
export function printPage(name = 'Quadra'): void {
  if (isNative()) void QuadraPrint.print({ name }).catch(() => undefined);
  else window.print();
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

interface FilesPlugin {
  save(o: { name: string; data: string; mime: string }): Promise<{ folder: string }>;
  open(o: { name: string; data: string; mime: string; title?: string }): Promise<void>;
  share(o: { name: string; data: string; mime: string; title?: string }): Promise<void>;
}
// plugin scritto nell'app Android: android/app/src/main/java/io/github/antrizz/quadra/FilesPlugin.java
const QuadraFiles = registerPlugin<FilesPlugin>('QuadraFiles');

const asBytes = (b: Uint8Array | string) => (typeof b === 'string' ? new TextEncoder().encode(b) : b);
const bareMime = (m: string) => m.split(';')[0].trim();

/** Nell'app: salva il file nel telefono, in Download/Quadra, senza passare da "Condividi". Restituisce la cartella. */
export async function saveToDevice(bytes: Uint8Array | string, fileName: string, mime: string): Promise<string> {
  const r = await QuadraFiles.save({ name: fileName, data: toBase64(asBytes(bytes)), mime: bareMime(mime) });
  return r.folder;
}

/** Nell'app: apre il file con un'altra app ("Apri con", es. Calendario per le scadenze .ics). */
export async function openWithApp(bytes: Uint8Array | string, fileName: string, mime: string, title?: string): Promise<void> {
  await QuadraFiles.open({ name: fileName, data: toBase64(asBytes(bytes)), mime: bareMime(mime), title });
}

/** Nell'app: manda il file a un'altra app (Drive, WhatsApp, email, Files) dalla finestra di Android. */
export async function shareFromApp(bytes: Uint8Array | string, fileName: string, mime: string, title?: string): Promise<void> {
  await QuadraFiles.share({ name: fileName, data: toBase64(asBytes(bytes)), mime: bareMime(mime), title });
}
