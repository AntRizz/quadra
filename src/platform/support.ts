// "Segnala un problema": un messaggio già compilato con versione, telefono e schermo. Nessun dato personale.
import { APP_VERSION } from '../version';
import { isNative } from './native';
import { isIOS, iosMajor, isStandalone as isStandaloneSafe } from './ios';

/** Indirizzo dell'assistenza: lo stesso delle pagine legali (public/privacy.html). Vuoto = non ancora scelto. */
export const SUPPORT_EMAIL = '';

export function diagnostics(schemaVersion: string | null): string {
  const ua = navigator.userAgent;
  const android = /Android\s([\d.]+)/.exec(ua)?.[1];
  const model = /Android[^;]*;\s*([^;)]+)/.exec(ua)?.[1]?.trim();
  const ios = isIOS() ? (/OS ([\d_]+)/.exec(ua)?.[1]?.replace(/_/g, '.') ?? String(iosMajor())) : null;
  const where = isNative() ? 'app Android' : ios ? (isStandaloneSafe() ? 'iPhone, app dalla Home' : 'iPhone, Safari') : 'sito';
  return [
    `Quadra ${APP_VERSION} (${where})`,
    android ? `Android ${android}${model && model !== 'K' ? ` · ${model}` : ''}` : ios ? `iOS ${ios}` : ua,
    `Schermo ${window.screen.width}×${window.screen.height}, finestra ${window.innerWidth}×${window.innerHeight}`,
    `Archivio: schema ${schemaVersion ?? '?'}`,
  ].join('\n');
}

// ---------- Errori recenti (solo in memoria) ----------
// Niente SDK di crash e niente invii automatici: gli ultimi errori restano in memoria finché l'app è aperta
// e finiscono nella segnalazione solo se l'utente la manda. Per i crash nativi c'è Android vitals in Play Console.

const RECENT: string[] = [];
const MAX_RECENT = 5;

/** Testo di un errore senza dati: messaggio corto e le prime righe dello stack (nomi dei file dell'app, non dati). */
export function errorSummary(where: string, error: unknown): string {
  const e = error instanceof Error ? error : new Error(String(error));
  const stack = (e.stack ?? '').split('\n').slice(1, 4).map((l) => l.trim().replace(/https?:\/\/[^/\s)]+/g, '')).join(' | ');
  return `${new Date().toISOString().slice(0, 16)} ${where}: ${e.name}: ${e.message.slice(0, 160)}${stack ? ` [${stack.slice(0, 300)}]` : ''}`;
}

export function rememberError(where: string, error: unknown) {
  RECENT.push(errorSummary(where, error));
  if (RECENT.length > MAX_RECENT) RECENT.shift();
}

export function recentErrors(): string[] {
  return [...RECENT];
}

/** Errori non gestiti (fuori dalle schermate): si ricordano per la prossima segnalazione. */
export function watchErrors() {
  window.addEventListener('error', (e) => rememberError('pagina', e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => rememberError('operazione', e.reason));
}

/** Rapporto da copiare o mandare dopo un errore: dove, cosa, telefono e versione. Nessun dato finanziario. */
export function crashReport(summary: string, schemaVersion: string | null = null): string {
  const others = recentErrors().filter((r) => r !== summary);
  return [`Errore in Quadra`, summary, ...(others.length ? ['', 'Errori precedenti:', ...others] : []), '', '---', diagnostics(schemaVersion)].join('\n');
}

export async function reportProblem(schemaVersion: string | null): Promise<'mail' | 'share' | 'copy'> {
  const subject = `Quadra ${APP_VERSION}: segnalazione`;
  const errs = recentErrors();
  const body = `Cosa è successo? Cosa ti aspettavi?\n\n\n\n---\n${diagnostics(schemaVersion)}${errs.length ? `\nErrori recenti:\n${errs.join('\n')}` : ''}\n(Questo messaggio non contiene i tuoi dati: aggiungi solo quello che vuoi.)`;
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

// ---------- Feedback dei tester ----------
// Il tester scrive, preme invia e sceglie in WhatsApp a chi mandarlo: nessun numero fisso nell'app, nessun server.
// In fondo vanno solo versione, telefono e schermo (diagnostics): nessun dato finanziario.

export function feedbackText(message: string, schemaVersion: string | null): string {
  return `${message.trim()}\n\n---\n${diagnostics(schemaVersion)}`;
}

/** Link di WhatsApp senza numero: WhatsApp apre la scelta della chat con il testo già scritto. */
export function whatsappLink(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/** Apre WhatsApp (sul telefono l'app, sul computer WhatsApp Web). Nell'app Android il link esce dalla WebView
 *  e Android lo passa a WhatsApp; se WhatsApp non c'è si apre la pagina nel browser. */
export function openWhatsApp(text: string) {
  const url = whatsappLink(text);
  if (isNative()) window.location.href = url;
  else if (isIOS() && isStandaloneSafe()) {
    // iPhone: l'app dalla Home non passa i link wa.me a WhatsApp. Si apre WhatsApp direttamente e,
    // se dopo un attimo Quadra è ancora in primo piano (WhatsApp non c'è), si apre la pagina di WhatsApp.
    window.location.href = `whatsapp://send?text=${encodeURIComponent(text)}`;
    let left = false;
    const away = () => { left = true; };
    document.addEventListener('visibilitychange', away, { once: true });
    window.addEventListener('blur', away, { once: true });
    setTimeout(() => {
      document.removeEventListener('visibilitychange', away);
      window.removeEventListener('blur', away);
      if (!left && document.visibilityState === 'visible') window.open(url, '_blank', 'noopener');
    }, 2000);
  } else window.open(url, '_blank', 'noopener');
}

/** Alternativa: condivisione del sistema (qualsiasi app), o copia negli appunti dove non c'è. */
export async function shareFeedback(text: string): Promise<'share' | 'copy'> {
  if (isNative()) {
    const { Share } = await import('@capacitor/share');
    await Share.share({ text, dialogTitle: 'Manda il feedback' }).catch(() => undefined);
    return 'share';
  }
  if (navigator.share) {
    try { await navigator.share({ text }); return 'share'; } catch { /* annullato o non permesso */ }
  }
  await navigator.clipboard?.writeText(text).catch(() => undefined);
  return 'copy';
}
