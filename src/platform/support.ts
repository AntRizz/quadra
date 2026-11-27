// "Segnala un problema": un messaggio già compilato con versione, telefono e schermo. Nessun dato personale.
import { APP_VERSION } from '../version';
import { isNative } from './native';

/** Indirizzo dell'assistenza: lo stesso delle pagine legali (public/privacy.html). Vuoto = non ancora scelto. */
export const SUPPORT_EMAIL = '';

export function diagnostics(schemaVersion: string | null): string {
  const ua = navigator.userAgent;
  const android = /Android\s([\d.]+)/.exec(ua)?.[1];
  const model = /Android[^;]*;\s*([^;)]+)/.exec(ua)?.[1]?.trim();
  return [
    `Quadra ${APP_VERSION} (${isNative() ? 'app Android' : 'sito'})`,
    android ? `Android ${android}${model && model !== 'K' ? ` · ${model}` : ''}` : ua,
    `Schermo ${window.screen.width}×${window.screen.height}, finestra ${window.innerWidth}×${window.innerHeight}`,
    `Archivio: schema ${schemaVersion ?? '?'}`,
  ].join('\n');
}

export async function reportProblem(schemaVersion: string | null): Promise<'mail' | 'share' | 'copy'> {
  const subject = `Quadra ${APP_VERSION}: segnalazione`;
  const body = `Cosa è successo? Cosa ti aspettavi?\n\n\n\n---\n${diagnostics(schemaVersion)}\n(Questo messaggio non contiene i tuoi dati: aggiungi solo quello che vuoi.)`;
  if (SUPPORT_EMAIL) {
    window.location.href = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    return 'mail';
  }
  if (isNative()) {
    const { Share } = await import('@capacitor/share');
    await Share.share({ title: subject, text: body, dialogTitle: 'Invia la segnalazione' }).catch(() => undefined);
    return 'share';
  }
  await navigator.clipboard?.writeText(`${subject}\n\n${body}`).catch(() => undefined);
  return 'copy';
}
