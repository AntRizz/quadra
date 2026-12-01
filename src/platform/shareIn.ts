// File arrivati con "Condividi → Quadra" o "Apri con → Quadra" (android/.../ShareInPlugin.java).
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { isNative } from './native';

interface ShareIn {
  take(): Promise<{ name?: string; mime?: string | null; data?: string }>;
  addListener(event: 'fileShared', fn: () => void): Promise<PluginListenerHandle>;
}
const QuadraShareIn = registerPlugin<ShareIn>('QuadraShareIn');

/** Il file condiviso in attesa (se c'è), come File da passare all'import. */
export async function takeSharedFile(): Promise<File | null> {
  if (!isNative()) return null;
  try {
    const r = await QuadraShareIn.take();
    if (!r.data) return null;
    const s = atob(r.data);
    const bytes = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
    return new File([bytes], r.name || 'estratto-conto', { type: r.mime || 'application/octet-stream' });
  } catch {
    return null;
  }
}

export function onFileShared(fn: () => void): () => void {
  if (!isNative()) return () => undefined;
  const h = QuadraShareIn.addListener('fileShared', fn);
  return () => void h.then((x) => x.remove());
}
