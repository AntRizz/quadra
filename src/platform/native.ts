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

/**
 * Nell'app: scrive il file nella cache privata dell'app e apre "Condividi" di Android,
 * da cui l'utente sceglie dove metterlo (Download, Drive, email…). Il file in cache viene sovrascritto al prossimo salvataggio.
 */
export async function shareFile(bytes: Uint8Array | string, fileName: string): Promise<void> {
  const data = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  const [{ Filesystem, Directory }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
  const { uri } = await Filesystem.writeFile({ path: fileName, data: toBase64(data), directory: Directory.Cache });
  try {
    await Share.share({ title: fileName, files: [uri], dialogTitle: 'Salva o invia il file' });
  } catch (e) {
    // chiudere la finestra di condivisione non è un errore
    if (!/cancel/i.test(String((e as Error)?.message ?? e))) throw e;
  }
}
